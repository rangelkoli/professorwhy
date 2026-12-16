import threading
import time

import numpy as np

from app import tts


def run_all(targets):
    errors = []

    def guarded(target):
        try:
            target()
        except BaseException as exc:
            errors.append(exc)

    threads = [threading.Thread(target=guarded, args=(target,), daemon=True) for target in targets]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join(timeout=5)
        assert not thread.is_alive(), "synthesis deadlocked"
    return errors


def kokoro_only(monkeypatch, tmp_path, model):
    monkeypatch.setenv("TTS_PROVIDER", "kokoro")
    monkeypatch.setenv("CARTESIA_API_KEY", "test-key")
    monkeypatch.setenv("TTS_CACHE_DIR", str(tmp_path))
    monkeypatch.setattr(tts, "get_kokoro", lambda: model)


def test_different_texts_render_concurrently_and_same_text_once(monkeypatch, tmp_path):
    calls = []
    both_rendering = threading.Barrier(2, timeout=3)

    class OverlappingKokoro:
        def create(self, text, **_options):
            calls.append(text)
            both_rendering.wait()
            time.sleep(0.05)
            return np.array([0.1, -0.1], dtype=np.float32), 24000

    kokoro_only(monkeypatch, tmp_path, OverlappingKokoro())
    texts = ["a", "b", "a", "a"]
    results = {}
    targets = [lambda i=i, t=t: results.__setitem__(i, tts.synthesize(t)) for i, t in enumerate(texts)]

    assert run_all(targets) == []
    assert sorted(calls) == ["a", "b"]
    assert results[0] == results[2] == results[3]
    assert tts._inflight == {}


def test_failed_render_releases_waiters(monkeypatch, tmp_path):
    attempts = []

    class FlakyKokoro:
        def create(self, text, **_options):
            attempts.append(text)
            time.sleep(0.1)
            if len(attempts) == 1:
                raise RuntimeError("boom")
            return np.array([0.1], dtype=np.float32), 24000

    kokoro_only(monkeypatch, tmp_path, FlakyKokoro())
    outcomes = []
    errors = run_all([lambda: outcomes.append(tts.synthesize("x")) for _ in range(2)])

    assert [str(error) for error in errors] == ["boom"]
    assert len(outcomes) == 1
    assert len(attempts) == 2
    assert tts._inflight == {}


def test_kokoro_renders_at_most_three_at_once(monkeypatch, tmp_path):
    live, peak = [0], [0]
    lock = threading.Lock()

    class CountingKokoro:
        def create(self, text, **_options):
            with lock:
                live[0] += 1
                peak[0] = max(peak[0], live[0])
            time.sleep(0.1)
            with lock:
                live[0] -= 1
            return np.array([0.1], dtype=np.float32), 24000

    kokoro_only(monkeypatch, tmp_path, CountingKokoro())

    assert run_all([lambda t=t: tts.synthesize(t) for t in "abcdefgh"]) == []
    assert peak[0] == 3
