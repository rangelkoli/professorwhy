import io
import json

import pytest

from app import stt


@pytest.mark.skipif(not stt.available(), reason="whisper-cli or a ggml model is not installed")
def test_transcribe_round_trips_a_spoken_line(monkeypatch):
    from app import tts

    monkeypatch.setenv("TTS_PROVIDER", "kokoro")
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    wav = tts.synthesize("The determinant is six.")
    text = stt.transcribe(wav).lower()
    assert "determinant" in text


def test_gemini_transcribe_parses_candidates(monkeypatch):
    seen = {}

    class Response(io.BytesIO):
        def __enter__(self):
            return self

        def __exit__(self, *args):
            return None

    def fake_urlopen(req, timeout):
        seen["url"] = req.full_url
        seen["headers"] = req.headers
        seen["body"] = json.loads(req.data)
        return Response(
            json.dumps({"candidates": [{"content": {"parts": [{"text": "The determinant is six."}]}}]}).encode()
        )

    monkeypatch.setattr(stt.urllib.request, "urlopen", fake_urlopen)
    text = stt.gemini_transcribe(b"audio", "audio/webm;codecs=opus", "test-key")
    assert text == "The determinant is six."
    assert seen["url"].endswith("/gemini-3.5-flash-lite:generateContent")
    assert seen["headers"]["X-goog-api-key"] == "test-key"
    inline = seen["body"]["contents"][0]["parts"][0]["inline_data"]
    assert inline["mime_type"] == "audio/webm"


def test_transcribe_uses_gemini_when_whisper_missing(monkeypatch):
    monkeypatch.setattr(stt, "_binary", lambda: None)
    monkeypatch.setattr(stt, "_model", lambda: None)
    monkeypatch.setenv("GEMINI_API_KEY", "test-key")
    monkeypatch.setattr(stt, "gemini_transcribe", lambda _audio, _mime, _key: "hello")
    assert stt.transcribe(b"audio", "audio/wav") == "hello"


def test_transcribe_prefers_gemini_over_local_whisper(monkeypatch):
    monkeypatch.setattr(stt, "_binary", lambda: "whisper-cli")
    monkeypatch.setattr(stt, "_model", lambda: "model.bin")
    monkeypatch.setenv("GEMINI_API_KEY", "test-key")
    monkeypatch.setattr(stt, "gemini_transcribe", lambda _audio, _mime, _key: "from gemini")
    assert stt.transcribe(b"audio", "audio/webm") == "from gemini"


def test_transcribe_falls_back_to_whisper_when_gemini_fails(monkeypatch):
    monkeypatch.setattr(stt, "_binary", lambda: "whisper-cli")
    monkeypatch.setattr(stt, "_model", lambda: "model.bin")
    monkeypatch.setenv("GEMINI_API_KEY", "test-key")

    def fail(_audio, _mime, _key):
        raise RuntimeError("gemini down")

    monkeypatch.setattr(stt, "gemini_transcribe", fail)
    monkeypatch.setattr(stt, "tempfile", stt.tempfile)
    monkeypatch.setattr(stt.subprocess, "run", lambda *args, **kwargs: type("P", (), {"stdout": "local whisper"})())
    monkeypatch.setattr(stt.shutil, "which", lambda _name: None)
    assert stt.transcribe(b"audio", "audio/wav") == "local whisper"
