"""Speech-to-text: Deepgram or Gemini when configured, otherwise local ffmpeg plus whisper-cli."""

import base64
import json
import logging
import os
import re
import shutil
import subprocess
import tempfile
import urllib.parse
import urllib.request
from pathlib import Path

logger = logging.getLogger(__name__)

GEMINI_URL = "https://generativelanguage.googleapis.com/v1beta/models"
GEMINI_MODEL = "gemini-3.5-flash-lite"
DEEPGRAM_LISTEN_URL = "https://api.deepgram.com/v1/listen"
DEEPGRAM_MODEL = "nova-3"
PROMPT = "Transcribe this audio verbatim. Return only the transcript."
GEMINI_MIMES = {
    "audio/wav",
    "audio/x-wav",
    "audio/mp3",
    "audio/mpeg",
    "audio/aiff",
    "audio/aac",
    "audio/ogg",
    "audio/flac",
    "audio/webm",
    "audio/mp4",
    "audio/m4a",
}
_NON_SPEECH = re.compile(
    r"\[(?:blank_audio|music|noise|silence|inaudible|applause|laughter)[^\]]*\]"
    r"|\((?:inaudible|laughs|laughter|music|silence|applause)\)",
    re.IGNORECASE,
)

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


def _clean(text: str) -> str:
    return " ".join(_NON_SPEECH.sub(" ", text).split()).strip()


def _normalize_mime(mime: str) -> str:
    base = (mime or "").split(";")[0].strip().lower()
    if base in GEMINI_MIMES:
        return base
    if not base or base == "application/octet-stream":
        return "audio/webm"
    return base


def _transcode_wav(audio: bytes) -> tuple[bytes, str] | None:
    ffmpeg = shutil.which("ffmpeg")
    if ffmpeg is None:
        return None
    with tempfile.TemporaryDirectory() as tmp:
        source = Path(tmp) / "input"
        source.write_bytes(audio)
        wav = Path(tmp) / "input.wav"
        try:
            subprocess.run(
                [ffmpeg, "-y", "-nostdin", "-loglevel", "error", "-protocol_whitelist", "file",
                 "-i", str(source), "-ar", "16000", "-ac", "1", str(wav)],
                check=True,
                capture_output=True,
                timeout=30,
            )
        except (subprocess.SubprocessError, OSError):
            return None
        return wav.read_bytes(), "audio/wav"


def gemini_transcribe(audio: bytes, mime: str, api_key: str) -> str:
    model = os.getenv("GEMINI_STT_MODEL", GEMINI_MODEL)
    mime = _normalize_mime(mime)
    if mime not in GEMINI_MIMES:
        converted = _transcode_wav(audio)
        if converted is not None:
            audio, mime = converted
    payload = {
        "contents": [
            {
                "parts": [
                    {"inline_data": {"mime_type": mime, "data": base64.b64encode(audio).decode()}},
                    {"text": PROMPT},
                ]
            }
        ]
    }
    req = urllib.request.Request(
        f"{GEMINI_URL}/{model}:generateContent",
        data=json.dumps(payload).encode(),
        headers={"x-goog-api-key": api_key, "Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=60) as res:
        body = json.loads(res.read())
    candidates = body.get("candidates") or []
    if not candidates:
        raise RuntimeError("Gemini transcription returned no candidates")
    parts = candidates[0].get("content", {}).get("parts", [])
    return _clean(" ".join(part.get("text", "") for part in parts))


def deepgram_transcribe(audio: bytes, mime: str, api_key: str) -> str:
    model = os.getenv("DEEPGRAM_STT_MODEL", DEEPGRAM_MODEL)
    query = urllib.parse.urlencode(
        {"model": model, "smart_format": "true", "punctuate": "true", "language": "en"}
    )
    req = urllib.request.Request(
        f"{DEEPGRAM_LISTEN_URL}?{query}",
        data=audio,
        headers={
            "Authorization": f"Token {api_key}",
            "Content-Type": _normalize_mime(mime),
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=60) as res:
        body = json.loads(res.read())
    try:
        transcript = body["results"]["channels"][0]["alternatives"][0]["transcript"]
    except (KeyError, IndexError, TypeError) as exc:
        raise RuntimeError("Deepgram transcription returned no transcript") from exc
    return _clean(transcript)


STT_CLOUD = {
    "deepgram": "DEEPGRAM_API_KEY",
    "gemini": "GEMINI_API_KEY",
}


def _stt_providers() -> list[str]:
    requested = os.getenv("STT_PROVIDER", "").strip().lower()
    if requested:
        if requested == "whisper":
            return []
        if requested not in STT_CLOUD:
            raise ValueError(f"Unknown STT_PROVIDER {requested!r}; expected 'deepgram', 'gemini', or 'whisper'")
        return [requested] + [name for name in STT_CLOUD if name != requested]
    return [name for name in STT_CLOUD if os.getenv(STT_CLOUD[name])]


def _cloud_transcribe(provider: str, audio: bytes, mime: str, api_key: str) -> str:
    if provider == "deepgram":
        return deepgram_transcribe(audio, mime, api_key)
    return gemini_transcribe(audio, mime, api_key)


def transcribe(audio: bytes, mime: str = "audio/webm") -> str:
    binary, model = _binary(), _model()
    last_error: Exception | None = None
    for provider in _stt_providers():
        api_key = os.getenv(STT_CLOUD[provider])
        if not api_key:
            continue
        try:
            return _cloud_transcribe(provider, audio, mime, api_key)
        except Exception as exc:
            last_error = exc
            logger.warning("%s transcription failed (%s); trying next", provider.capitalize(), type(exc).__name__)
    if binary is None or model is None:
        if last_error is not None:
            raise last_error
        raise RuntimeError(
            "whisper-cli or a ggml model is not installed, and neither DEEPGRAM_API_KEY nor GEMINI_API_KEY is set"
        )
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
    return _clean(proc.stdout)
