import pytest

from app import stt


@pytest.mark.skipif(not stt.available(), reason="whisper-cli or a ggml model is not installed")
def test_transcribe_round_trips_a_spoken_line(monkeypatch):
    from app import tts

    monkeypatch.setenv("TTS_PROVIDER", "kokoro")
    wav = tts.synthesize("The determinant is six.")
    text = stt.transcribe(wav).lower()
    assert "determinant" in text
