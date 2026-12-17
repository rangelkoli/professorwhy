"""Local speech-to-text: normalize browser audio with ffmpeg and transcribe with whisper-cli."""

import os
import re
import shutil
import subprocess
import tempfile
from pathlib import Path

MODEL_CANDIDATES = (
    os.getenv("WHISPER_MODEL"),
    str(Path.home() / ".gorg" / "models" / "ggml-large-v3-turbo-q5_0.bin"),
    str(Path.home() / ".cache" / "whisper" / "ggml-base.en.bin"),
    str(Path.home() / ".cache" / "whisper" / "ggml-small.en.bin"),
)


def _binary() -> str | None:
    return os.getenv("WHISPER_BIN") or shutil.which("whisper-cli")


def _model() -> str | None:
    return next((path for path in MODEL_CANDIDATES if path and Path(path).exists()), None)


def available() -> bool:
    return _binary() is not None and _model() is not None


def transcribe(audio: bytes) -> str:
    binary, model = _binary(), _model()
    if binary is None or model is None:
        raise RuntimeError("whisper-cli or a ggml model is not installed")
    with tempfile.TemporaryDirectory() as tmp:
        source = Path(tmp) / "input"
        source.write_bytes(audio)
        wav = Path(tmp) / "input.wav"
        ffmpeg = shutil.which("ffmpeg")
        if ffmpeg is not None:
            subprocess.run(
                [
                    ffmpeg,
                    "-y",
                    "-nostdin",
                    "-loglevel",
                    "error",
                    "-protocol_whitelist",
                    "file",
                    "-i",
                    str(source),
                    "-ar",
                    "16000",
                    "-ac",
                    "1",
                    str(wav),
                ],
                check=True,
                capture_output=True,
                timeout=30,
            )
        else:
            wav = source
        proc = subprocess.run(
            [binary, "-m", model, "-f", str(wav), "-l", "en", "-nt", "-np"],
            check=True,
            capture_output=True,
            text=True,
            timeout=90,
        )
    text = " ".join(proc.stdout.split()).strip()
    text = " ".join(re.sub(r"\[[^\]]*\]|\([^)]*\)", " ", text).split()).strip()
    return text
