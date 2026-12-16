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


def check(index):
    return {
        "question": f"Question {index}?",
        "options": ["a", "b", "c", "d"],
        "explanation": "Because.",
        "answer": 0,
    }


def beat_part(says):
    return {
        "prose": "Prose.",
        "scene": {
            "title": "Board",
            "beats": [{"say": say, "write": [{"op": "clear"}]} for say in says],
        },
    }


def standard_lesson(says_per_part):
    return main.Lesson.model_validate(
        {
            "objective": "Objective.",
            "misconception": "Misconception.",
            "parts": [beat_part(says) for says in says_per_part],
            "check": [check(0), check(1)],
        }
    )


def deep_lesson(says_per_part):
    return main.Lesson.model_validate(
        {
            "objective": "Objective.",
            "misconception": "Misconception.",
            "sublessons": [
                {
                    "title": f"Section {index}",
                    "objective": "Objective.",
                    "misconception": "Misconception.",
                    "parts": [beat_part(says) for says in says_per_part],
                    "check": [check(0), check(1)],
                }
                for index in range(2)
            ],
        }
    )


def test_lesson_say_texts_collects_unique_beats():
    standard = standard_lesson([["One.", "Two."], ["Two.", "Three."], ["Four."], ["Five."]])
    assert main.lesson_say_texts(standard) == ["One.", "Two.", "Three.", "Four.", "Five."]
    deep = deep_lesson([["Alpha.", "Beta."], ["Beta."], ["Gamma."], ["Delta."]])
    assert main.lesson_say_texts(deep) == ["Alpha.", "Beta.", "Gamma.", "Delta."]
    assert main.lesson_say_texts(standard_lesson([["x"], ["y"], ["z"], ["w"]])) == [
        "x", "y", "z", "w",
    ]


def test_warm_lesson_audio_synthesizes_each_unique_say(monkeypatch):
    calls = []
    monkeypatch.setattr(main.tts, "synthesize", lambda text: calls.append(text) or b"")
    lesson = standard_lesson([["One.", "Two."], ["Two."], ["Three."], ["Four."]])
    asyncio.run(main.warm_lesson_audio(lesson))
    assert calls == ["One.", "Two.", "Three.", "Four."]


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
