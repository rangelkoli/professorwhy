import asyncio
import hashlib
import io
import threading
import time
import wave

import numpy as np
import pytest
from fastapi.testclient import TestClient

from app import main, tts
from app.auth import require_auth

app = main.app
client = TestClient(app)


@pytest.fixture
def signed_in(monkeypatch):
    monkeypatch.setitem(app.dependency_overrides, require_auth, lambda: {"sub": "user"})


def test_wav_bytes_writes_valid_header():
    data = tts.wav_bytes(np.array([0.0, 0.5, -0.5]), 24000)
    with wave.open(io.BytesIO(data), "rb") as wav:
        assert wav.getnchannels() == 1
        assert wav.getsampwidth() == 2
        assert wav.getframerate() == 24000
        assert wav.getnframes() == 3


def test_synthesize_caches_by_text(monkeypatch, tmp_path):
    calls = []

    class FakeKokoro:
        def create(self, text, voice, speed, lang):
            calls.append((text, voice, speed, lang))
            return np.array([0.1, -0.1], dtype=np.float32), 24000

    monkeypatch.delenv("CARTESIA_API_KEY", raising=False)
    monkeypatch.setenv("TTS_PROVIDER", "kokoro")
    monkeypatch.setenv("TTS_CACHE_DIR", str(tmp_path))
    monkeypatch.setattr(tts, "get_kokoro", lambda: FakeKokoro())
    first = tts.synthesize("hello")
    second = tts.synthesize("hello")
    assert first == second
    assert len(calls) == 1
    assert list(tmp_path.glob("*.wav")) == [
        tmp_path / f"{hashlib.sha256(b'af_heart|1.0|hello').hexdigest()}.wav"
    ]
    tts.synthesize("other")
    assert len(calls) == 2


def test_tts_requires_auth():
    assert client.post("/api/tts", json={"text": "hello"}).status_code == 401


def test_tts_validates_text(signed_in):
    assert client.post("/api/tts", json={"text": "   "}).status_code == 422
    assert client.post("/api/tts", json={"text": "x" * 501}).status_code == 422


def test_tts_returns_wav(signed_in, monkeypatch):
    wav = tts.wav_bytes(np.zeros(10), 24000)
    monkeypatch.setattr(main.tts, "synthesize", lambda text: wav)
    res = client.post("/api/tts", json={"text": " hello "})
    assert res.status_code == 200
    assert res.content == wav
    assert res.headers["content-type"] == "audio/wav"
    assert res.headers["cache-control"] == "private, max-age=31536000, immutable"


def test_tts_failure_returns_503(signed_in, monkeypatch):
    def boom(text):
        raise RuntimeError("no model")

    monkeypatch.setattr(main.tts, "synthesize", boom)
    res = client.post("/api/tts", json={"text": "hello"})
    assert res.status_code == 503
    assert res.json() == {"detail": "Voice is not available"}


def test_synthesize_double_checks_cache_under_lock(monkeypatch, tmp_path):
    calls = []
    started = threading.Event()
    release = threading.Event()

    class SlowKokoro:
        def create(self, text, voice, speed, lang):
            calls.append(text)
            started.set()
            release.wait(timeout=5)
            return np.array([0.1, -0.1], dtype=np.float32), 24000

    monkeypatch.delenv("CARTESIA_API_KEY", raising=False)
    monkeypatch.setenv("TTS_PROVIDER", "kokoro")
    monkeypatch.setenv("TTS_CACHE_DIR", str(tmp_path))
    monkeypatch.setattr(tts, "get_kokoro", lambda: SlowKokoro())
    results = []
    threads = [threading.Thread(target=lambda: results.append(tts.synthesize("hello")))]
    threads[0].start()
    assert started.wait(timeout=5)
    threads.append(threading.Thread(target=lambda: results.append(tts.synthesize("hello"))))
    threads[1].start()
    time.sleep(0.1)
    release.set()
    for thread in threads:
        thread.join(timeout=5)
    assert len(calls) == 1
    assert len(results) == 2
    assert results[0] == results[1]


def test_cartesia_synthesize_uses_skylar_and_caches(monkeypatch, tmp_path):
    import json
    from urllib.request import Request

    calls = []
    wav = tts.wav_bytes(np.zeros(10), 24000)

    class FakeResponse:
        def __enter__(self):
            return self

        def __exit__(self, *args):
            pass

        def read(self):
            return wav

    def fake_urlopen(req, timeout):
        calls.append(req)
        return FakeResponse()

    monkeypatch.setenv("TTS_CACHE_DIR", str(tmp_path))
    monkeypatch.delenv("TTS_PROVIDER", raising=False)
    monkeypatch.setenv("CARTESIA_API_KEY", "test-key")
    monkeypatch.delenv("CARTESIA_MODEL_ID", raising=False)
    monkeypatch.delenv("CARTESIA_VOICE_ID", raising=False)
    monkeypatch.delenv("CARTESIA_SPEED", raising=False)
    monkeypatch.setattr(tts.urllib.request, "urlopen", fake_urlopen)

    first = tts.synthesize("hello")
    second = tts.synthesize("hello")
    assert first == second == wav
    assert len(calls) == 1
    req = calls[0]
    assert isinstance(req, Request)
    assert req.full_url == tts.CARTESIA_URL
    assert req.get_header("X-api-key") == "test-key"
    assert req.get_header("Cartesia-version") == tts.CARTESIA_VERSION
    body = json.loads(req.data)
    assert body["model_id"] == "sonic-3.6"
    assert body["transcript"] == "hello"
    assert body["voice"] == {"mode": "id", "id": "db6b0ed5-d5d3-463d-ae85-518a07d3c2b4"}
    assert body["output_format"] == {"container": "wav", "encoding": "pcm_s16le", "sample_rate": 24000}
    assert len(list(tmp_path.glob("*.wav"))) == 1


def test_cartesia_default_without_key_raises_and_never_uses_kokoro(monkeypatch):
    kokoro_calls = []
    monkeypatch.delenv("TTS_PROVIDER", raising=False)
    monkeypatch.delenv("CARTESIA_API_KEY", raising=False)
    monkeypatch.setattr(tts, "get_kokoro", lambda: kokoro_calls.append(1))

    with pytest.raises(RuntimeError) as exc:
        tts.synthesize("hello")
    assert "CARTESIA_API_KEY" in str(exc.value)
    assert "TTS_PROVIDER=kokoro" in str(exc.value)
    assert kokoro_calls == []


def test_kokoro_wins_over_cartesia_key(monkeypatch, tmp_path):
    calls = []
    urlopen_calls = []

    class FakeKokoro:
        def create(self, text, voice, speed, lang):
            calls.append(text)
            return np.array([0.1, -0.1], dtype=np.float32), 24000

    def fake_urlopen(*args, **kwargs):
        urlopen_calls.append(args)
        raise AssertionError("urlopen should not be called when TTS_PROVIDER=kokoro")

    monkeypatch.setenv("TTS_PROVIDER", "kokoro")
    monkeypatch.setenv("CARTESIA_API_KEY", "test-key")
    monkeypatch.setenv("TTS_CACHE_DIR", str(tmp_path))
    monkeypatch.setattr(tts, "get_kokoro", lambda: FakeKokoro())
    monkeypatch.setattr(tts.urllib.request, "urlopen", fake_urlopen)

    tts.synthesize("hello")
    assert calls == ["hello"]
    assert urlopen_calls == []


def test_unknown_tts_provider_raises_value_error(monkeypatch):
    monkeypatch.setenv("TTS_PROVIDER", "bogus")

    with pytest.raises(ValueError) as exc:
        tts.synthesize("hello")
    assert "TTS_PROVIDER" in str(exc.value)


def test_fix_wav_sizes_repairs_streaming_header():
    import struct

    raw = bytearray(b"RIFF\xff\xff\xff\xffWAVEfmt " + b"\x10\x00\x00\x00" + b"\x00" * 16)
    raw += b"data" + struct.pack("<I", 0xFFFFFFFF) + b"\x00" * 20
    fixed = tts._fix_wav_sizes(bytes(raw))
    assert struct.unpack("<I", fixed[4:8])[0] == len(fixed) - 8
    data_idx = fixed.find(b"data")
    assert struct.unpack("<I", fixed[data_idx + 4 : data_idx + 8])[0] == len(fixed) - data_idx - 8


def test_cartesia_failure_falls_back_to_kokoro(monkeypatch, tmp_path):
    calls = []

    class FakeKokoro:
        def create(self, text, voice, speed, lang):
            calls.append(text)
            return np.array([0.1, -0.1], dtype=np.float32), 24000

    def quota_exceeded(text, api_key):
        raise RuntimeError("HTTP Error 402: Payment Required")

    monkeypatch.setenv("TTS_CACHE_DIR", str(tmp_path))
    monkeypatch.delenv("TTS_PROVIDER", raising=False)
    monkeypatch.setenv("CARTESIA_API_KEY", "test-key")
    monkeypatch.setattr(tts, "cartesia_synthesize", quota_exceeded)
    monkeypatch.setattr(tts, "get_kokoro", lambda: FakeKokoro())
    monkeypatch.setattr(tts, "_cooldown_until", {})

    first = tts.synthesize("hello")
    second = tts.synthesize("world")
    assert first[:4] == b"RIFF"
    assert second[:4] == b"RIFF"
    assert calls == ["hello", "world"]
    assert "cartesia" in tts._cooldown_until


def test_gemini_synthesize_posts_request_and_caches(monkeypatch, tmp_path):
    import base64
    import json
    from urllib.request import Request

    calls = []
    wav = tts.wav_bytes(np.zeros(10), 24000)
    response = {
        "steps": [
            {"type": "thought", "content": [{"type": "text", "text": "thinking"}]},
            {"type": "model_output", "content": [{"type": "audio", "mime_type": "audio/wav", "data": base64.b64encode(wav).decode()}]},
        ]
    }

    class FakeResponse:
        def __enter__(self):
            return self

        def __exit__(self, *args):
            pass

        def read(self):
            return json.dumps(response).encode()

    def fake_urlopen(req, timeout):
        calls.append(req)
        return FakeResponse()

    monkeypatch.setenv("TTS_CACHE_DIR", str(tmp_path))
    monkeypatch.setenv("TTS_PROVIDER", "gemini")
    monkeypatch.setenv("GEMINI_API_KEY", "gemini-key")
    monkeypatch.delenv("GEMINI_TTS_MODEL", raising=False)
    monkeypatch.delenv("GEMINI_TTS_VOICE", raising=False)
    monkeypatch.setattr(tts, "_cooldown_until", {})
    monkeypatch.setattr(tts.urllib.request, "urlopen", fake_urlopen)

    first = tts.synthesize("hello")
    second = tts.synthesize("hello")
    assert first == second == wav
    assert len(calls) == 1
    req = calls[0]
    assert isinstance(req, Request)
    assert req.full_url == tts.GEMINI_TTS_URL
    assert req.get_header("X-goog-api-key") == "gemini-key"
    body = json.loads(req.data)
    assert body["model"] == "gemini-3.8-flash-lite-tts"
    assert body["input"] == [{"type": "user_input", "content": [{"type": "text", "text": "hello"}]}]
    assert body["response_format"] == {"type": "audio", "mime_type": "audio/wav", "sample_rate": 24000}
    assert body["generation_config"] == {"speech_config": [{"voice": "Kore"}]}
    expected = f"{hashlib.sha256(b'gemini|gemini-3.8-flash-lite-tts|Kore|hello').hexdigest()}.wav"
    assert [p.name for p in tmp_path.glob("*.wav")] == [expected]


def test_gemini_synthesize_raises_without_audio(monkeypatch):
    class FakeResponse:
        def __enter__(self):
            return self

        def __exit__(self, *args):
            pass

        def read(self):
            return b'{"steps": [{"type": "model_output", "content": []}]}'

    monkeypatch.setattr(tts.urllib.request, "urlopen", lambda req, timeout: FakeResponse())
    with pytest.raises(RuntimeError, match="Gemini TTS returned no audio"):
        tts.gemini_synthesize("hello", "key")


def test_gemini_without_key_raises_and_never_uses_kokoro(monkeypatch):
    kokoro_calls = []
    monkeypatch.setenv("TTS_PROVIDER", "gemini")
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    monkeypatch.setattr(tts, "get_kokoro", lambda: kokoro_calls.append(1))

    with pytest.raises(RuntimeError) as exc:
        tts.synthesize("hello")
    assert str(exc.value) == (
        "GEMINI_API_KEY is required when TTS_PROVIDER=gemini. "
        "Set GEMINI_API_KEY, or set TTS_PROVIDER=kokoro for local development."
    )
    assert kokoro_calls == []


def test_gemini_failure_falls_back_to_kokoro(monkeypatch, tmp_path):
    calls = []

    class FakeKokoro:
        def create(self, text, voice, speed, lang):
            calls.append(text)
            return np.array([0.1, -0.1], dtype=np.float32), 24000

    def boom(text, api_key):
        raise RuntimeError("Gemini TTS returned no audio")

    monkeypatch.setenv("TTS_CACHE_DIR", str(tmp_path))
    monkeypatch.setenv("TTS_PROVIDER", "gemini")
    monkeypatch.setenv("GEMINI_API_KEY", "gemini-key")
    monkeypatch.setattr(tts, "gemini_synthesize", boom)
    monkeypatch.setattr(tts, "get_kokoro", lambda: FakeKokoro())
    monkeypatch.setattr(tts, "_cooldown_until", {})

    first = tts.synthesize("hello")
    second = tts.synthesize("world")
    assert first[:4] == b"RIFF"
    assert second[:4] == b"RIFF"
    assert calls == ["hello", "world"]
    assert "gemini" in tts._cooldown_until


def test_gemini_rate_limit_retries_after_short_wait(monkeypatch, tmp_path):
    import base64
    import io
    import json
    import urllib.error

    wav = tts.wav_bytes(np.zeros(10), 24000)
    body = {
        "steps": [
            {
                "type": "model_output",
                "content": [{"type": "audio", "mime_type": "audio/wav", "data": base64.b64encode(wav).decode()}],
            }
        ]
    }
    calls = []
    sleeps = []

    class FakeResponse:
        def __enter__(self):
            return self

        def __exit__(self, *args):
            pass

        def read(self):
            return json.dumps(body).encode()

    def fake_urlopen(req, timeout):
        calls.append(req)
        if len(calls) == 1:
            raise urllib.error.HTTPError(req.full_url, 429, "Too Many Requests", {"Retry-After": "3"}, io.BytesIO(b""))
        return FakeResponse()

    monkeypatch.setenv("TTS_CACHE_DIR", str(tmp_path))
    monkeypatch.setenv("TTS_PROVIDER", "gemini")
    monkeypatch.setenv("GEMINI_API_KEY", "gemini-key")
    monkeypatch.setattr(tts, "_cooldown_until", {})
    monkeypatch.setattr(tts.urllib.request, "urlopen", fake_urlopen)
    monkeypatch.setattr(tts.time, "sleep", lambda seconds: sleeps.append(seconds))

    assert tts.synthesize("hello") == wav
    assert len(calls) == 2
    assert sleeps == [3.0]
    assert tts._cooldown_until == {}


def test_gemini_rate_limit_long_wait_falls_back_and_cools_down(monkeypatch, tmp_path):
    import io
    import urllib.error

    calls = []

    class FakeKokoro:
        def create(self, text, voice, speed, lang):
            calls.append(text)
            return np.array([0.1, -0.1], dtype=np.float32), 24000

    def fake_urlopen(req, timeout):
        raise urllib.error.HTTPError(req.full_url, 429, "Too Many Requests", {"Retry-After": "3600"}, io.BytesIO(b""))

    monkeypatch.setenv("TTS_CACHE_DIR", str(tmp_path))
    monkeypatch.setenv("TTS_PROVIDER", "gemini")
    monkeypatch.setenv("GEMINI_API_KEY", "gemini-key")
    monkeypatch.setattr(tts, "_cooldown_until", {})
    monkeypatch.setattr(tts.urllib.request, "urlopen", fake_urlopen)
    monkeypatch.setattr(tts, "get_kokoro", lambda: FakeKokoro())
    monkeypatch.setattr(tts.time, "sleep", lambda seconds: (_ for _ in ()).throw(AssertionError("slept")))

    assert tts.synthesize("hello")[:4] == b"RIFF"
    assert calls == ["hello"]
    assert tts._cooldown_until["gemini"] - time.monotonic() > 3500


def test_wav_to_pcm_strips_header_and_passes_pcm_through():
    wav = tts.wav_bytes(np.array([0.5, -0.5]), 24000)
    pcm = tts.wav_to_pcm(wav)
    assert pcm[:4] != b"RIFF"
    assert len(pcm) == 4
    assert tts.wav_to_pcm(b"\x00\x01\x02") == b"\x00\x01\x02"


def test_gemini_synthesize_stream_parses_audio_deltas(monkeypatch):
    import base64
    import json
    from urllib.request import Request

    calls = []
    first = b"\x01\x02\x03"
    second = b"\x04\x05"
    third = b"\x06"
    lines = [
        b"event: ping\n",
        b'data: {"event_type":"step.start","delta":{"type":"text","text":"hi"}}\n',
        b"data: not-json\n",
        b'data: {"event_type":"step.delta","delta":{"type":"audio","data":"'
        + base64.b64encode(first)
        + b'"}}\n',
        b"\n",
        b'data: {"event_type":"step.delta","delta":{"content":[{"type":"audio","mime_type":"audio/l16","data":"'
        + base64.b64encode(second)
        + b'"}]}}\n',
        b'data: {"event_type":"step.delta","delta":{"mime_type":"audio/pcm","data":"'
        + base64.b64encode(third)
        + b'"}}\n',
        b"data: [DONE]\n",
    ]

    class FakeResponse:
        def __enter__(self):
            return self

        def __exit__(self, *args):
            pass

        def __iter__(self):
            return iter(lines)

    def fake_urlopen(req, timeout):
        calls.append(req)
        return FakeResponse()

    monkeypatch.setattr(tts.urllib.request, "urlopen", fake_urlopen)
    chunks = list(tts.gemini_synthesize_stream("hello", "key"))
    assert chunks == [first, second, third]
    req = calls[0]
    assert isinstance(req, Request)
    assert req.full_url == tts.GEMINI_TTS_URL
    assert req.get_header("X-goog-api-key") == "key"
    body = json.loads(req.data)
    assert body["stream"] is True
    assert body["response_format"]["mime_type"] == "audio/l16;codec=pcm;rate=24000"
    assert body["input"] == [{"type": "user_input", "content": [{"type": "text", "text": "hello"}]}]


def test_stream_synthesize_falls_back_to_kokoro_on_gemini_failure(monkeypatch, tmp_path):
    class FakeKokoro:
        def create(self, text, voice, speed, lang):
            return np.array([0.1, -0.1], dtype=np.float32), 24000

    def boom(text, api_key):
        raise RuntimeError("Gemini down")

    monkeypatch.setenv("TTS_CACHE_DIR", str(tmp_path))
    monkeypatch.setenv("TTS_PROVIDER", "gemini")
    monkeypatch.setenv("GEMINI_API_KEY", "gemini-key")
    monkeypatch.setattr(tts, "gemini_synthesize_stream", boom)
    monkeypatch.setattr(tts, "get_kokoro", lambda: FakeKokoro())
    monkeypatch.setattr(tts, "_cooldown_until", {})
    chunks = list(tts.stream_synthesize("hello"))
    assert chunks and chunks[0][:4] != b"RIFF"
    assert len(b"".join(chunks)) == 4
    assert "gemini" in tts._cooldown_until


def test_stream_synthesize_kokoro_yields_pcm_without_wav_header(monkeypatch, tmp_path):
    class FakeKokoro:
        def create(self, text, voice, speed, lang):
            return np.array([0.25, -0.25], dtype=np.float32), 24000

    monkeypatch.setenv("TTS_CACHE_DIR", str(tmp_path))
    monkeypatch.setenv("TTS_PROVIDER", "kokoro")
    monkeypatch.setattr(tts, "get_kokoro", lambda: FakeKokoro())
    chunks = list(tts.stream_synthesize("hello"))
    assert len(chunks) == 1
    assert chunks[0][:4] != b"RIFF"
    assert len(chunks[0]) == 4


def test_tts_stream_requires_auth():
    assert client.post("/api/tts/stream", json={"text": "hello"}).status_code == 401


def test_tts_stream_validates_text(signed_in):
    assert client.post("/api/tts/stream", json={"text": "   "}).status_code == 422
    assert client.post("/api/tts/stream", json={"text": "x" * 501}).status_code == 422


def test_tts_stream_returns_pcm(signed_in, monkeypatch):
    def fake_stream(text):
        yield b"\x01\x00"
        yield b"\x02\x00"

    monkeypatch.setattr(main.tts, "stream_synthesize", fake_stream)
    res = client.post("/api/tts/stream", json={"text": " hello "})
    assert res.status_code == 200
    assert res.content == b"\x01\x00\x02\x00"
    assert res.headers["content-type"] == "audio/pcm"
    assert res.headers["x-sample-rate"] == "24000"
    assert res.headers["cache-control"] == "no-store"
    assert res.headers["x-accel-buffering"] == "no"


def test_tts_stream_failure_returns_503(signed_in, monkeypatch):
    def boom(text):
        raise RuntimeError("no model")
        yield b""

    monkeypatch.setattr(main.tts, "stream_synthesize", boom)
    res = client.post("/api/tts/stream", json={"text": "hello"})
    assert res.status_code == 503
    assert res.json() == {"detail": "Voice is not available"}


def test_tts_stream_empty_returns_503(signed_in, monkeypatch):
    def empty(text):
        if False:
            yield b""

    monkeypatch.setattr(main.tts, "stream_synthesize", empty)
    res = client.post("/api/tts/stream", json={"text": "hello"})
    assert res.status_code == 503
    assert res.json() == {"detail": "Voice is not available"}


def test_deepgram_synthesize_posts_request_and_caches(monkeypatch, tmp_path):
    import json
    from urllib.request import Request

    calls = []
    wav = tts.wav_bytes(np.zeros(10), 24000)

    class FakeResponse:
        def __enter__(self):
            return self

        def __exit__(self, *args):
            pass

        def read(self):
            return wav

    def fake_urlopen(req, timeout):
        calls.append(req)
        return FakeResponse()

    monkeypatch.setenv("TTS_CACHE_DIR", str(tmp_path))
    monkeypatch.setenv("TTS_PROVIDER", "deepgram")
    monkeypatch.setenv("DEEPGRAM_API_KEY", "dg-key")
    monkeypatch.delenv("DEEPGRAM_TTS_MODEL", raising=False)
    monkeypatch.setattr(tts, "_cooldown_until", {})
    monkeypatch.setattr(tts.urllib.request, "urlopen", fake_urlopen)

    first = tts.synthesize("hello")
    second = tts.synthesize("hello")
    assert first == second == wav
    assert len(calls) == 1
    req = calls[0]
    assert isinstance(req, Request)
    assert req.full_url.startswith(f"{tts.DEEPGRAM_SPEAK_URL}?")
    assert "model=aura-2-thalia-en" in req.full_url
    assert "encoding=linear16" in req.full_url
    assert "sample_rate=24000" in req.full_url
    assert "container=wav" in req.full_url
    assert req.get_header("Authorization") == "Token dg-key"
    assert json.loads(req.data) == {"text": "hello"}
    expected = f"{hashlib.sha256(b'deepgram|aura-2-thalia-en|hello').hexdigest()}.wav"
    assert [p.name for p in tmp_path.glob("*.wav")] == [expected]


def test_deepgram_synthesize_stream_yields_pcm_chunks(monkeypatch):
    calls = []
    chunks = [b"\x01\x02", b"\x03\x04", b""]

    class FakeResponse:
        def __enter__(self):
            return self

        def __exit__(self, *args):
            pass

        def read(self, size):
            calls.append(size)
            return chunks.pop(0)

    seen = []

    def fake_urlopen(req, timeout):
        seen.append(req)
        return FakeResponse()

    monkeypatch.setenv("TTS_PROVIDER", "deepgram")
    monkeypatch.setenv("DEEPGRAM_API_KEY", "dg-key")
    monkeypatch.delenv("DEEPGRAM_TTS_MODEL", raising=False)
    monkeypatch.setattr(tts, "_cooldown_until", {})
    monkeypatch.setattr(tts.urllib.request, "urlopen", fake_urlopen)

    out = list(tts.stream_synthesize("hello"))
    assert out == [b"\x01\x02", b"\x03\x04"]
    req = seen[0]
    assert "container=none" in req.full_url
    assert "encoding=linear16" in req.full_url
    assert req.get_header("Authorization") == "Token dg-key"


def test_deepgram_failure_falls_back_to_kokoro(monkeypatch, tmp_path):
    calls = []

    class FakeKokoro:
        def create(self, text, voice, speed, lang):
            calls.append(text)
            return np.array([0.1, -0.1], dtype=np.float32), 24000

    def boom(text, api_key):
        raise RuntimeError("Deepgram TTS returned non-WAV audio")

    monkeypatch.setenv("TTS_CACHE_DIR", str(tmp_path))
    monkeypatch.setenv("TTS_PROVIDER", "deepgram")
    monkeypatch.setenv("DEEPGRAM_API_KEY", "dg-key")
    monkeypatch.setattr(tts, "deepgram_synthesize", boom)
    monkeypatch.setattr(tts, "get_kokoro", lambda: FakeKokoro())
    monkeypatch.setattr(tts, "_cooldown_until", {})

    first = tts.synthesize("hello")
    second = tts.synthesize("world")
    assert first[:4] == b"RIFF"
    assert second[:4] == b"RIFF"
    assert calls == ["hello", "world"]
    assert "deepgram" in tts._cooldown_until


def test_lesson_narration_is_cached_for_playback(monkeypatch, tmp_path, signed_in):
    calls = []

    class Voice:
        def create(self, text, **kwargs):
            calls.append(text)
            if text == "Bad line":
                raise RuntimeError("unavailable")
            return np.zeros(240), 24000

    monkeypatch.setenv("TTS_PROVIDER", "kokoro")
    monkeypatch.setenv("TTS_CACHE_DIR", str(tmp_path))
    monkeypatch.setattr(tts, "get_kokoro", lambda: Voice())
    beats = [{"say": line} for line in ("Bad line", " Follow the arrow. ", "Follow the arrow.")]
    asyncio.run(tts.warm_narration([{"kind": "segment", "scene": {"beats": beats}}, {"kind": "check"}]))
    response = client.post("/api/tts", json={"text": "Follow the arrow."})
    assert response.status_code == 200
    assert response.content.startswith(b"RIFF")
    assert calls == ["Bad line", "Follow the arrow."]
