import hashlib
import io
import logging
import os
import tempfile
import threading
import urllib.request
import wave
from pathlib import Path

import numpy as np

logger = logging.getLogger(__name__)

MODEL_URL = "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0"
MODEL_DIR = Path(__file__).resolve().parent.parent / "models"
CACHE_DIR = Path(__file__).resolve().parent.parent / ".cache" / "tts"
SAMPLE_RATE = 24000

_lock = threading.RLock()
_kokoro = None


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
    path = Path(override) if override else MODEL_DIR / name
    if not path.exists():
        _download(path, name)
    return path


def get_kokoro():
    global _kokoro
    with _lock:
        if _kokoro is None:
            from kokoro_onnx import Kokoro

            _kokoro = Kokoro(
                str(_model_path("kokoro-v1.0.onnx", "KOKORO_MODEL_PATH")),
                str(_model_path("voices-v1.0.bin", "KOKORO_VOICES_PATH")),
            )
        return _kokoro


def _cache_dir() -> Path:
    override = os.getenv("TTS_CACHE_DIR")
    return Path(override) if override else CACHE_DIR


def synthesize(text: str) -> bytes:
    voice = os.getenv("KOKORO_VOICE", "af_heart")
    speed = float(os.getenv("KOKORO_SPEED", "1.0"))
    key = hashlib.sha256(f"{voice}|{speed}|{text}".encode()).hexdigest()
    cache = _cache_dir()
    path = cache / f"{key}.wav"
    if path.exists():
        return path.read_bytes()
    with _lock:
        if path.exists():
            return path.read_bytes()
        samples, sr = get_kokoro().create(text, voice=voice, speed=speed, lang="en-us")
        data = wav_bytes(samples, sr)
        cache.mkdir(parents=True, exist_ok=True)
        fd, tmp = tempfile.mkstemp(dir=cache, suffix=".wav")
        try:
            with os.fdopen(fd, "wb") as f:
                f.write(data)
            os.replace(tmp, path)
        except BaseException:
            Path(tmp).unlink(missing_ok=True)
            raise
    return data
