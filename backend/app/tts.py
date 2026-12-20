import asyncio
import base64
import hashlib
import io
import json
import logging
import math
import os
import shutil
import struct
import tempfile
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import wave
from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np

logger = logging.getLogger(__name__)

MODEL_URL = "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0"
CARTESIA_URL = "https://api.cartesia.ai/tts/bytes"
CARTESIA_VERSION = "2026-08-14"
CARTESIA_MODEL = "sonic-3.6"
CARTESIA_VOICE = "db6b0ed5-d5d3-463d-ae85-518a07d3c2b4"  # Skylar
GEMINI_TTS_URL = "https://generativelanguage.googleapis.com/v1beta/interactions"
GEMINI_TTS_MODEL = "gemini-3.8-flash-lite-tts"
GEMINI_TTS_VOICE = "Kore"
DEEPGRAM_SPEAK_URL = "https://api.deepgram.com/v1/speak"
DEEPGRAM_TTS_MODEL = "aura-2-thalia-en"
MODEL_DIR = Path(__file__).resolve().parent.parent / "models"
CACHE_DIR = Path(__file__).resolve().parent.parent / ".cache" / "tts"
SAMPLE_RATE = 24000

_lock = threading.RLock()
_kokoro = None
_inflight: dict[Path, threading.Event] = {}
_inflight_lock = threading.Lock()
_narration_pool = ThreadPoolExecutor(max_workers=2, thread_name_prefix="lesson-voice")
_cooldown_until: dict[str, float] = {}
TTS_COOLDOWN_SECONDS = 60.0
RATE_LIMIT_RETRIES = 2
RATE_LIMIT_WAIT_LIMIT = 15.0


def _writable_dir(path: Path) -> bool:
    try:
        path.mkdir(parents=True, exist_ok=True)
        probe = path / ".write-test"
        probe.write_text("")
        probe.unlink()
        return True
    except OSError:
        return False


def _writable_or_temp(path: Path, name: str) -> Path:
    if _writable_dir(path):
        return path
    fallback = Path(tempfile.gettempdir()) / name
    fallback.mkdir(parents=True, exist_ok=True)
    return fallback


def wav_bytes(samples, sr: int) -> bytes:
    pcm = np.clip(np.asarray(samples, dtype=np.float32), -1.0, 1.0)
    pcm = (pcm * 32767).astype("<i2")
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wav:
        wav.setnchannels(1)
        wav.setsampwidth(2)
        wav.setframerate(sr)
        wav.writeframes(pcm.tobytes())
    return buf.getvalue()


def _download(path: Path, name: str) -> None:
    url = f"{MODEL_URL}/{name}"
    logger.info("Downloading Kokoro model file %s", name)
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=path.parent)
    os.close(fd)
    try:
        with urllib.request.urlopen(url, timeout=60) as res, open(tmp, "wb") as out:
            shutil.copyfileobj(res, out)
        os.replace(tmp, path)
    except BaseException:
        Path(tmp).unlink(missing_ok=True)
        raise


def _model_path(name: str, env: str) -> Path:
    override = os.getenv(env)
    if override:
        path = Path(override)
    else:
        path = MODEL_DIR / name
        if not path.exists():
            path = _writable_or_temp(MODEL_DIR, "professorwhy-models") / name
    if not path.exists():
        _download(path, name)
    return path


def get_kokoro():
    global _kokoro
    with _lock:
        if _kokoro is None:
            from kokoro_onnx import Kokoro

            _kokoro = Kokoro(
                str(_model_path("kokoro-v1.0.int8.onnx", "KOKORO_MODEL_PATH")),
                str(_model_path("voices-v1.0.bin", "KOKORO_VOICES_PATH")),
            )
        return _kokoro


def _cache_dir() -> Path:
    override = os.getenv("TTS_CACHE_DIR")
    if override:
        return Path(override)
    return _writable_or_temp(CACHE_DIR, "professorwhy-tts-cache")


def cartesia_synthesize(text: str, api_key: str) -> bytes:
    model = os.getenv("CARTESIA_MODEL_ID", CARTESIA_MODEL)
    voice = os.getenv("CARTESIA_VOICE_ID", CARTESIA_VOICE)
    speed = float(os.getenv("CARTESIA_SPEED", "1.0"))
    payload = {
        "model_id": model,
        "transcript": text,
        "voice": {"mode": "id", "id": voice},
        "language": "en",
        "output_format": {"container": "wav", "encoding": "pcm_s16le", "sample_rate": SAMPLE_RATE},
        "generation_config": {"speed": speed},
    }
    req = urllib.request.Request(
        CARTESIA_URL,
        data=json.dumps(payload).encode(),
        headers={
            "X-API-Key": api_key,
            "Cartesia-Version": CARTESIA_VERSION,
            "Content-Type": "application/json",
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=60) as res:
        return _fix_wav_sizes(res.read())


def _find_audio(obj):
    if isinstance(obj, dict):
        mime = obj.get("mime_type") or obj.get("mimeType") or ""
        if obj.get("type") == "audio" or (isinstance(mime, str) and mime.startswith("audio/")):
            data = obj.get("data")
            if isinstance(data, str) and data:
                return data
        for value in obj.values():
            found = _find_audio(value)
            if found:
                return found
    elif isinstance(obj, list):
        for value in obj:
            found = _find_audio(value)
            if found:
                return found
    return None


def gemini_synthesize(text: str, api_key: str) -> bytes:
    model = os.getenv("GEMINI_TTS_MODEL", GEMINI_TTS_MODEL)
    voice = os.getenv("GEMINI_TTS_VOICE", GEMINI_TTS_VOICE)
    payload = {
        "model": model,
        "input": [{"type": "user_input", "content": [{"type": "text", "text": text}]}],
        "response_format": {"type": "audio", "mime_type": "audio/wav", "sample_rate": SAMPLE_RATE},
        "generation_config": {"speech_config": [{"voice": voice}]},
    }
    req = urllib.request.Request(
        GEMINI_TTS_URL,
        data=json.dumps(payload).encode(),
        headers={
            "x-goog-api-key": api_key,
            "Content-Type": "application/json",
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=60) as res:
        body = json.loads(res.read())
    data = _find_audio(body.get("steps", []))
    if not data:
        raise RuntimeError("Gemini TTS returned no audio")
    wav = _fix_wav_sizes(base64.b64decode(data))
    if wav[:4] != b"RIFF":
        raise RuntimeError("Gemini TTS returned non-WAV audio")
    return wav


def _deepgram_request(text: str, api_key: str, container: str) -> urllib.request.Request:
    model = os.getenv("DEEPGRAM_TTS_MODEL", DEEPGRAM_TTS_MODEL)
    query = urllib.parse.urlencode(
        {
            "model": model,
            "encoding": "linear16",
            "sample_rate": SAMPLE_RATE,
            "container": container,
        }
    )
    return urllib.request.Request(
        f"{DEEPGRAM_SPEAK_URL}?{query}",
        data=json.dumps({"text": text}).encode(),
        headers={
            "Authorization": f"Token {api_key}",
            "Content-Type": "application/json",
        },
        method="POST",
    )


def deepgram_synthesize(text: str, api_key: str) -> bytes:
    req = _deepgram_request(text, api_key, "wav")
    with urllib.request.urlopen(req, timeout=60) as res:
        wav = _fix_wav_sizes(res.read())
    if wav[:4] != b"RIFF":
        raise RuntimeError("Deepgram TTS returned non-WAV audio")
    return wav


def deepgram_synthesize_stream(text: str, api_key: str) -> Iterator[bytes]:
    req = _deepgram_request(text, api_key, "none")
    with urllib.request.urlopen(req, timeout=60) as res:
        while True:
            chunk = res.read(4096)
            if not chunk:
                break
            yield chunk


def _audio_part(part: dict) -> bytes | None:
    data = part.get("data")
    if not isinstance(data, str) or not data:
        return None
    mime = part.get("mime_type") or part.get("mimeType") or ""
    if part.get("type") != "audio" and not (isinstance(mime, str) and mime.startswith("audio/")):
        return None
    try:
        return base64.b64decode(data)
    except ValueError:
        return None


def _stream_audio_parts(delta) -> Iterator[bytes]:
    if not isinstance(delta, dict):
        return
    direct = _audio_part(delta)
    if direct:
        yield direct
        return
    content = delta.get("content")
    if isinstance(content, list):
        for part in content:
            if isinstance(part, dict):
                chunk = _audio_part(part)
                if chunk:
                    yield chunk


def gemini_synthesize_stream(text: str, api_key: str) -> Iterator[bytes]:
    model = os.getenv("GEMINI_TTS_MODEL", GEMINI_TTS_MODEL)
    voice = os.getenv("GEMINI_TTS_VOICE", GEMINI_TTS_VOICE)
    payload = {
        "model": model,
        "input": [{"type": "user_input", "content": [{"type": "text", "text": text}]}],
        "response_format": {
            "type": "audio",
            "mime_type": "audio/l16;codec=pcm;rate=24000",
            "sample_rate": SAMPLE_RATE,
        },
        "generation_config": {"speech_config": [{"voice": voice}]},
        "stream": True,
    }
    req = urllib.request.Request(
        GEMINI_TTS_URL,
        data=json.dumps(payload).encode(),
        headers={
            "x-goog-api-key": api_key,
            "Content-Type": "application/json",
        },
        method="POST",
    )
    deadline = time.monotonic() + 120
    with urllib.request.urlopen(req, timeout=60) as res:
        for raw in res:
            if time.monotonic() > deadline:
                raise TimeoutError("Gemini TTS stream exceeded its deadline")
            line = raw.decode("utf-8", "ignore") if isinstance(raw, bytes) else str(raw)
            line = line.strip()
            if not line.startswith("data:"):
                continue
            data = line[5:].strip()
            if not data or data == "[DONE]":
                continue
            try:
                event = json.loads(data)
            except json.JSONDecodeError:
                continue
            if not isinstance(event, dict):
                continue
            event_type = event.get("event_type")
            if event_type is not None and event_type != "step.delta":
                continue
            yield from _stream_audio_parts(event.get("delta"))


def wav_to_pcm(data: bytes) -> bytes:
    if len(data) < 12 or data[:4] != b"RIFF" or data[8:12] != b"WAVE":
        return data
    i = 12
    while i + 8 <= len(data):
        chunk = data[i : i + 4]
        size = struct.unpack("<I", data[i + 4 : i + 8])[0]
        if chunk == b"data":
            return data[i + 8 :]
        i += 8 + size + (size & 1)
    return data


TTS_PROVIDERS = ("kokoro", "cartesia", "gemini", "deepgram")
TTS_API_KEYS = {
    "cartesia": "CARTESIA_API_KEY",
    "gemini": "GEMINI_API_KEY",
    "deepgram": "DEEPGRAM_API_KEY",
}
def stream_synthesize(text: str) -> Iterator[bytes]:
    provider = os.getenv("TTS_PROVIDER", "cartesia").strip().lower() or "cartesia"
    if provider not in TTS_PROVIDERS:
        raise ValueError(f"Unknown TTS_PROVIDER {provider!r}; expected 'kokoro', 'cartesia', 'gemini', or 'deepgram'")
    if provider not in ("gemini", "deepgram"):
        yield wav_to_pcm(synthesize(text))
        return
    streamer = gemini_synthesize_stream if provider == "gemini" else deepgram_synthesize_stream
    env_key = TTS_API_KEYS[provider]
    api_key = os.getenv(env_key)
    if not api_key:
        raise RuntimeError(
            f"{env_key} is required when TTS_PROVIDER={provider}. "
            f"Set {env_key}, or set TTS_PROVIDER=kokoro for local development."
        )
    if time.monotonic() >= _cooldown_until.get(provider, 0.0):
        yielded = False
        try:
            for chunk in streamer(text, api_key):
                if not chunk:
                    continue
                yielded = True
                yield chunk
            if yielded:
                return
            raise RuntimeError(f"{provider.capitalize()} TTS returned no audio")
        except Exception as exc:
            if yielded:
                _cooldown_until[provider] = time.monotonic() + TTS_COOLDOWN_SECONDS
                logger.warning("%s TTS stream failed mid-reply (%s)", provider.capitalize(), exc)
                return
            _cooldown_until[provider] = time.monotonic() + TTS_COOLDOWN_SECONDS
            logger.warning("%s TTS stream failed (%s); falling back to Kokoro", provider.capitalize(), exc)
    yield wav_to_pcm(_synthesize_kokoro(text))


def _fix_wav_sizes(data: bytes) -> bytes:
    if data[:4] != b"RIFF" or data[8:12] != b"WAVE":
        return data
    idx = data.find(b"data")
    if idx == -1 or idx + 8 > len(data):
        return data
    out = bytearray(data)
    out[4:8] = struct.pack("<I", len(data) - 8)
    out[idx + 4 : idx + 8] = struct.pack("<I", len(data) - idx - 8)
    return bytes(out)


# ponytail: bounds parallel ONNX runs so a burst can't oversubscribe the CPU; Cartesia stays unbounded
_kokoro_slots = threading.BoundedSemaphore(3)


def _trim_cache(cache: Path, keep: Path) -> None:
    try:
        limit = int(os.getenv("TTS_CACHE_MAX_FILES", "500"))
    except ValueError:
        limit = 500
    if limit <= 0:
        return
    try:
        files = sorted(
            (item for item in cache.glob("*.wav") if item != keep),
            key=lambda item: item.stat().st_mtime,
        )
    except OSError:
        return
    for item in files[: max(0, len(files) - limit + 1)]:
        try:
            item.unlink()
        except OSError:
            pass


def _synthesize_cached(cache_key: str, render) -> bytes:
    cache = _cache_dir()
    path = cache / f"{cache_key}.wav"
    while True:
        if path.exists():
            return path.read_bytes()
        with _inflight_lock:
            done = _inflight.get(path)
            if done is None:
                done = _inflight[path] = threading.Event()
                break
        if not done.wait(timeout=120):
            raise RuntimeError("TTS render timed out")
    try:
        if path.exists():
            return path.read_bytes()
        data = render()
        try:
            cache.mkdir(parents=True, exist_ok=True)
            fd, tmp = tempfile.mkstemp(dir=cache, suffix=".wav")
            try:
                with os.fdopen(fd, "wb") as f:
                    f.write(data)
                os.replace(tmp, path)
                _trim_cache(cache, path)
            except BaseException:
                Path(tmp).unlink(missing_ok=True)
                raise
        except OSError as exc:
            logger.warning("Could not cache TTS audio: %s", exc)
        return data
    finally:
        with _inflight_lock:
            del _inflight[path]
        done.set()


def _synthesize_kokoro(text: str) -> bytes:
    voice = os.getenv("KOKORO_VOICE", "af_heart")
    speed = float(os.getenv("KOKORO_SPEED", "1.0"))
    key = hashlib.sha256(f"{voice}|{speed}|{text}".encode()).hexdigest()

    def render():
        with _kokoro_slots:
            samples, sr = get_kokoro().create(text, voice=voice, speed=speed, lang="en-us")
        return wav_bytes(samples, sr)

    return _synthesize_cached(key, render)


def _synthesize_cloud(provider: str, text: str, api_key: str) -> bytes:
    if provider == "cartesia":
        model = os.getenv("CARTESIA_MODEL_ID", CARTESIA_MODEL)
        voice = os.getenv("CARTESIA_VOICE_ID", CARTESIA_VOICE)
        speed = float(os.getenv("CARTESIA_SPEED", "1.0"))
        key = hashlib.sha256(f"cartesia|{model}|{voice}|{speed}|{text}".encode()).hexdigest()
        render = cartesia_synthesize
    elif provider == "deepgram":
        model = os.getenv("DEEPGRAM_TTS_MODEL", DEEPGRAM_TTS_MODEL)
        key = hashlib.sha256(f"deepgram|{model}|{text}".encode()).hexdigest()
        render = deepgram_synthesize
    else:
        model = os.getenv("GEMINI_TTS_MODEL", GEMINI_TTS_MODEL)
        voice = os.getenv("GEMINI_TTS_VOICE", GEMINI_TTS_VOICE)
        key = hashlib.sha256(f"gemini|{model}|{voice}|{text}".encode()).hexdigest()
        render = gemini_synthesize

    def guarded() -> bytes:
        # A waiter that queued before the owner hit a provider failure must not retry the same call.
        if time.monotonic() < _cooldown_until.get(provider, 0.0):
            raise RuntimeError(f"{provider} TTS cooling down")
        return render(text, api_key)

    return _synthesize_cached(key, guarded)


def _retry_after(exc: urllib.error.HTTPError) -> float | None:
    if exc.code != 429:
        return None
    value = exc.headers.get("Retry-After") if exc.headers else None
    if value is None:
        return None
    try:
        wait = float(value)
    except ValueError:
        return None
    if not math.isfinite(wait):
        return None
    return min(max(0.0, wait), 3600.0)


async def warm_narration(items: list[dict]) -> None:
    """Fill the playback cache without occupying the request thread pool."""
    lines = dict.fromkeys(
        beat["say"].strip()
        for item in items if item.get("kind") == "segment"
        for beat in (item.get("scene") or {}).get("beats") or []
        if beat.get("say") and not beat.get("audio")
    )
    loop = asyncio.get_running_loop()
    for line in lines:
        if not 0 < len(line) <= 500:
            continue
        try:
            await loop.run_in_executor(_narration_pool, synthesize, line)
        except Exception as exc:
            logger.warning("Lesson narration unavailable: %s", type(exc).__name__)


def synthesize(text: str) -> bytes:
    provider = os.getenv("TTS_PROVIDER", "cartesia").strip().lower() or "cartesia"
    if provider not in TTS_PROVIDERS:
        raise ValueError(f"Unknown TTS_PROVIDER {provider!r}; expected 'kokoro', 'cartesia', 'gemini', or 'deepgram'")
    if provider == "kokoro":
        return _synthesize_kokoro(text)
    env_key = TTS_API_KEYS[provider]
    api_key = os.getenv(env_key)
    if not api_key:
        raise RuntimeError(
            f"{env_key} is required when TTS_PROVIDER={provider}. "
            f"Set {env_key}, or set TTS_PROVIDER=kokoro for local development."
        )
    if time.monotonic() < _cooldown_until.get(provider, 0.0):
        return _synthesize_kokoro(text)
    for attempt in range(RATE_LIMIT_RETRIES + 1):
        try:
            return _synthesize_cloud(provider, text, api_key)
        except urllib.error.HTTPError as exc:
            wait = _retry_after(exc)
            if wait is not None and wait <= RATE_LIMIT_WAIT_LIMIT and attempt < RATE_LIMIT_RETRIES:
                logger.info("%s TTS rate limited; retrying in %.1fs", provider.capitalize(), wait)
                time.sleep(wait)
                continue
            cooldown = wait if wait is not None and wait > RATE_LIMIT_WAIT_LIMIT else TTS_COOLDOWN_SECONDS
            _cooldown_until[provider] = time.monotonic() + cooldown
            logger.warning("%s TTS failed (%s); falling back to Kokoro", provider.capitalize(), exc)
            break
        except Exception as exc:
            _cooldown_until[provider] = time.monotonic() + TTS_COOLDOWN_SECONDS
            logger.warning("%s TTS failed (%s); falling back to Kokoro", provider.capitalize(), exc)
            break
    return _synthesize_kokoro(text)
