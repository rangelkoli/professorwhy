import asyncio
import os

import pytest
from fastapi import HTTPException

from app import db, main, reel_video
from app.auth import require_auth
from test_reel import reel

app = main.app

CODE = """import React from "react";
import { AbsoluteFill, useCurrentFrame } from "remotion";

export const Reel: React.FC = () => {
  const frame = useCurrentFrame();
  return <AbsoluteFill>Frame {frame}</AbsoluteFill>;
};
"""


def reply(**overrides):
    data = {
        "code": CODE,
        "fps": 24,
        "durationInFrames": 1000,
        "beats": [
            {"say": "You look up a website and expect an answer.", "from": 0},
            {"say": "A cached answer is trusted only until its TTL runs out.", "from": 600},
        ],
    }
    return {**data, **overrides}


def test_valid_remotion_reply_passes():
    video = reel_video.validate_remotion_reply(reply())
    assert video["fps"] == 24 and video["durationInFrames"] == 1000
    assert video["beats"][0]["from"] == 0


def test_remotion_reply_rejects_extra_import():
    bad = CODE.replace('from "react"', 'from "react";\nimport fs from "node:fs"')
    with pytest.raises(ValueError, match="imports"):
        reel_video.validate_remotion_reply(reply(code=bad))


def test_remotion_reply_rejects_forbidden_tokens():
    bad = CODE.replace("Frame {frame}", "{fetch('/x').toString()}{frame}")
    with pytest.raises(ValueError, match="forbidden"):
        reel_video.validate_remotion_reply(reply(code=bad))


def test_remotion_reply_rejects_bad_code_and_duration():
    with pytest.raises(ValueError, match="export const Reel"):
        reel_video.validate_remotion_reply(reply(code="const x = 1;"))
    with pytest.raises(ValueError, match="durationInFrames"):
        reel_video.validate_remotion_reply(reply(durationInFrames=100))
    with pytest.raises(ValueError, match="fps"):
        reel_video.validate_remotion_reply(reply(fps=60))


def test_remotion_reply_rejects_bad_beats():
    with pytest.raises(ValueError, match="first beat"):
        reel_video.validate_remotion_reply(
            reply(beats=[{"say": "Hi", "from": 30}, {"say": "Bye", "from": 90}])
        )
    with pytest.raises(ValueError, match="increase"):
        reel_video.validate_remotion_reply(
            reply(beats=[{"say": "One", "from": 0}, {"say": "Two", "from": 0}])
        )
    with pytest.raises(ValueError, match="inside the video"):
        reel_video.validate_remotion_reply(
            reply(beats=[{"say": "One", "from": 0}, {"say": "Two", "from": 1000}])
        )


@pytest.fixture
def stored_reel(tmp_path, monkeypatch):
    monkeypatch.setenv("REEL_GENERATOR", "legacy")
    monkeypatch.setenv("REEL_CACHE_DIR", str(tmp_path))
    monkeypatch.setitem(app.dependency_overrides, require_auth, lambda: {"sub": "user"})
    state = {"lesson": main.usable_reel(reel()).new_draft()}

    async def read_lesson(user_id, project_id, topic_id):
        return state["lesson"]

    async def project(user_id, project_id):
        return {
            "id": project_id,
            "title": "DNS",
            "goal": "Learn DNS",
            "topics": [{"id": "step-1", "title": "Caching and TTLs", "body": "Explain TTL."}],
        }

    monkeypatch.setattr(db, "read_lesson", read_lesson)
    monkeypatch.setattr(db, "project", project)
    return state


def test_ensure_reel_video_generates_once_and_caches(stored_reel, monkeypatch):
    calls = []

    async def remotion_turn(goal, topic, lesson, feedback=""):
        calls.append((goal, topic["title"]))
        return reply()

    async def fake_render(user_id, project_id, topic_id, video, lesson_rev="", **kwargs):
        path = reel_video.video_path(user_id, project_id, topic_id)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(b"fake-mp4")
        reel_video.meta_path(user_id, project_id, topic_id).write_text(
            __import__("json").dumps(
                {**video, "lesson_rev": lesson_rev, "renderer_rev": reel_video.renderer_revision()}
            ),
            encoding="utf-8",
        )
        return path

    monkeypatch.setattr(main.agent, "remotion_turn", remotion_turn)
    monkeypatch.setattr(reel_video, "render_reel_video", fake_render)
    assert asyncio.run(main.ensure_reel_video("user", 1, "step-1")) is False
    assert calls == [("Learn DNS", "Caching and TTLs")]
    assert asyncio.run(main.ensure_reel_video("user", 1, "step-1")) is True
    assert len(calls) == 1
    assert reel_video.video_path("user", 1, "step-1").read_bytes() == b"fake-mp4"


def test_ensure_reel_video_rejects_non_reel_and_missing(stored_reel, monkeypatch):
    stored_reel["lesson"] = {**stored_reel["lesson"], "reel": None}
    with pytest.raises(HTTPException) as exc:
        asyncio.run(main.ensure_reel_video("user", 1, "step-1"))
    assert exc.value.status_code == 422

    async def none(user_id, project_id, topic_id):
        return None

    monkeypatch.setattr(db, "read_lesson", none)
    with pytest.raises(HTTPException) as exc:
        asyncio.run(main.ensure_reel_video("user", 1, "step-1"))
    assert exc.value.status_code == 404


def test_ensure_reel_video_returns_502_when_model_reply_is_unusable(stored_reel, monkeypatch):
    async def remotion_turn(goal, topic, lesson, feedback=""):
        return {"code": "bad"}

    monkeypatch.setattr(main.agent, "remotion_turn", remotion_turn)
    with pytest.raises(HTTPException) as exc:
        asyncio.run(main.ensure_reel_video("user", 1, "step-1"))
    assert (exc.value.status_code, exc.value.detail) == (502, "Could not render this reel video")


def test_reel_video_retries_with_feedback_after_a_render_failure(stored_reel, monkeypatch):
    seen = []
    attempts = {"n": 0}

    async def remotion_turn(goal, topic, lesson, feedback=""):
        seen.append(feedback)
        return reply()

    async def flaky_render(user_id, project_id, topic_id, video, lesson_rev="", **kwargs):
        attempts["n"] += 1
        if attempts["n"] == 1:
            raise RuntimeError("inputRange must be strictly monotonically increasing")
        path = reel_video.video_path(user_id, project_id, topic_id)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(b"ok-mp4")
        reel_video.meta_path(user_id, project_id, topic_id).write_text(
            __import__("json").dumps(
                {**video, "lesson_rev": lesson_rev, "renderer_rev": reel_video.renderer_revision()}
            ),
            encoding="utf-8",
        )
        return path

    monkeypatch.setattr(main.agent, "remotion_turn", remotion_turn)
    monkeypatch.setattr(reel_video, "render_reel_video", flaky_render)
    assert asyncio.run(main.ensure_reel_video("user", 1, "step-1")) is False
    assert len(seen) == 2 and seen[0] == "" and "inputRange" in seen[1]


def test_reel_video_render_concurrency_is_capped(tmp_path, monkeypatch):
    monkeypatch.setenv("REEL_GENERATOR", "legacy")
    monkeypatch.setenv("REEL_CACHE_DIR", str(tmp_path))
    monkeypatch.setenv("REEL_VIDEO_CONCURRENCY", "1")
    lesson = main.usable_reel(reel()).new_draft()
    active = {"now": 0, "max": 0}

    async def read_lesson(user_id, project_id, topic_id):
        return lesson

    async def project(user_id, project_id):
        return {
            "id": project_id,
            "title": "DNS",
            "goal": "Learn DNS",
            "topics": [
                {"id": "step-1", "title": "One", "body": "Explain one."},
                {"id": "step-2", "title": "Two", "body": "Explain two."},
            ],
        }

    async def remotion_turn(goal, topic, lesson, feedback=""):
        return reply()

    async def fake_render(user_id, project_id, topic_id, video, lesson_rev="", gate=None, priority=0, gate_key=None):
        if gate is not None:
            await gate.acquire(priority, gate_key)
        try:
            active["now"] += 1
            active["max"] = max(active["max"], active["now"])
            await asyncio.sleep(0.05)
            active["now"] -= 1
        finally:
            if gate is not None:
                gate.release()
        return reel_video.video_path(user_id, project_id, topic_id)

    monkeypatch.setattr(db, "read_lesson", read_lesson)
    monkeypatch.setattr(db, "project", project)
    monkeypatch.setattr(main.agent, "remotion_turn", remotion_turn)
    monkeypatch.setattr(reel_video, "render_reel_video", fake_render)

    async def run():
        await asyncio.gather(
            main.ensure_reel_video("user", 1, "step-1"),
            main.ensure_reel_video("user", 1, "step-2"),
        )

    asyncio.run(run())
    assert active["max"] == 1


def test_reel_video_rerenders_when_lesson_revision_changes(stored_reel, monkeypatch):
    calls = []

    async def remotion_turn(goal, topic, lesson, feedback=""):
        calls.append(1)
        return reply()

    async def fake_render(user_id, project_id, topic_id, video, lesson_rev="", **kwargs):
        path = reel_video.video_path(user_id, project_id, topic_id)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(b"fresh-mp4")
        reel_video.meta_path(user_id, project_id, topic_id).write_text(
            __import__("json").dumps(
                {**video, "lesson_rev": lesson_rev, "renderer_rev": reel_video.renderer_revision()}
            ),
            encoding="utf-8",
        )
        return path

    monkeypatch.setattr(main.agent, "remotion_turn", remotion_turn)
    monkeypatch.setattr(reel_video, "render_reel_video", fake_render)
    old = reel_video.video_path("user", 1, "step-1")
    old.parent.mkdir(parents=True, exist_ok=True)
    old.write_bytes(b"old-mp4")
    reel_video.meta_path("user", 1, "step-1").write_text(
        __import__("json").dumps({"lesson_rev": "stale", "beats": []}), encoding="utf-8"
    )
    assert asyncio.run(main.ensure_reel_video("user", 1, "step-1")) is False
    assert len(calls) == 1
    assert reel_video.video_path("user", 1, "step-1").read_bytes() == b"fresh-mp4"


def test_remotion_reply_rejects_import_and_token_bypasses():
    for bad in (
        'import secret from"/etc/creds.json";\n' + CODE,
        CODE.replace("Frame {frame}", "{require ('/etc/x.json')}"),
        CODE.replace("Frame {frame}", "{eval ('1')}"),
        CODE.replace("Frame {frame}", "{fetch ('http://x')}"),
        CODE.replace("Frame {frame}", "{self['fe' + 'tch']('x')}"),
    ):
        with pytest.raises(ValueError):
            reel_video.validate_remotion_reply(reply(code=bad))


def test_remotion_reply_rejects_too_short_beat_gap_and_long_line():
    with pytest.raises(ValueError, match="needs at least"):
        reel_video.validate_remotion_reply(
            reply(beats=[{"say": "One two three.", "from": 0}, {"say": "Four five six.", "from": 40}])
        )
    long_line = " ".join(["word"] * 16) + "."
    with pytest.raises(ValueError, match="at most 15"):
        reel_video.validate_remotion_reply(
            reply(beats=[{"say": long_line, "from": 0}, {"say": "Short line.", "from": 400}])
        )


def test_remotion_reply_accepts_kit_import_and_named_export_only():
    with_kit = CODE.replace('from "remotion";', 'from "remotion";\nimport { COLORS } from "./kit";')
    assert reel_video.validate_remotion_reply(reply(code=with_kit))["fps"] == 24
    default_export = CODE.replace("export const Reel", "export default")
    with pytest.raises(ValueError, match="export const Reel"):
        reel_video.validate_remotion_reply(reply(code=default_export))


def test_render_gate_escalates_interactive_waiter():
    async def run():
        gate = main._RenderGate(1)
        await gate.acquire(1, "active")
        order = []

        async def waiter(key):
            await gate.acquire(1, key)
            order.append(key)

        first = asyncio.create_task(waiter("a"))
        second = asyncio.create_task(waiter("b"))
        await asyncio.sleep(0)
        gate.escalate("b", 0)
        gate.release()
        await asyncio.sleep(0)
        assert order == ["b"]
        gate.release()
        await asyncio.sleep(0)
        assert order == ["b", "a"]
        await asyncio.gather(first, second)

    asyncio.run(run())


def test_render_gate_returns_slot_when_granted_waiter_is_cancelled():
    async def run():
        gate = main._RenderGate(1)
        await gate.acquire(0, "active")

        async def waiter():
            await gate.acquire(0, "next")

        task = asyncio.create_task(waiter())
        await asyncio.sleep(0)
        gate.release()
        task.cancel()
        with pytest.raises(asyncio.CancelledError):
            await task
        await asyncio.wait_for(gate.acquire(0, "after"), timeout=0.5)
        gate.release()

    asyncio.run(run())


def test_render_gate_urgent_key_jumps_queue_before_waiter_arrives():
    async def run():
        gate = main._RenderGate(1)
        await gate.acquire(1, "active")
        order = []

        async def waiter(key):
            await gate.acquire(1, key)
            order.append(key)

        y = asyncio.create_task(waiter("y"))
        await asyncio.sleep(0)
        gate.escalate("x", 0)
        x = asyncio.create_task(waiter("x"))
        await asyncio.sleep(0)
        gate.release("active")
        await asyncio.sleep(0)
        assert order == ["x"]
        gate.release("x")
        await asyncio.sleep(0)
        assert order == ["x", "y"]
        await asyncio.gather(x, y)

    asyncio.run(run())


def test_remotion_reply_rejects_comment_import_bypasses():
    for bad in (
        'import data from /**/ "/etc/x.json";\n' + CODE,
        'import/**/("../x.json");\n' + CODE,
        'import{x}from"fs";\n' + CODE,
        CODE.replace("Frame {frame}", "{new RTCPeerConnection()}"),
    ):
        with pytest.raises(ValueError):
            reel_video.validate_remotion_reply(reply(code=bad))


def test_render_gate_urgent_survives_release_until_cleared():
    async def run():
        gate = main._RenderGate(1)
        await gate.acquire(1, "active")
        gate.escalate("x", 0)
        gate.release("active")
        gate.urgent.discard("x")
        order = []

        async def waiter(key):
            await gate.acquire(1, key)
            order.append(key)

        await gate.acquire(1, "active2")
        y = asyncio.create_task(waiter("y"))
        await asyncio.sleep(0)
        gate.escalate("x", 0)
        x = asyncio.create_task(waiter("x"))
        await asyncio.sleep(0)
        gate.release("active2")
        await asyncio.sleep(0)
        assert order == ["x"]
        gate.release("x")
        await asyncio.sleep(0)
        assert order == ["x", "y"]
        await asyncio.gather(x, y)

    asyncio.run(run())


def test_remotion_reply_rejects_context_and_stripper_evasions():
    for bad in (
        CODE.replace("Frame {frame}", "{String(require.context('/x'))}"),
        CODE.replace("Frame {frame}", "{String(import.meta.webpackContext('/x'))}"),
        'const r1 = /a\\/*/; fetch("x"); const r2 = /b*/;\n' + CODE,
        'const t = `${"`"}`; const u = "//"; require("fs");\n' + CODE,
    ):
        with pytest.raises(ValueError):
            reel_video.validate_remotion_reply(reply(code=bad))


def test_explainer_selection_retries_with_feedback(stored_reel, monkeypatch):
    monkeypatch.setenv("REEL_GENERATOR", "explainer")
    attempts = []

    async def director(goal, topic, lesson, feedback=""):
        attempts.append(feedback)
        return {"title": "A price", "beats": []}

    async def render(user_id, project_id, topic_id, video, lesson_rev, **kwargs):
        assert video["engine"] == "explainer"
        if len(attempts) == 1:
            raise ValueError("Beat 3: overlapping text")

    monkeypatch.setattr(main.storyboard, "storyboard_turn", director)
    monkeypatch.setattr(reel_video, "render_reel_video", render)
    assert asyncio.run(main.ensure_reel_video("user", 1, "step-1")) is False
    assert attempts[0] == "" and len(attempts) == 2
    assert "Beat 3: overlapping text" in attempts[1]
    assert "A price" in attempts[1]


def test_explainer_falls_back_through_storyboard_after_two_rejections(stored_reel, monkeypatch):
    monkeypatch.setenv("REEL_GENERATOR", "explainer")
    attempts = []

    async def director(*args, **kwargs):
        attempts.append("story")
        raise ValueError("invalid storyboard")

    async def legacy(*args, **kwargs):
        assert kwargs["feedback"] == ""
        attempts.append("legacy")
        return reply()

    async def render(user_id, project_id, topic_id, video, lesson_rev, **kwargs):
        assert video["code"] == CODE.strip()

    monkeypatch.setattr(main.storyboard, "storyboard_turn", director)
    monkeypatch.setattr(main.agent, "remotion_turn", legacy)
    monkeypatch.setattr(reel_video, "render_reel_video", render)
    assert asyncio.run(main.ensure_reel_video("user", 1, "step-1")) is False
    assert attempts == ["story", "story", "story", "story", "legacy"]


def test_story_timing_uses_recorded_duration_and_preserves_original(tmp_path):
    import wave

    with wave.open(str(tmp_path / "voice.wav"), "wb") as f:
        f.setparams((1, 2, 8000, 0, "NONE", "NONE"))
        f.writeframes(bytes(16000 * 4))
    plan = {"beats": [{"say": "First"}, {"say": "Second"}]}
    timed = reel_video._time_storyboard(plan, tmp_path, ["voice.wav"] * 2)
    assert [b["from"] for b in timed["beats"]] == [0, 105]
    assert "00:00:04.375" in reel_video.build_captions(timed)
    assert timed["durationInFrames"] == 220
    assert "from" not in plan["beats"][0]
    with pytest.raises(ValueError, match="Missing voice"):
        reel_video._time_storyboard(plan, tmp_path, [None, None])


def _write_wav(path, seconds):
    import wave

    with wave.open(str(path), "wb") as handle:
        handle.setparams((1, 2, 8000, 0, "NONE", "NONE"))
        handle.writeframes(bytes(int(8000 * seconds) * 2))
    return path


def test_explainer_timing_uses_30fps_captions_and_13_frame_tail(tmp_path):
    _write_wav(tmp_path / "voice.wav", 2)
    plan = {"engine": "explainer", "title": "A price", "beats": [{"say": "First line."}, {"say": "Second line."}]}

    timed = reel_video._time_storyboard(plan, tmp_path, ["voice.wav"] * 2)

    assert timed["engine"] == "explainer" and timed["fps"] == 30
    assert timed["beats"] == [
        {"say": "First line.", "from": 0, "audio": "voice.wav"},
        {"say": "Second line.", "from": 71, "audio": "voice.wav"},
    ]
    assert timed["durationInFrames"] == 155
    captions = reel_video.build_captions(timed)
    assert "00:00:00.000 --> 00:00:02.367\nFirst line." in captions
    assert "00:00:02.367 --> 00:00:05.167\nSecond line." in captions
    assert "from" not in plan["beats"][0] and "audio" not in plan["beats"][0]


def test_explainer_timing_rejects_missing_invalid_and_overlong_narration(tmp_path):
    short = _write_wav(tmp_path / "short.wav", 1)
    long = _write_wav(tmp_path / "long.wav", 16)
    plan = {"engine": "explainer", "beats": [{"say": "One."}, {"say": "Two."}]}

    with pytest.raises(ValueError, match="Missing voice"):
        reel_video._time_storyboard(plan, tmp_path, [short.name, None])
    with pytest.raises(ValueError, match="Invalid narration duration"):
        reel_video._time_storyboard(plan, tmp_path, [short.name, long.name])
    too_long = {"engine": "explainer", "beats": [{"say": f"Beat {index}."} for index in range(8)]}
    with pytest.raises(ValueError, match="fit 90 seconds"):
        reel_video._time_storyboard(too_long, tmp_path, [_write_wav(tmp_path / "twelve.wav", 12).name] * 8)


@pytest.mark.parametrize(
    ("value", "engines"),
    [
        (None, ("authored",)),
        ("authored", ("authored",)),
        ("explainer", ("explainer", "storyboard", "legacy")),
        ("storyboard", ("storyboard", "legacy")),
        ("legacy", ("legacy",)),
    ],
)
def test_generator_selection_retains_storyboard_and_legacy_rollback(monkeypatch, value, engines):
    if value is None:
        monkeypatch.delenv("REEL_GENERATOR", raising=False)
    else:
        monkeypatch.setenv("REEL_GENERATOR", value)
    assert reel_video.generator_engines() == engines


def test_renderer_revision_separates_engine_selections(monkeypatch):
    revisions = set()
    for value in (None, "authored", "explainer", "storyboard", "legacy"):
        if value is None:
            monkeypatch.delenv("REEL_GENERATOR", raising=False)
        else:
            monkeypatch.setenv("REEL_GENERATOR", value)
        revisions.add(reel_video.renderer_revision())
    assert revisions == {"authored-v1", "explainer-v1:storyboard-v1:legacy-v1", "storyboard-v1:legacy-v1", "legacy-v1"}


def test_cache_requires_matching_lesson_and_renderer_revision(tmp_path, monkeypatch):
    import json

    monkeypatch.setenv("REEL_CACHE_DIR", str(tmp_path))
    monkeypatch.setenv("REEL_GENERATOR", "explainer")
    output = reel_video.video_path("u", 1, "t")
    output.parent.mkdir(parents=True)
    output.write_bytes(b"mp4")
    meta = reel_video.meta_path("u", 1, "t")
    meta.write_text(json.dumps({"lesson_rev": "rev", "renderer_rev": reel_video.renderer_revision()}))

    assert reel_video.is_fresh("u", 1, "t", "rev")
    assert not reel_video.is_fresh("u", 1, "t", "other")
    monkeypatch.setenv("REEL_GENERATOR", "storyboard")
    assert not reel_video.is_fresh("u", 1, "t", "rev")
    monkeypatch.setenv("REEL_GENERATOR", "explainer")
    meta.write_text(json.dumps({"lesson_rev": "rev"}))
    assert not reel_video.is_fresh("u", 1, "t", "rev")


def test_storyboard_rollback_generates_storyboard_engine(stored_reel, monkeypatch):
    monkeypatch.setenv("REEL_GENERATOR", "storyboard")

    async def director(goal, topic, lesson, feedback=""):
        return {"title": "A price", "beats": []}

    async def render(user_id, project_id, topic_id, video, lesson_rev, **kwargs):
        assert video["engine"] == "storyboard"

    monkeypatch.setattr(main.storyboard, "storyboard_turn", director)
    monkeypatch.setattr(reel_video, "render_reel_video", render)

    assert asyncio.run(main.ensure_reel_video("user", 1, "step-1")) is False


@pytest.mark.parametrize(
    ("engine", "filename", "fps", "tail"),
    [("explainer", "explainer.json", 30, 13), ("storyboard", "story.json", 24, 10)],
)
def test_local_render_stages_timed_data_for_explainer_and_storyboard(
    tmp_path, monkeypatch, engine, filename, fps, tail
):
    import json
    import os

    monkeypatch.setenv("REEL_CACHE_DIR", str(tmp_path))
    monkeypatch.delenv("REEL_WORKER_URL", raising=False)
    wav = _write_wav(tmp_path / "speech.wav", 1).read_bytes()
    monkeypatch.setattr(reel_video.tts, "synthesize", lambda text: wav)
    seen = {}

    async def fake_run(user_id, project_id, topic_id, directory, output, command, lesson_rev, video, publish_to=None):
        entry = reel_video.job_dir(user_id, project_id, topic_id) / filename
        seen["command"] = command
        seen["timed"] = json.loads(entry.read_text())
        seen["captions"] = reel_video.captions_path(user_id, project_id, topic_id).read_text()
        assert output.name == "rendering.mp4" and publish_to == reel_video.video_path(user_id, project_id, topic_id)
        output.write_bytes(b"final-mp4")
        os.replace(output, publish_to)
        return publish_to

    monkeypatch.setattr(reel_video, "_run_render", fake_run)
    video = {"engine": engine, "title": "A price", "beats": [{"say": "First."}, {"say": "Second."}]}

    output = asyncio.run(reel_video.render_reel_video("u", 1, "t", video, "rev"))

    assert output.read_bytes() == b"final-mp4"
    assert seen["command"][2].endswith(filename)
    timed = seen["timed"]
    assert timed["engine"] == engine and timed["fps"] == fps
    assert [beat["from"] for beat in timed["beats"]] == [0, 2 * fps]
    assert [beat["audio"] for beat in timed["beats"]] == ["voice-0.wav", "voice-1.wav"]
    assert timed["durationInFrames"] == 4 * fps + tail
    assert "from" not in video["beats"][0]
    end = reel_video._vtt_time(timed["durationInFrames"] / fps)
    assert f"00:00:02.000 --> {end}" in seen["captions"]


AUTHORED_CODE = """import React from "react";
import type { SceneProps } from "./timing";

const Scene1: React.FC<SceneProps> = ({ scene }) => <>{scene.frames}</>;
export const scenes = [Scene1];
"""


def authored_script():
    return {
        "engine": "authored", "title": "A price",
        "beats": [
            {"say": "First sentence.", "scene": 0, "visual": "Draw a price sign."},
            {"say": "Second sentence.", "scene": 0, "visual": "Draw a price sign."},
        ],
    }


def test_authored_local_render_times_once_and_retries_code_with_feedback(tmp_path, monkeypatch):
    import json

    monkeypatch.setenv("REEL_CACHE_DIR", str(tmp_path))
    monkeypatch.delenv("REEL_WORKER_URL", raising=False)
    wav = _write_wav(tmp_path / "speech.wav", 1).read_bytes()
    animations, renders, synthesis, gate_recorder = [], [], [], []
    monkeypatch.setattr(reel_video.tts, "synthesize", lambda text: (synthesis.append(text), wav)[1])

    from contextlib import asynccontextmanager

    @asynccontextmanager
    async def slot(gate, priority, key):
        gate_recorder.append((gate, priority, key))
        yield

    async def animation(video, feedback=""):
        animations.append((video, feedback))
        return "bad" if len(animations) == 1 else AUTHORED_CODE

    async def run(user_id, project_id, topic_id, directory, output, command, lesson_rev, video, publish_to=None):
        renders.append(video)
        if len(renders) == 1:
            raise reel_video._RenderRejected("Remotion render failed: inputRange must increase")
        clean = {k: v for k, v in video.items() if k != "code"}
        reel_video.meta_path(user_id, project_id, topic_id).write_text(
            json.dumps({**clean, "lesson_rev": lesson_rev}), encoding="utf-8"
        )
        reel_video.write_progress(user_id, project_id, topic_id, "ready", 1.0)
        publish_to.write_bytes(b"authored-mp4")
        return publish_to

    monkeypatch.setattr("agent.authored.animation_turn", animation)
    monkeypatch.setattr(reel_video, "_run_render", run)
    monkeypatch.setattr(reel_video, "_render_slot", slot)
    gate = object()
    output = asyncio.run(
        reel_video.render_reel_video("u", 1, "t", authored_script(), "rev", gate=gate, gate_key="key")
    )
    entry = reel_video.job_dir("u", 1, "t") / "authored.json"

    assert output.read_bytes() == b"authored-mp4"
    assert len(animations) == 2 and animations[0][1] == ""
    assert "inputRange" in animations[1][1] and animations[1][0]["code"] == "bad"
    assert [video["code"] for video in renders] == ["bad", AUTHORED_CODE]
    assert [[beat["from"] for beat in video["beats"]] for video in renders] == [[0, 60], [0, 60]]
    assert synthesis == ["First sentence.", "Second sentence."]
    assert gate_recorder == [(gate, 0, "key"), (gate, 0, "key")]
    staged = json.loads(entry.read_text())
    assert staged["engine"] == "authored" and staged["code"] == AUTHORED_CODE
    assert [beat["audio"] for beat in staged["beats"]] == ["voice-0.wav", "voice-1.wav"]
    meta = json.loads(reel_video.meta_path("u", 1, "t").read_text())
    assert meta["engine"] == "authored" and "code" not in meta and meta["fps"] == 30
    assert reel_video.read_progress("u", 1, "t") == {"phase": "ready", "progress": 1.0}


def test_authored_remote_render_sends_timed_video_and_repairs_without_resynthesis(tmp_path, monkeypatch):
    import base64
    import json

    monkeypatch.setenv("REEL_CACHE_DIR", str(tmp_path))
    monkeypatch.setenv("REEL_WORKER_URL", "https://worker.test/")
    monkeypatch.setenv("REEL_WORKER_TOKEN", "secret")
    wav = _write_wav(tmp_path / "speech.wav", 2).read_bytes()
    synthesis = []

    def tts_say(text):
        synthesis.append(text)
        return wav

    monkeypatch.setattr(reel_video.tts, "synthesize", tts_say)
    animations, posts, slots = [], [], []

    async def animation(video, feedback=""):
        animations.append((dict(video), feedback))
        return "bad" if len(animations) < 2 else AUTHORED_CODE

    def post(url, token, payload):
        posts.append(payload)
        if len(posts) == 1:
            raise reel_video._RenderRejected("Remotion render failed: worker code error")
        meta = {**payload["video"]}
        del meta["code"]
        return _bundle(meta, reel_video.build_captions(payload["video"]), b"remote-mp4")

    class Gate:
        async def acquire(self, priority, key):
            slots.append((priority, key))

        def release(self, key):
            slots.append(("release", key))

    monkeypatch.setattr("agent.authored.animation_turn", animation)
    monkeypatch.setattr(reel_video, "_post_worker", post)
    monkeypatch.setattr(reel_video.tts, "synthesize", tts_say)
    output = asyncio.run(
        reel_video.render_reel_video("u", 1, "t", authored_script(), "rev", gate=Gate(), gate_key="key")
    )

    assert output.read_bytes() == b"remote-mp4"
    assert synthesis == ["First sentence.", "Second sentence."]
    assert len(animations) == 2 and animations[0][1] == ""
    assert "worker code error" in animations[1][1] and animations[1][0]["code"] == "bad"
    assert [payload["engine"] for payload in posts] == ["authored"] * 2
    for index, payload in enumerate(posts):
        assert payload["video"]["fps"] == 30 and payload["video"]["durationInFrames"] == 155
        assert [beat["from"] for beat in payload["video"]["beats"]] == [0, 71]
        assert [base64.b64decode(entry["data"]) for entry in payload["audio"]] == [wav, wav]
        assert payload["video"]["code"] == ("bad" if index == 0 else AUTHORED_CODE)
    assert slots == [(0, "key"), ("release", "key"), (0, "key"), ("release", "key")]
    meta = json.loads(reel_video.meta_path("u", 1, "t").read_text())
    assert "code" not in meta and meta["durationInFrames"] == 155
    staged = json.loads((reel_video.job_dir("u", 1, "t") / "authored.json").read_text())
    assert staged["code"] == AUTHORED_CODE


def test_authored_render_stops_after_two_code_repairs(tmp_path, monkeypatch):
    monkeypatch.setenv("REEL_CACHE_DIR", str(tmp_path))
    monkeypatch.delenv("REEL_WORKER_URL", raising=False)
    wav = _write_wav(tmp_path / "speech.wav", 1).read_bytes()
    monkeypatch.setattr(reel_video.tts, "synthesize", lambda text: wav)
    calls = []

    async def animation(video, feedback=""):
        calls.append(feedback)
        return AUTHORED_CODE

    async def run(*args, **kwargs):
        raise reel_video._RenderRejected("Remotion render failed: boom")

    monkeypatch.setattr("agent.authored.animation_turn", animation)
    monkeypatch.setattr(reel_video, "_run_render", run)
    with pytest.raises(RuntimeError, match="boom"):
        asyncio.run(reel_video.render_reel_video("u", 1, "t", authored_script()))
    assert calls == ["", "Remotion render failed: boom", "Remotion render failed: boom"]


def test_authored_is_default_api_engine(stored_reel, monkeypatch):
    monkeypatch.delenv("REEL_GENERATOR")
    calls = []

    async def script(goal, topic, lesson, feedback=""):
        calls.append((goal, topic["title"], feedback))
        return authored_script()

    async def render(user_id, project_id, topic_id, video, lesson_rev, **kwargs):
        assert video["engine"] == "authored" and video["title"] == "A price"

    monkeypatch.setattr(main.authored, "script_turn", script)
    monkeypatch.setattr(reel_video, "render_reel_video", render)
    assert asyncio.run(main.ensure_reel_video("user", 1, "step-1")) is False
    assert calls == [("Learn DNS", "Caching and TTLs", "")]


def test_local_authored_meta_omits_code(tmp_path, monkeypatch):
    import json

    monkeypatch.setenv("REEL_CACHE_DIR", str(tmp_path))
    monkeypatch.setattr(reel_video, "_check_story_motion", lambda output, video: None)
    video = {**authored_script(), "code": AUTHORED_CODE, "fps": 30, "durationInFrames": 73}
    directory = reel_video.job_dir("u", 1, "t")
    directory.mkdir(parents=True)
    staging = directory / "rendering.mp4"
    output = reel_video.video_path("u", 1, "t")
    command = ["/bin/sh", "-c", 'printf mp4 > "$1"', "sh", str(staging)]

    published = asyncio.run(
        reel_video._run_render("u", 1, "t", directory, staging, command, "rev", video, publish_to=output)
    )

    assert published == output and output.read_bytes() == b"mp4"
    meta = json.loads(reel_video.meta_path("u", 1, "t").read_text())
    assert meta["engine"] == "authored" and "code" not in meta


def test_clear_job_keeps_authored_diagnostics(tmp_path, monkeypatch):
    import json

    monkeypatch.setenv("REEL_CACHE_DIR", str(tmp_path))
    job = reel_video.job_dir("u", 1, "t")
    job.mkdir(parents=True)
    (job / "authored.json").write_text(json.dumps({**authored_script(), "code": AUTHORED_CODE}))
    (job / "reel.mp4").write_bytes(b"mp4")
    (job / "meta.json").write_text("{}")

    reel_video.clear_job("u", 1, "t")

    assert (job / "authored.json").exists()
    assert not (job / "reel.mp4").exists() and not (job / "meta.json").exists()


def test_authored_script_rejects_noncontiguous_scenes_and_missing_fields():
    bad = authored_script()
    bad["beats"][1]["scene"] = 2
    with pytest.raises(ValueError, match="contiguous"):
        reel_video._validate_authored_script(bad)
    missing = authored_script()
    missing["beats"][0].pop("visual")
    with pytest.raises(ValueError, match="say and visual"):
        reel_video._validate_authored_script(missing)
    with pytest.raises(ValueError, match="title"):
        reel_video._validate_authored_script({**authored_script(), "title": " "})


def test_local_render_publishes_staging_only_after_success_and_sets_explainer_scale(tmp_path, monkeypatch):
    import json

    monkeypatch.setenv("REEL_CACHE_DIR", str(tmp_path))
    monkeypatch.setattr(reel_video, "_check_story_motion", lambda output, video: None)
    video = {"engine": "explainer", "fps": 30, "beats": [{"from": 0}], "durationInFrames": 43}
    directory = reel_video.job_dir("u", 1, "t")
    directory.mkdir(parents=True)
    staging = directory / "rendering.mp4"
    output = reel_video.video_path("u", 1, "t")
    scale_file = tmp_path / "scale.txt"
    command = [
        "/bin/sh", "-c", 'printf "%s" "$REEL_RENDER_SCALE" > "$2"; printf mp4 > "$1"', "sh",
        str(staging), str(scale_file),
    ]

    published = asyncio.run(
        reel_video._run_render("u", 1, "t", directory, staging, command, "rev", video, publish_to=output)
    )

    assert published == output and output.read_bytes() == b"mp4" and not staging.exists()
    assert scale_file.read_text() == "1"
    assert json.loads(reel_video.meta_path("u", 1, "t").read_text()) == {
        **video, "lesson_rev": "rev", "renderer_rev": reel_video.renderer_revision(),
    }


def test_failed_local_render_discards_staging_and_publishes_nothing(tmp_path, monkeypatch):
    monkeypatch.setenv("REEL_CACHE_DIR", str(tmp_path))
    video = {"engine": "explainer", "fps": 30, "beats": [{"from": 0}], "durationInFrames": 43}
    staging = tmp_path / "rendering.mp4"
    output = tmp_path / "reel.mp4"
    command = ["/bin/sh", "-c", 'printf partial > "$1"; exit 7', "sh", str(staging)]

    with pytest.raises(RuntimeError, match="Remotion render failed"):
        asyncio.run(reel_video._run_render("u", 1, "t", tmp_path, staging, command, "rev", video, publish_to=output))

    assert not staging.exists() and not output.exists() and not reel_video.meta_path("u", 1, "t").exists()
    assert reel_video.read_progress("u", 1, "t") == {"phase": "failed", "progress": 0.0}


def test_motion_audit_flags_a_real_frozen_video(tmp_path):
    import shutil
    import subprocess

    if not shutil.which("ffmpeg"):
        pytest.skip("ffmpeg is unavailable")
    frozen = tmp_path / "frozen.mp4"
    subprocess.run(["ffmpeg", "-loglevel", "error", "-f", "lavfi", "-i",
                    "color=c=white:s=270x480:d=4", "-c:v", "mpeg4", str(frozen)], check=True)
    with pytest.raises(ValueError, match="Beat 1 holds still"):
        reel_video._check_story_motion(frozen, {"beats": [{"from": 0}]})
    authored = {"engine": "authored", "fps": 30, "durationInFrames": 120,
                "beats": [{"from": 0, "scene": 0}, {"from": 30, "scene": 1}]}
    with pytest.raises(ValueError, match="Scene1 local frames 0 to 120"):
        reel_video._check_story_motion(frozen, authored)


def _bundle(meta: dict, captions: str, mp4: bytes) -> bytes:
    import json

    header = json.dumps({"meta": meta, "captions": captions}).encode()
    return len(header).to_bytes(4, "big") + header + mp4


@pytest.fixture
def remote_worker(tmp_path, monkeypatch):
    monkeypatch.setenv("REEL_CACHE_DIR", str(tmp_path))
    monkeypatch.setenv("REEL_WORKER_URL", "https://worker.test/")
    monkeypatch.setenv("REEL_WORKER_TOKEN", "secret")
    monkeypatch.setattr(reel_video.tts, "synthesize", lambda text: b"ID3" + text.encode())


def test_remote_render_posts_payload_and_stores_bundle(remote_worker, tmp_path, monkeypatch):
    import base64
    import json

    video = {"engine": "storyboard", "beats": [{"say": "One"}, {"say": "Two"}], "durationInFrames": 0}
    meta = {**video, "fps": 24, "engine": "storyboard"}
    sent = {}

    def post(url, token, payload):
        sent.update(url=url, token=token, payload=payload)
        return _bundle(meta, "WEBVTT\n", b"mp4-bytes")

    monkeypatch.setattr(reel_video, "_post_worker", post)
    stale = reel_video.job_dir("u", 1, "t") / "public"
    stale.mkdir(parents=True)
    (stale / "old.wav").write_bytes(b"x")

    output = asyncio.run(reel_video.render_reel_video("u", 1, "t", video, "rev1"))

    assert sent["url"] == "https://worker.test/render" and sent["token"] == "secret"
    assert sent["payload"]["engine"] == "storyboard" and sent["payload"]["video"] == video
    assert [a["ext"] for a in sent["payload"]["audio"]] == ["mp3", "mp3"]
    assert base64.b64decode(sent["payload"]["audio"][0]["data"]) == b"ID3One"
    assert output.read_bytes() == b"mp4-bytes"
    assert reel_video.captions_path("u", 1, "t").read_text() == "WEBVTT\n"
    assert json.loads(reel_video.meta_path("u", 1, "t").read_text()) == {
        **meta, "lesson_rev": "rev1", "renderer_rev": reel_video.renderer_revision(),
    }
    assert reel_video.read_progress("u", 1, "t") == {"phase": "ready", "progress": 1.0}
    assert not stale.exists()


def test_remote_render_sends_null_audio_when_tts_fails_and_legacy_engine(remote_worker, monkeypatch):
    def broken(text):
        raise RuntimeError("tts down")

    monkeypatch.setattr(reel_video.tts, "synthesize", broken)
    sent = {}

    def post(url, token, payload):
        sent.update(payload)
        return _bundle({"beats": []}, "WEBVTT\n", b"v")

    monkeypatch.setattr(reel_video, "_post_worker", post)
    video = {"code": CODE, "beats": [{"say": "One", "from": 0}], "durationInFrames": 900}
    asyncio.run(reel_video.render_reel_video("u", 2, "t", video))
    assert sent["engine"] == "legacy" and sent["audio"] == [None]


def test_remote_explainer_sends_untimed_storyboard_and_audio_for_worker_timing(remote_worker, monkeypatch):
    import base64
    import json

    video = {
        "engine": "explainer", "title": "A price",
        "beats": [{"say": "One sentence.", "caption": "One", "heading": "One", "format": "comparison", "action": "pop", "objects": [{"asset": "price", "label": "Price"}]}, {"say": "Two sentences.", "caption": "Two", "heading": "Two", "format": "comparison", "action": "pop", "objects": [{"asset": "price", "label": "Price"}]}],
    }
    worker_meta = {
        **video, "fps": 30, "durationInFrames": 155,
        "beats": [{"say": "One sentence.", "from": 0, "audio": "voice-0.mp3"}, {"say": "Two sentences.", "from": 71, "audio": "voice-1.mp3"}],
    }
    sent = {}

    def post(url, token, payload):
        sent.update(payload)
        return _bundle(worker_meta, "WEBVTT\n", b"mp4")

    monkeypatch.setattr(reel_video, "_post_worker", post)

    asyncio.run(reel_video.render_reel_video("u", 5, "t", video, "rev2"))

    assert sent["engine"] == "explainer" and sent["video"] == video
    assert [base64.b64decode(entry["data"]) for entry in sent["audio"]] == [b"ID3One sentence.", b"ID3Two sentences."]
    meta = json.loads(reel_video.meta_path("u", 5, "t").read_text())
    assert meta["engine"] == "explainer" and meta["fps"] == 30 and meta["durationInFrames"] == 155
    assert meta["lesson_rev"] == "rev2" and meta["renderer_rev"] == reel_video.renderer_revision()
    assert reel_video.is_fresh("u", 5, "t", "rev2")


def test_remote_render_failure_marks_progress_failed(remote_worker, monkeypatch):
    def post(url, token, payload):
        raise RuntimeError("Remotion render failed: Beat 2: boom")

    monkeypatch.setattr(reel_video, "_post_worker", post)
    with pytest.raises(RuntimeError, match="Beat 2: boom"):
        asyncio.run(reel_video.render_reel_video("u", 3, "t", {"beats": [{"say": "One", "from": 0}]}))
    assert reel_video.read_progress("u", 3, "t") == {"phase": "failed", "progress": 0.0}
    assert not reel_video.video_path("u", 3, "t").exists()


@pytest.mark.parametrize("blob", [b"", b"\x00\x00\x00\x05abc", _bundle({}, "c", b""), b"\x00\x00\x00\x02{}x"])
def test_remote_render_rejects_malformed_bundle(remote_worker, monkeypatch, blob):
    monkeypatch.setattr(reel_video, "_post_worker", lambda *args: blob)
    with pytest.raises(RuntimeError, match="malformed worker response"):
        asyncio.run(reel_video.render_reel_video("u", 4, "t", {"beats": [{"say": "One", "from": 0}]}))
    assert reel_video.read_progress("u", 4, "t")["phase"] == "failed"


def test_prune_old_cache_skips_locked_job(tmp_path, monkeypatch):
    import fcntl
    import os

    monkeypatch.setenv("REEL_CACHE_DIR", str(tmp_path))
    monkeypatch.setattr(reel_video, "_last_prune", 0.0)
    job = tmp_path / "u" / "1" / "topic"
    job.mkdir(parents=True)
    lock_file = job / "render.lock"
    lock_file.write_text("", encoding="utf-8")
    old = 1_000_000_000
    os.utime(job, (old, old))
    with open(lock_file, "r+") as handle:
        fcntl.flock(handle.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
        reel_video.prune_old_cache(now=old + reel_video.CACHE_TTL_DAYS * 86400 + 10)
        assert job.exists()
    monkeypatch.setattr(reel_video, "_last_prune", 0.0)
    reel_video.prune_old_cache(now=old + reel_video.CACHE_TTL_DAYS * 86400 + 10)
    assert not job.exists()
