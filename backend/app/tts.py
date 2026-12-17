import base64
import hashlib
import io
import json
import logging
import os
import struct
import tempfile
import threading
import time
import urllib.error
import urllib.request
import wave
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
MODEL_DIR = Path(__file__).resolve().parent.parent / "models"
CACHE_DIR = Path(__file__).resolve().parent.parent / ".cache" / "tts"
SAMPLE_RATE = 24000

_lock = threading.RLock()
_kokoro = None
_inflight: dict[Path, threading.Event] = {}
_inflight_lock = threading.Lock()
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
        urllib.request.urlretrieve(url, tmp)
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
    return base64.b64decode(data)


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
        done.wait()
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
    else:
        model = os.getenv("GEMINI_TTS_MODEL", GEMINI_TTS_MODEL)
        voice = os.getenv("GEMINI_TTS_VOICE", GEMINI_TTS_VOICE)
        key = hashlib.sha256(f"gemini|{model}|{voice}|{text}".encode()).hexdigest()
        render = gemini_synthesize
    return _synthesize_cached(key, lambda: render(text, api_key))


def _retry_after(exc: urllib.error.HTTPError) -> float | None:
    if exc.code != 429:
        return None
    value = exc.headers.get("Retry-After") if exc.headers else None
    if value is None:
        return None
    try:
        return max(0.0, float(value))
    except ValueError:
        return None


def synthesize(text: str) -> bytes:
    provider = os.getenv("TTS_PROVIDER", "cartesia").strip().lower() or "cartesia"
    if provider not in ("kokoro", "cartesia", "gemini"):
        raise ValueError(f"Unknown TTS_PROVIDER {provider!r}; expected 'kokoro', 'cartesia', or 'gemini'")
    if provider == "kokoro":
        return _synthesize_kokoro(text)
    env_key = "CARTESIA_API_KEY" if provider == "cartesia" else "GEMINI_API_KEY"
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
