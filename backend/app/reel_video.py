"""Render narrated authored reels, explainers, storyboards, and guarded legacy components."""

import asyncio
import base64
try:
    import fcntl
except ImportError:
    fcntl = None
import json
import logging
import math
import os
import re
import shutil
import signal
import subprocess
import sys
import time
import urllib.error
import urllib.request
import wave
from contextlib import asynccontextmanager
from pathlib import Path

from app import tts

logger = logging.getLogger(__name__)

FPS = 24
EXPLAINER_FPS = 30
DATA_ENGINES = {
    "authored": ("authored.json", EXPLAINER_FPS, 13),
    "explainer": ("explainer.json", EXPLAINER_FPS, 13),
    "storyboard": ("story.json", FPS, 10),
}
ENGINE_CHAINS = {
    "authored": ("authored",),
    "explainer": ("explainer", "storyboard", "legacy"),
    "storyboard": ("storyboard", "legacy"),
    "legacy": ("legacy",),
}
RENDERER_REVISIONS = {engine: f"{engine}-v1" for engine in ENGINE_CHAINS}
MIN_FRAMES = 900
MAX_FRAMES = 1100
MAX_BEAT_WORDS = 15
MIN_GAP_FRAMES = 66
MAX_CODE = 30_000
AUTHORED_MAX_CODE = 60_000
DIAGNOSTIC_FILES = {"authored.json"}
ALLOWED_IMPORTS = {"react", "remotion", "./kit"}
FORBIDDEN = (
    (r"\brequire\b", "require"),
    (r"__webpack_", "webpack internals"),
    (r"@jsx", "jsx pragma"),
    (r"\bimport\s*\.\s*meta\b", "import.meta"),
    (r"\bimport\s*\(", "dynamic import()"),
    (r"\bprocess\b", "process"),
    (r"\bglobalThis\b", "globalThis"),
    (r"\bwindow\b", "window"),
    (r"\bdocument\b", "document"),
    (r"\beval\s*\(", "eval()"),
    (r"\bnew\s+Function\b", "Function constructor"),
    (r"\bFunction\s*\(", "Function()"),
    (r"\bfetch\s*\(", "fetch()"),
    (r"\bXMLHttpRequest\b", "XMLHttpRequest"),
    (r"\bWebSocket\b", "WebSocket"),
    (r"\bRTCPeerConnection\b", "RTCPeerConnection"),
    (r"\bchild_process\b", "child_process"),
    (r"\bnode:fs\b", "node:fs"),
    (r"\blocalStorage\b", "localStorage"),
    (r"\bsessionStorage\b", "sessionStorage"),
    (r"\bsetTimeout\b", "setTimeout"),
    (r"\bsetInterval\b", "setInterval"),
    (r"dangerouslySetInnerHTML", "dangerouslySetInnerHTML"),
    (r"\bregisterRoot\b", "registerRoot"),
    (r"<Composition\b", "Composition"),
    (r"https?://", "URL"),
    (r"\bself\s*\[", "self[...]"),
    (r"\bthis\s*\[", "this[...]"),
    (r"\.\s*constructor\b", "constructor access"),
    (r"""\[\s*["']constructor["']\s*\]""", "constructor access"),
    (r"__proto__|\bprototype\b", "prototype access"),
    (r"\(\s*0\s*,\s*[A-Za-z_$][\w$]*\s*\)", "indirect call"),
)
_STRING_OR_COMMENT = re.compile(
    r'("(?:\\.|[^"\\])*"|\'(?:\\.|[^\'\\])*\'|`(?:\\.|[^`\\])*`)|//[^\n]*|/\*.*?\*/',
    re.S,
)


def _strip_comments(code: str) -> str:
    return _STRING_OR_COMMENT.sub(lambda match: match.group(1) or "", code)


IMPORT_FROM = re.compile(r"""\bfrom\s*["']([^"']+)["']""")
IMPORT_BARE = re.compile(r"""\bimport\s*["']([^"']+)["']""")
CACHE_TTL_DAYS = int(os.environ.get("REEL_CACHE_TTL_DAYS", "14"))
CACHE_PRUNE_EVERY = 3600.0
_last_prune = 0.0
RENDERER_DIR = Path(__file__).resolve().parents[2] / "renderer"
WORKER_TIMEOUT = 600


def generator_engines() -> tuple[str, ...]:
    return ENGINE_CHAINS.get(os.getenv("REEL_GENERATOR"), ENGINE_CHAINS["authored"])


def renderer_revision(engines: tuple[str, ...] | None = None) -> str:
    return ":".join(RENDERER_REVISIONS[engine] for engine in (engines or generator_engines()))


def _cache_root() -> Path:
    return Path(os.environ.get("REEL_CACHE_DIR") or Path(__file__).resolve().parents[2] / ".reel-cache")


def _safe(value: str) -> str:
    return re.sub(r"[^A-Za-z0-9_-]", "_", value)[:80] or "_"


def job_dir(user_id: str, project_id: int, topic_id: str) -> Path:
    return _cache_root() / _safe(user_id) / str(project_id) / _safe(topic_id)


def video_path(user_id: str, project_id: int, topic_id: str) -> Path:
    return job_dir(user_id, project_id, topic_id) / "reel.mp4"


def captions_path(user_id: str, project_id: int, topic_id: str) -> Path:
    return job_dir(user_id, project_id, topic_id) / "captions.vtt"


def meta_path(user_id: str, project_id: int, topic_id: str) -> Path:
    return job_dir(user_id, project_id, topic_id) / "meta.json"


def progress_path(user_id: str, project_id: int, topic_id: str) -> Path:
    return job_dir(user_id, project_id, topic_id) / "progress.json"


def lock_path(user_id: str, project_id: int, topic_id: str) -> Path:
    return job_dir(user_id, project_id, topic_id) / "render.lock"


def clear_job(user_id: str, project_id: int, topic_id: str) -> None:
    directory = job_dir(user_id, project_id, topic_id)
    for name in (
        *(entry for entry, _, _ in DATA_ENGINES.values()),
        "Reel.tsx", "root.tsx", "kit.tsx", "Generated.tsx", "captions.vtt", "reel.mp4", "rendering.mp4",
        "meta.json", "progress.json",
    ):
        if name not in DIAGNOSTIC_FILES:
            (directory / name).unlink(missing_ok=True)
    shutil.rmtree(directory / "public", ignore_errors=True)


def read_meta(user_id: str, project_id: int, topic_id: str) -> dict | None:
    try:
        return json.loads(meta_path(user_id, project_id, topic_id).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


def write_progress(user_id: str, project_id: int, topic_id: str, phase: str, progress: float) -> None:
    try:
        path = progress_path(user_id, project_id, topic_id)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps({"phase": phase, "progress": round(progress, 3)}), encoding="utf-8")
    except OSError:
        pass


def read_progress(user_id: str, project_id: int, topic_id: str) -> dict:
    try:
        return json.loads(progress_path(user_id, project_id, topic_id).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {"phase": "idle", "progress": 0.0}


def is_fresh(
    user_id: str, project_id: int, topic_id: str, lesson_rev: str, renderer_rev: str | None = None,
) -> bool:
    if not video_path(user_id, project_id, topic_id).exists():
        return False
    meta = read_meta(user_id, project_id, topic_id)
    return (
        isinstance(meta, dict)
        and meta.get("lesson_rev") == lesson_rev
        and meta.get("renderer_rev") == (renderer_rev or renderer_revision())
    )


def prune_old_cache(now: float | None = None) -> None:
    global _last_prune
    current = now or time.time()
    if current - _last_prune < CACHE_PRUNE_EVERY:
        return
    _last_prune = current
    root = _cache_root()
    if not root.exists():
        return
    cutoff = current - CACHE_TTL_DAYS * 86400
    try:
        jobs = list(root.glob("*/*/*"))
    except OSError:
        return
    for path in jobs:
        try:
            if not path.is_dir() or path.stat().st_mtime >= cutoff:
                continue
            lock = path / "render.lock"
            handle = None
            if fcntl is not None:
                handle = open(lock, "a+")
                try:
                    fcntl.flock(handle.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
                except BlockingIOError:
                    handle.close()
                    continue
                except Exception:
                    handle.close()
                    raise
            try:
                if path.stat().st_mtime < cutoff:
                    shutil.rmtree(path, ignore_errors=True)
            finally:
                if handle is not None:
                    try:
                        fcntl.flock(handle.fileno(), fcntl.LOCK_UN)
                    finally:
                        handle.close()
        except OSError:
            continue


def _validate_remotion_code(code) -> str:
    if not isinstance(code, str) or not code.strip():
        raise ValueError("a remotion reply needs code")
    code = code.strip()
    stripped = _strip_comments(code)
    if len(code) > MAX_CODE:
        raise ValueError(f"remotion code is at most {MAX_CODE} characters, got {len(code)}")
    if "export const Reel" not in code:
        raise ValueError("remotion code must export const Reel")
    if "```" in code:
        raise ValueError("remotion code must not contain markdown fences")
    imports = (
        set(IMPORT_FROM.findall(code))
        | set(IMPORT_BARE.findall(code))
        | set(IMPORT_FROM.findall(stripped))
        | set(IMPORT_BARE.findall(stripped))
    )
    bad_imports = sorted(imports - ALLOWED_IMPORTS)
    if bad_imports:
        raise ValueError(f"remotion code imports {bad_imports}; only react, remotion and ./kit are allowed")
    for pattern, label in FORBIDDEN:
        if re.search(pattern, code) or re.search(pattern, stripped):
            raise ValueError(f"remotion code uses forbidden {label}")
    return code


def validate_remotion_reply(reply) -> dict:
    if not isinstance(reply, dict):
        raise ValueError("a remotion reply must be an object")
    code = _validate_remotion_code(reply.get("code"))
    fps = reply.get("fps", FPS)
    if fps != FPS:
        raise ValueError(f"remotion fps must be {FPS}, got {fps!r}")
    duration = reply.get("durationInFrames")
    if not isinstance(duration, int) or isinstance(duration, bool) or not MIN_FRAMES <= duration <= MAX_FRAMES:
        raise ValueError(f"durationInFrames must be {MIN_FRAMES} to {MAX_FRAMES}, got {duration!r}")
    beats = reply.get("beats")
    if not isinstance(beats, list) or not 2 <= len(beats) <= 10:
        raise ValueError("beats must list 2 to 10 spoken lines")
    clean: list[dict] = []
    last_from = -1
    prev_words = 0
    for index, beat in enumerate(beats):
        if not isinstance(beat, dict):
            raise ValueError(f"beat {index} must be an object")
        say = beat.get("say")
        if not isinstance(say, str) or not 1 <= len(say.strip()) <= 300:
            raise ValueError(f"beat {index} needs a say line of 1 to 300 characters")
        words = len(say.split())
        if words > MAX_BEAT_WORDS:
            raise ValueError(f"beat {index} has {words} words; at most {MAX_BEAT_WORDS} are allowed")
        start = beat.get("from")
        if not isinstance(start, int) or isinstance(start, bool):
            raise ValueError(f"beat {index} needs an integer from frame")
        if index == 0 and start != 0:
            raise ValueError("the first beat must start at frame 0")
        if start <= last_from or start >= duration:
            raise ValueError(f"beat {index} from frame {start} must increase and stay inside the video")
        if index > 0:
            gap = start - last_from
            needed = max(MIN_GAP_FRAMES, prev_words * 8)
            if gap < needed:
                raise ValueError(
                    f"beat {index} starts {gap} frames after the previous line; needs at least {needed}"
                )
        last_from = start
        prev_words = words
        clean.append({"say": say.strip(), "from": start})
    last_needed = max(MIN_GAP_FRAMES, prev_words * 8)
    if duration - last_from < last_needed:
        raise ValueError(f"the last beat needs at least {last_needed} frames before the end")
    return {"code": code, "fps": FPS, "durationInFrames": duration, "beats": clean}


def _audio_ext(data: bytes) -> str:
    if data[:4] == b"RIFF":
        return "wav"
    if data[:3] == b"ID3" or (len(data) > 1 and data[0] == 0xFF and data[1] in (0xFB, 0xF3, 0xF2)):
        return "mp3"
    return "mp3"


def _duration_seconds(path: Path, ext: str) -> float:
    try:
        if ext == "wav":
            with wave.open(str(path), "rb") as handle:
                return handle.getnframes() / float(handle.getframerate() or 1)
        out = subprocess.run(
            ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(path)],
            capture_output=True, text=True, timeout=10, check=False,
        )
        return float(out.stdout.strip() or 0)
    except Exception:
        return 0.0


def _fit_audio(path: Path, ext: str, target: float) -> tuple[Path, str]:
    """Speed up narration slightly when it would run past the next beat."""
    duration = _duration_seconds(path, ext)
    if duration <= 0 or target <= 0 or duration <= target:
        return path, ext
    tempo = min(duration / (target * 0.94), 1.35)
    if tempo <= 1.02:
        return path, ext
    fixed = path.with_name(path.stem + "-fit.mp3")
    try:
        result = subprocess.run(
            ["ffmpeg", "-y", "-loglevel", "error", "-i", str(path), "-filter:a", f"atempo={tempo:.3f}", str(fixed)],
            capture_output=True, timeout=20, check=False,
        )
        if result.returncode == 0 and fixed.exists():
            path.unlink(missing_ok=True)
            return fixed, "mp3"
    except Exception:
        pass
    return path, ext


def _vtt_time(seconds: float) -> str:
    ms = max(0, int(round(seconds * 1000)))
    hours, rest = divmod(ms, 3_600_000)
    minutes, rest = divmod(rest, 60_000)
    secs, millis = divmod(rest, 1000)
    return f"{hours:02d}:{minutes:02d}:{secs:02d}.{millis:03d}"


def build_captions(video: dict) -> str:
    beats = video["beats"]
    fps = video.get("fps", FPS)
    duration = video["durationInFrames"] / fps
    lines = ["WEBVTT", ""]
    for index, beat in enumerate(beats):
        start = beat["from"] / fps
        end = beats[index + 1]["from"] / fps if index + 1 < len(beats) else duration
        lines.append(f"{index + 1}")
        lines.append(f"{_vtt_time(start)} --> {_vtt_time(end)}")
        lines.append(beat["say"])
        lines.append("")
    return "\n".join(lines)


def _root_tsx(video: dict, audio_files: list[str | None]) -> str:
    lines = [
        'import * as React from "react";',
        'import { AbsoluteFill, Audio, Composition, registerRoot, Sequence, staticFile } from "remotion";',
        'import { Reel } from "./Reel";',
        "",
        "const Host: React.FC = () => (",
        "  <AbsoluteFill>",
        "    <Reel />",
    ]
    beats = video["beats"]
    duration = video["durationInFrames"]
    for index, (beat, audio) in enumerate(zip(beats, audio_files)):
        if audio:
            end = beats[index + 1]["from"] if index + 1 < len(beats) else duration
            lines.append(
                f'    <Sequence from={{{beat["from"]}}} durationInFrames={{{max(1, end - beat["from"])}}}>'
                f'<Audio src={{staticFile("{audio}")}} /></Sequence>'
            )
    lines += [
        "  </AbsoluteFill>",
        ");",
        "",
        "const Root: React.FC = () => (",
        f'  <Composition id="Reel" component={{Host}} durationInFrames={{{video["durationInFrames"]}}} '
        f'fps={{{FPS}}} width={{1080}} height={{1920}} />',
        ");",
        "registerRoot(Root);",
        "",
    ]
    return "\n".join(lines)


def _browser_executable() -> str | None:
    return os.environ.get("REMOTION_BROWSER") or None


def _renderer_script() -> Path:
    return RENDERER_DIR / "render.mjs"


def _time_storyboard(video: dict, public: Path, audio_files: list[str | None]) -> dict:
    _, fps, tail = DATA_ENGINES[video.get("engine", "storyboard")]
    beats = []
    frame = 0
    for index, (beat, audio) in enumerate(zip(video["beats"], audio_files, strict=True)):
        if not audio:
            raise ValueError(f"Missing voice for beat {index + 1}")
        seconds = _duration_seconds(public / audio, audio.split(".")[-1])
        if not 0 < seconds <= 15:
            raise ValueError(f"Invalid narration duration for beat {index + 1}")
        beats.append({**beat, "from": frame, "audio": audio})
        frame += max(2 * fps, math.ceil((seconds + 0.35) * fps))
    if frame > 90 * fps:
        raise ValueError("Shorten the narration to fit 90 seconds")
    return {**video, "fps": fps, "beats": beats, "durationInFrames": frame + tail}


class _RenderRejected(RuntimeError):
    pass


@asynccontextmanager
async def _render_slot(gate, priority: int, gate_key):
    if gate is not None:
        await gate.acquire(priority, gate_key)
    try:
        yield
    finally:
        if gate is not None:
            gate.release(gate_key)


def _post_worker(url: str, token: str, payload: dict) -> bytes:
    headers = {"Content-Type": "application/json"}
    if token:
        headers["X-Render-Token"] = token
    request = urllib.request.Request(
        url, data=json.dumps(payload, ensure_ascii=False).encode("utf-8"), headers=headers, method="POST"
    )
    try:
        with urllib.request.urlopen(request, timeout=WORKER_TIMEOUT) as response:
            return response.read()
    except urllib.error.HTTPError as exc:
        body = exc.read().decode("utf-8", "replace")
        try:
            body = json.loads(body)["error"]
        except (ValueError, KeyError, TypeError):
            pass
        error = _RenderRejected if exc.code == 500 else RuntimeError
        raise error(f"Remotion render failed: {body}"[:1000]) from None
    except (urllib.error.URLError, TimeoutError, OSError) as exc:
        raise RuntimeError(f"Remotion worker unreachable: {getattr(exc, 'reason', exc)}") from None


def _parse_bundle(blob: bytes) -> tuple[dict, bytes]:
    malformed = RuntimeError("Remotion render failed: malformed worker response")
    if len(blob) < 5:
        raise malformed
    size = int.from_bytes(blob[:4], "big")
    if size == 0 or 4 + size >= len(blob):
        raise malformed
    try:
        header = json.loads(blob[4 : 4 + size].decode("utf-8"))
        meta, captions = header["meta"], header["captions"]
    except (ValueError, KeyError, TypeError):
        raise malformed from None
    if not isinstance(meta, dict) or not isinstance(captions, str):
        raise malformed
    return {"meta": meta, "captions": captions}, blob[4 + size :]


async def _render_remote(
    user_id: str, project_id: int, topic_id: str, video: dict, lesson_rev: str,
    gate, priority: int, gate_key,
) -> Path:
    directory = job_dir(user_id, project_id, topic_id)
    clear_job(user_id, project_id, topic_id)
    directory.mkdir(parents=True, exist_ok=True)
    try:
        write_progress(user_id, project_id, topic_id, "voice", 0.08)
        semaphore = asyncio.Semaphore(3)

        async def voice(index: int, text: str) -> dict | None:
            try:
                async with semaphore:
                    data = await asyncio.to_thread(tts.synthesize, text)
                return {"data": base64.b64encode(data).decode("ascii"), "ext": _audio_ext(data)}
            except Exception as exc:
                logger.warning("Reel narration unavailable for beat %s: %s", index, type(exc).__name__)
                return None

        audio = await asyncio.gather(*(voice(i, beat["say"]) for i, beat in enumerate(video["beats"])))
        return await _render_worker(user_id, project_id, topic_id, video, audio, lesson_rev, gate, priority, gate_key)
    except BaseException:
        write_progress(user_id, project_id, topic_id, "failed", 0.0)
        raise


def _public_video(video: dict, engine: str | None) -> dict:
    if engine == "authored":
        return {key: value for key, value in video.items() if key != "code"}
    return video


async def _render_worker(
    user_id: str, project_id: int, topic_id: str, video: dict, audio: list, lesson_rev: str,
    gate, priority: int, gate_key,
) -> Path:
    write_progress(user_id, project_id, topic_id, "rendering", 0.1)
    engine = video.get("engine") if video.get("engine") in DATA_ENGINES else "legacy"
    payload = {"engine": engine, "video": video, "audio": audio}
    url = os.environ["REEL_WORKER_URL"].rstrip("/") + "/render"
    async with _render_slot(gate, priority, gate_key):
        blob = await asyncio.to_thread(_post_worker, url, os.environ.get("REEL_WORKER_TOKEN", ""), payload)
    header, mp4 = _parse_bundle(blob)
    output = video_path(user_id, project_id, topic_id)
    output.write_bytes(mp4)
    captions_path(user_id, project_id, topic_id).write_text(header["captions"], encoding="utf-8")
    meta = {
        **_public_video(header["meta"], engine),
        "engine": header["meta"].get("engine", engine),
        "lesson_rev": lesson_rev,
        "renderer_rev": renderer_revision(),
    }
    meta_path(user_id, project_id, topic_id).write_text(json.dumps(meta, ensure_ascii=False), encoding="utf-8")
    write_progress(user_id, project_id, topic_id, "ready", 1.0)
    return output


def _validate_authored_script(video: dict) -> None:
    title, beats = video.get("title"), video.get("beats")
    if not isinstance(title, str) or not title.strip() or not isinstance(beats, list) or not beats:
        raise ValueError("An authored reel needs a title and spoken beats")
    scene = -1
    for index, beat in enumerate(beats, 1):
        if not isinstance(beat, dict):
            raise ValueError(f"Beat {index} must be an object")
        current = beat.get("scene")
        if type(current) is not int or current < 0 or current not in (scene, scene + 1):
            raise ValueError(f"Beat {index} needs a contiguous zero-based scene")
        if any(not isinstance(beat.get(key), str) or not beat[key].strip() for key in ("say", "visual")):
            raise ValueError(f"Beat {index} needs say and visual text")
        scene = current


async def _render_authored(video: dict, entry: Path, render, progress) -> Path:
    from agent.authored import animation_turn

    feedback = ""
    for attempt in range(3):
        progress("animation", 0.1)
        code = await animation_turn(video, feedback=feedback)
        if not isinstance(code, str) or not code.strip() or len(code) > AUTHORED_MAX_CODE:
            raise ValueError("Authored animation code is invalid")
        video = {**video, "code": code}
        entry.write_text(json.dumps(video, ensure_ascii=False), encoding="utf-8")
        try:
            return await render(video)
        except _RenderRejected as exc:
            if attempt == 2:
                raise
            feedback = str(exc)
    raise AssertionError("Authored render retry loop did not terminate")


async def render_reel_video(
    user_id: str, project_id: int, topic_id: str, video: dict, lesson_rev: str = "",
    gate=None, priority: int = 0, gate_key=None,
) -> Path:
    remote = bool(os.environ.get("REEL_WORKER_URL"))
    if video.get("engine") == "authored":
        try:
            _validate_authored_script(video)
            return await _render_with_local_audio(
                user_id, project_id, topic_id, video, lesson_rev, gate, priority, gate_key, remote
            )
        except BaseException:
            write_progress(user_id, project_id, topic_id, "failed", 0.0)
            raise
    if remote:
        return await _render_remote(user_id, project_id, topic_id, video, lesson_rev, gate, priority, gate_key)
    return await _render_with_local_audio(
        user_id, project_id, topic_id, video, lesson_rev, gate, priority, gate_key, remote
    )


async def _render_with_local_audio(
    user_id: str, project_id: int, topic_id: str, video: dict, lesson_rev: str,
    gate, priority: int, gate_key, remote: bool,
) -> Path:
    directory = job_dir(user_id, project_id, topic_id)
    directory.mkdir(parents=True, exist_ok=True)
    for stale in (
        *(entry for entry, _, _ in DATA_ENGINES.values()),
        "reel.mp4", "rendering.mp4", "captions.vtt", "meta.json", "progress.json",
    ):
        (directory / stale).unlink(missing_ok=True)
    public = directory / "public"
    if public.exists():
        shutil.rmtree(public)
    public.mkdir(parents=True, exist_ok=True)
    data_engine = video.get("engine") if video.get("engine") in DATA_ENGINES else None
    story = data_engine is not None
    if not story:
        (directory / "Reel.tsx").write_text(video["code"], encoding="utf-8")
        (directory / "kit.tsx").write_text((RENDERER_DIR / "kit.tsx").read_text(encoding="utf-8"), encoding="utf-8")
    write_progress(user_id, project_id, topic_id, "voice", 0.08)

    semaphore = asyncio.Semaphore(3)
    beats = video["beats"]

    def fit(data: bytes, index: int) -> tuple[bytes, str]:
        ext = _audio_ext(data)
        next_from = beats[index + 1]["from"] if index + 1 < len(beats) else video["durationInFrames"]
        gap = max(0.5, (next_from - beats[index]["from"]) / FPS)
        temp = public / f"voice-{index}.{ext}"
        temp.write_bytes(data)
        path, final_ext = _fit_audio(temp, ext, gap)
        if path != temp:
            path.rename(public / f"voice-{index}.{final_ext}")
            return (public / f"voice-{index}.{final_ext}").read_bytes(), final_ext
        return data, final_ext

    async def voice(index: int, text: str) -> str | None:
        try:
            async with semaphore:
                data = await asyncio.to_thread(tts.synthesize, text)
                if story:
                    ext = _audio_ext(data)
                else:
                    data, ext = await asyncio.to_thread(fit, data, index)
            name = f"voice-{index}.{ext}"
            (public / name).write_bytes(data)
            return name
        except Exception as exc:
            logger.warning("Reel narration unavailable for beat %s: %s", index, type(exc).__name__)
            return None

    audio_files = await asyncio.gather(*(voice(index, beat["say"]) for index, beat in enumerate(beats)))
    if story:
        video = await asyncio.to_thread(_time_storyboard, video, public, audio_files)
        entry = directory / DATA_ENGINES[data_engine][0]
        if data_engine != "authored":
            entry.write_text(json.dumps(video, ensure_ascii=False), encoding="utf-8")
    else:
        entry = directory / "root.tsx"
        entry.write_text(_root_tsx(video, audio_files), encoding="utf-8")
    (directory / "captions.vtt").write_text(build_captions(video), encoding="utf-8")

    output = video_path(user_id, project_id, topic_id)
    staging = directory / "rendering.mp4"
    command = [
        "node", str(_renderer_script()), str(entry), str(staging),
    ]
    browser = _browser_executable()
    if browser:
        command.append(browser)

    async def render(timed: dict) -> Path:
        if remote:
            return await _render_worker(
                user_id, project_id, topic_id, timed, audio, lesson_rev, gate, priority, gate_key
            )
        write_progress(user_id, project_id, topic_id, "rendering", 0.1)
        async with _render_slot(gate, priority, gate_key):
            return await _run_render(
                user_id, project_id, topic_id, directory, staging, command, lesson_rev, timed, publish_to=output
            )

    if data_engine == "authored":
        audio = []
        if remote:
            for beat in video["beats"]:
                data = (public / beat["audio"]).read_bytes()
                audio.append({
                    "data": base64.b64encode(data).decode("ascii"), "ext": _audio_ext(data),
                })
        def progress(phase: str, value: float) -> None:
            write_progress(user_id, project_id, topic_id, phase, value)

        return await _render_authored(video, entry, render, progress)
    return await render(video)


def _kill_process_group(process) -> None:
    try:
        os.killpg(os.getpgid(process.pid), signal.SIGKILL)
    except Exception:
        try:
            process.kill()
        except Exception:
            pass


def _check_story_motion(output: Path, video: dict) -> None:
    if not shutil.which("ffmpeg"):
        logger.warning("Motion audit skipped because ffmpeg is missing")
        return
    audit = subprocess.run(
        ["ffmpeg", "-nostdin", "-hide_banner", "-i", str(output), "-an", "-vf",
         "fps=6,scale=270:480,crop=220:270:25:105,freezedetect=n=-48dB:d=3", "-f", "null", "-"],
        capture_output=True, text=True, timeout=45, check=True,
    )
    starts = re.findall(r"freeze_start: ([0-9.]+)", audit.stderr)
    if not starts:
        return
    fps = video.get("fps", FPS)
    beats = video["beats"]
    if video.get("engine") != "authored":
        beat = sum(b["from"] <= float(starts[0]) * fps for b in beats)
        raise ValueError(f"Beat {beat} holds still for 3 seconds. Shorten it or use a visible action.")
    # Authored timing is fixed by narration, so point the repair at scene-local frames.
    spans = []
    durations = re.findall(r"freeze_duration: ([0-9.]+)", audit.stderr)
    end = video.get("durationInFrames", 0) / fps
    for start, duration in zip(starts, durations + [str(end - float(starts[-1]))]):
        frame = round(float(start) * fps)
        scene = [b for b in beats if b["from"] <= frame][-1]["scene"]
        offset = next(b["from"] for b in beats if b["scene"] == scene)
        spans.append(f"Scene{scene + 1} local frames {frame - offset} to {frame - offset + round(float(duration) * fps)}")
    raise ValueError(
        "Beat motion: the middle of the frame, y 420 to 1500, holds still in "
        + "; ".join(spans)
        + ". Keep timing unchanged and add continuous visible motion there, such as flowing particles or a moving arrow."
    )


async def _run_render(
    user_id: str, project_id: int, topic_id: str, directory: Path, output: Path,
    command: list[str], lesson_rev: str, video: dict, publish_to: Path | None = None,
) -> Path:
    env = {**os.environ, "REEL_PYTHON": sys.executable}
    if video.get("engine") == "explainer":
        env["REEL_RENDER_SCALE"] = "1"
    process = await asyncio.create_subprocess_exec(
        *command,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE,
        cwd=str(RENDERER_DIR),
        start_new_session=True,
        env=env,
    )
    stderr_lines: list[str] = []

    async def read_stdout() -> None:
        assert process.stdout is not None
        async for raw in process.stdout:
            line = raw.decode("utf-8", "replace").strip()
            if line.startswith("PROGRESS "):
                try:
                    value = float(line.split(" ", 1)[1])
                    write_progress(user_id, project_id, topic_id, "rendering", 0.1 + 0.85 * value)
                except ValueError:
                    pass
            elif line.startswith("{"):
                logger.info("reel_render %s", line)

    async def read_stderr() -> None:
        assert process.stderr is not None
        async for raw in process.stderr:
            stderr_lines.append(raw.decode("utf-8", "replace"))
            if len(stderr_lines) > 200:
                stderr_lines.pop(0)

    try:
        await asyncio.wait_for(
            asyncio.gather(read_stdout(), read_stderr(), process.wait()),
            timeout=480 if video.get("engine") in DATA_ENGINES else 240,
        )
    except TimeoutError:
        _kill_process_group(process)
        await process.communicate()
        output.unlink(missing_ok=True)
        write_progress(user_id, project_id, topic_id, "failed", 0.0)
        raise _RenderRejected("Remotion render timed out") from None
    except asyncio.CancelledError:
        _kill_process_group(process)
        output.unlink(missing_ok=True)
        raise
    if process.returncode != 0 or not output.exists():
        error = "".join(stderr_lines)
        detail = re.search(r"(?:Beat [0-9]+: |Visual review: |Authored code[ :])[^\n]{1,600}", error)
        tail = detail[0] if detail else error[-800:]
        tail = tail.replace(str(directory), "<job>").replace(str(_cache_root()), "<cache>")
        output.unlink(missing_ok=True)
        write_progress(user_id, project_id, topic_id, "failed", 0.0)
        raise _RenderRejected(f"Remotion render failed: {tail}")
    if video.get("engine") in DATA_ENGINES:
        try:
            await asyncio.to_thread(_check_story_motion, output, video)
        except Exception as exc:
            output.unlink(missing_ok=True)
            write_progress(user_id, project_id, topic_id, "failed", 0.0)
            if video.get("engine") == "authored" and isinstance(exc, ValueError):
                raise _RenderRejected(f"Visual review: {exc}") from exc
            raise
    published = output
    if publish_to is not None:
        os.replace(output, publish_to)
        published = publish_to
    meta_path(user_id, project_id, topic_id).write_text(
        json.dumps({
            **_public_video(video, video.get("engine")), "lesson_rev": lesson_rev, "renderer_rev": renderer_revision(),
        }, ensure_ascii=False),
        encoding="utf-8",
    )
    write_progress(user_id, project_id, topic_id, "ready", 1.0)
    return published
