import copy

import pytest

from app import db, episode


def make_k1_segment():
    return {
        "kind": "segment",
        "chunk": "k1",
        "title": "Saved answers",
        "prose": "A resolver keeps an answer.",
        "teaches": ["c1"],
        "uses": ["dns-resolver"],
        "scene": {
            "pattern": "flow",
            "data": {},
            "beats": [{"say": "A resolver keeps an answer for its TTL."}],
        },
    }


def make_k1_check():
    return {
        "kind": "check",
        "chunk": "k1",
        "assesses": ["c1"],
        "question": "How long does a saved answer last?",
        "options": ["Forever", "For its TTL", "Until restart", "Never"],
        "explanation": "The TTL counts down.",
        "answer": 1,
        "distractor_for": ["Caches keep answers forever.", None, "Confuses TTL with restart.", "Confuses TTL with never expiring."],
    }


def make_k2_segment():
    return {
        "kind": "segment",
        "chunk": "k2",
        "title": "Going stale",
        "prose": "When the TTL ends the answer is stale.",
        "teaches": ["c2"],
        "uses": ["c1"],
        "scene": {
            "pattern": "flow",
            "data": {},
            "beats": [{"say": "It becomes a stale answer."}],
        },
    }


def make_k2_check():
    return {
        "kind": "check",
        "chunk": "k2",
        "assesses": ["c2"],
        "question": "What do we call the answer once the clock runs out?",
        "options": ["Fresh", "Cached", "A stale answer", "Empty"],
        "explanation": "The clock ran out.",
        "answer": 2,
        "distractor_for": ["Confuses stale with fresh.", "Confuses stale with cached.", None, "Confuses stale with empty."],
    }


def make_plan():
    return {
        "teaching_version": 3,
        "objective": "Explain cache expiry.",
        "misconception": "Caches keep answers forever.",
        "concepts": [
            {"id": "c1", "name": "TTL", "aliases": ["time to live"], "plain": "p", "analogy_seed": "milk", "must_say": "m1"},
            {"id": "c2", "name": "stale answer", "plain": "p", "analogy_seed": "bread", "must_say": "m2"},
        ],
        "prior": ["dns-resolver"],
        "chunks": [
            {"id": "k1", "title": "A cached answer", "teaches": ["c1"], "assesses": ["c1"]},
            {"id": "k2", "title": "When it expires", "teaches": ["c2"], "assesses": ["c2"]},
        ],
        "timeline": [make_k1_segment(), make_k1_check()],
    }


def complete_episode():
    plan = make_plan()
    plan["timeline"] = [
        *plan["timeline"],
        make_k2_segment(),
        make_k2_check(),
        {"kind": "teachback", "prompt": "Explain it to a friend."},
    ]
    return plan


def ev(kind, **payload):
    return {"type": kind, "payload": payload}


def test_plan_accepts_a_valid_plan():
    plan = make_plan()
    assert episode.check_plan(plan) == plan


def test_plan_rejects_duplicate_concept_ids():
    plan = make_plan()
    plan["concepts"][1]["id"] = "c1"
    with pytest.raises(ValueError, match="concept ids must be unique"):
        episode.check_plan(plan)


def test_plan_rejects_duplicate_chunk_ids():
    plan = make_plan()
    plan["chunks"][1]["id"] = "k1"
    with pytest.raises(ValueError, match="chunk ids must be unique"):
        episode.check_plan(plan)


def test_plan_rejects_a_concept_taught_twice():
    plan = make_plan()
    plan["chunks"][1]["teaches"] = ["c1"]
    with pytest.raises(ValueError, match="c2"):
        episode.check_plan(plan)


def test_plan_rejects_a_concept_taught_more_than_once():
    plan = make_plan()
    plan["chunks"].append({"id": "k3", "title": "Again", "teaches": ["c1"], "assesses": ["c1"]})
    with pytest.raises(ValueError, match="c1.*more than once"):
        episode.check_plan(plan)


def test_plan_rejects_a_concept_never_taught():
    plan = make_plan()
    plan["chunks"][1]["teaches"] = []
    with pytest.raises(ValueError, match="c2.*never taught|teaches no concept"):
        episode.check_plan(plan)


def test_plan_rejects_chunk_order_breaking_concept_order():
    plan = make_plan()
    plan["chunks"][0]["teaches"] = ["c2"]
    plan["chunks"][0]["assesses"] = ["c2"]
    plan["chunks"][1]["teaches"] = ["c1"]
    plan["chunks"][1]["assesses"] = ["c1"]
    with pytest.raises(ValueError, match="chunk order"):
        episode.check_plan(plan)


def test_plan_rejects_prior_not_list_of_strings():
    plan = make_plan()
    plan["prior"] = "dns-resolver"
    with pytest.raises(ValueError, match="prior must be a list of strings"):
        episode.check_plan(plan)


def test_prefix_accepts_partial_timeline():
    plan = make_plan()
    assert episode.check_prefix(plan) == plan


def test_prefix_rejects_unknown_uses():
    plan = make_plan()
    plan["timeline"][0]["uses"] = ["nope"]
    with pytest.raises(ValueError, match="I2"):
        episode.check_prefix(plan)


def test_prefix_rejects_check_naming_later_concept():
    plan = make_plan()
    plan["timeline"][1]["question"] = "What is a stale answer?"
    with pytest.raises(ValueError, match="I5"):
        episode.check_prefix(plan)


def test_prefix_rejects_segment_teaching_another_concepts():
    plan = make_plan()
    plan["timeline"][0]["teaches"] = ["c2"]
    with pytest.raises(ValueError, match="segment teaches"):
        episode.check_prefix(plan)


def test_prefix_rejects_segment_not_saying_its_concept():
    plan = make_plan()
    plan["timeline"][0]["scene"]["beats"] = [{"say": "A resolver keeps an answer."}]
    with pytest.raises(ValueError, match="I6"):
        episode.check_prefix(plan)


def test_prefix_rejects_check_assessing_another_chunks_concept():
    plan = make_plan()
    plan["timeline"][1]["assesses"] = ["c2"]
    with pytest.raises(ValueError, match="I3"):
        episode.check_prefix(plan)


def test_prefix_rejects_chunks_out_of_plan_order():
    plan = make_plan()
    plan["timeline"] = [make_k2_segment(), make_k2_check(), make_k1_segment(), make_k1_check()]
    with pytest.raises(ValueError, match="plan order"):
        episode.check_prefix(plan)


def test_prefix_rejects_chunk_without_its_check():
    plan = make_plan()
    plan["timeline"] = [make_k1_segment()]
    with pytest.raises(ValueError, match="one segment then one check"):
        episode.check_prefix(plan)


def test_prefix_rejects_teachback_not_last():
    plan = make_plan()
    plan["timeline"] = [
        make_k1_segment(),
        {"kind": "teachback", "prompt": "Explain."},
        make_k1_check(),
    ]
    with pytest.raises(ValueError, match="I4"):
        episode.check_prefix(plan)


def test_fold_stops_at_prefix_end():
    session = episode.fold(
        make_plan(),
        [ev("segment_done", index=0), ev("check_answered", index=1, choice=1, confidence="certain")],
    )
    assert session["phase"] == "playing"
    assert session["cursor"]["index"] == 2


def test_fold_completes_only_with_teachback():
    events = [
        ev("segment_done", index=0),
        ev("check_answered", index=1, choice=1, confidence="certain"),
        ev("segment_done", index=2),
        ev("check_answered", index=3, choice=2, confidence="certain"),
    ]
    partial = complete_episode()
    partial["timeline"] = partial["timeline"][:-1]
    assert episode.fold(partial, events)["phase"] == "playing"
    done = episode.fold(
        complete_episode(),
        events + [
            ev(
                "teachback_graded",
                ideas=[
                    {"concept_id": "c1", "status": "present"},
                    {"concept_id": "c2", "status": "present"},
                ],
            )
        ],
    )
    assert done["phase"] == "complete"


def test_with_chunk_is_idempotent_and_does_not_mutate_input():
    stored = make_plan()
    before = copy.deepcopy(stored)
    assert db._with_chunk(stored, "k1", [make_k2_segment(), make_k2_check()]) is stored
    assert stored == before
    grown = db._with_chunk(stored, "k2", [make_k2_segment(), make_k2_check()])
    assert stored == before
    assert grown is not stored
    assert grown["timeline"] == [*before["timeline"], make_k2_segment(), make_k2_check()]


def test_with_chunk_appends_teachback_and_next():
    stored = make_plan()
    before = copy.deepcopy(stored)
    teachback = {"kind": "teachback", "prompt": "Explain it to a friend."}
    grown = db._with_chunk(
        stored,
        "k2",
        [make_k2_segment(), make_k2_check()],
        teachback=teachback,
        next_=["What expires next?", "Why cache at all?"],
    )
    assert stored == before
    assert "next" not in stored
    assert grown["timeline"][-1] == teachback
    assert grown["next"] == ["What expires next?", "Why cache at all?"]


import asyncio
import json

from fastapi.testclient import TestClient

from app import main
from app.auth import require_auth

client = TestClient(main.app)


def flow_scene(say):
    return {
        "title": "Flow",
        "pattern": "flow",
        "data": {"items": [{"id": "a", "label": "A"}, {"id": "b", "label": "B"}]},
        "beats": [{"say": say, "reveal": ["a"], "focus": ["a"]}],
    }


def plan_reply():
    return {
        "objective": "Explain cache expiry.",
        "misconception": "Caches keep answers forever.",
        "concepts": [
            {"id": "c1", "name": "TTL", "aliases": ["time to live"], "plain": "p", "analogy_seed": "milk", "must_say": "m1"},
            {"id": "c2", "name": "stale answer", "plain": "p", "analogy_seed": "bread", "must_say": "m2"},
        ],
        "prior": [],
        "chunks": [
            {"id": "k1", "title": "A cached answer", "teaches": ["c1"], "assesses": ["c1"]},
            {"id": "k2", "title": "When it expires", "teaches": ["c2"], "assesses": ["c2"]},
        ],
        "segment": {
            "title": "Saved answers",
            "prose": "A resolver keeps an answer.",
            "teaches": ["c1"],
            "uses": [],
            "scene": flow_scene("A resolver keeps an answer for its TTL."),
        },
        "check": {
            "assesses": ["c1"],
            "question": "How long does a saved answer last?",
            "options": ["Forever", "For its TTL", "Until restart", "Never"],
            "explanation": "The TTL counts down.",
            "answer": 1,
            "distractor_for": ["Caches keep answers forever.", None, "Confuses TTL with restart.", "Confuses TTL with never expiring."],
        },
    }


def chunk_reply():
    return {
        "segment": {
            "title": "Going stale",
            "prose": "When the TTL ends the answer is stale.",
            "teaches": ["c2"],
            "uses": ["c1"],
            "scene": flow_scene("It becomes a stale answer."),
        },
        "check": {
            "assesses": ["c2"],
            "question": "What do we call the answer once the clock runs out?",
            "options": ["Fresh", "Cached", "A stale answer", "Empty"],
            "explanation": "The clock ran out.",
            "answer": 2,
            "distractor_for": ["Confuses stale with fresh.", "Confuses stale with cached.", None, "Confuses stale with empty."],
        },
        "teachback": {"prompt": "Explain it to a friend."},
        "next": ["What is a TTL?", "When does it end?"],
    }


@pytest.fixture
def v3(monkeypatch):
    monkeypatch.setitem(main.app.dependency_overrides, require_auth, lambda: {"sub": "user"})
    monkeypatch.setattr(main, "CHUNKED", True)
    store = {}

    async def read_lesson(user_id, project_id, topic_id):
        return store.get(topic_id)

    async def write_lesson(user_id, project_id, topic_id, lesson, overwrite=False):
        if topic_id in store and not overwrite:
            return store[topic_id]
        store[topic_id] = lesson
        return lesson

    async def append_chunk(user_id, project_id, topic_id, chunk_id, items, teachback=None, next_=None):
        store[topic_id] = db._with_chunk(store[topic_id], chunk_id, items, teachback, next_)
        return store[topic_id]

    async def course(user_id, project_id):
        return {
            "depth": "standard",
            "topics": [{"id": "t1", "title": "Caching", "body": "Explain a TTL.", "status": "todo"}],
            "taught": [],
            "reviews": {},
            "graphs": {},
        }

    async def project(user_id, project_id):
        return {"id": project_id, "title": "Caching", "goal": "Learn caching", "topics": [{"id": "t1", "title": "Caching"}]}

    async def no_events(user_id, project_id, topic_id, rev):
        return []

    async def empty_knowledge(user_id, limit=200):
        return []

    async def empty_search(user_id, query, limit=8):
        return []

    async def noop(*args, **kwargs):
        return None

    monkeypatch.setattr(db, "read_lesson", read_lesson)
    monkeypatch.setattr(db, "write_lesson", write_lesson)
    monkeypatch.setattr(db, "append_chunk", append_chunk)
    monkeypatch.setattr(db, "course", course)
    monkeypatch.setattr(db, "project", project)
    monkeypatch.setattr(db, "read_lesson_events", no_events)
    monkeypatch.setattr(db, "knowledge_entries", empty_knowledge)
    monkeypatch.setattr(db, "search_knowledge", empty_search)
    monkeypatch.setattr(main, "quiet_graph", noop)
    monkeypatch.setattr(main, "schedule_prefetch", lambda *args, **kwargs: None)
    monkeypatch.setattr(main, "warm_chunk", noop)
    monkeypatch.setattr(main.tts, "synthesize", lambda text: b"")
    return store


def test_bare_string_focus_becomes_a_list():
    from app.main import Scene
    scene = Scene.model_validate({
        "title": "Flow",
        "pattern": "flow",
        "data": {"items": [{"id": "a", "label": "A"}, {"id": "b", "label": "B"}]},
        "beats": [{"say": "A appears.", "reveal": "a", "focus": "a"}],
    })
    assert scene.beats[0].focus == ["a"]
    assert scene.beats[0].reveal == ["a"]


def test_rev_unchanged_by_appended_chunk():
    plan = complete_episode()
    prefix = make_plan()
    assert main.lesson_rev(plan) == main.lesson_rev(prefix)


def test_draft_lesson_stores_v3_plan_and_first_chunk(v3, monkeypatch):
    async def plan_turn(goal, topic, prior=None, depth="standard", knowledge="", episode=False, style="", feedback=""):
        return plan_reply()

    monkeypatch.setattr(main, "plan_turn", plan_turn)
    res = client.post("/api/lessons", json={
        "project_id": 1, "topic_id": "t1", "goal": "Learn caching",
        "topic": {"title": "Caching", "objective": "Explain a TTL.", "known": False},
    })
    assert res.status_code == 200
    body = res.json()
    assert body["teaching_version"] == 3
    assert [item["kind"] for item in body["timeline"]] == ["segment", "check"]
    assert body["chunks"][1]["id"] == "k2"


def test_chunk_route_rejects_unknown_chunk(v3, monkeypatch):
    async def plan_turn(goal, topic, prior=None, depth="standard", knowledge="", episode=False, style="", feedback=""):
        return plan_reply()

    monkeypatch.setattr(main, "plan_turn", plan_turn)
    res = client.post("/api/lessons", json={
        "project_id": 1, "topic_id": "t1", "goal": "Learn caching",
        "topic": {"title": "Caching", "objective": "Explain a TTL.", "known": False},
    })
    rev = main.lesson_rev(v3["t1"])
    res = client.post("/api/projects/1/lessons/t1/chunks/k9", json={"lesson_rev": rev})
    assert res.status_code == 409


def test_chunk_route_returns_stored_chunk_without_model(v3, monkeypatch):
    async def plan_turn(goal, topic, prior=None, depth="standard", knowledge="", episode=False, style="", feedback=""):
        return plan_reply()

    async def boom(*args, **kwargs):
        raise AssertionError("model called")

    monkeypatch.setattr(main, "plan_turn", plan_turn)
    client.post("/api/lessons", json={
        "project_id": 1, "topic_id": "t1", "goal": "Learn caching",
        "topic": {"title": "Caching", "objective": "Explain a TTL.", "known": False},
    })
    rev = main.lesson_rev(v3["t1"])
    monkeypatch.setattr(main, "chunk_turn", boom)
    res = client.post("/api/projects/1/lessons/t1/chunks/k1", json={"lesson_rev": rev})
    assert res.status_code == 200
    assert res.json()["next_chunk"] == "k2"


def test_chunk_route_appends_last_chunk_with_teachback(v3, monkeypatch):
    async def plan_turn(goal, topic, prior=None, depth="standard", knowledge="", episode=False, style="", feedback=""):
        return plan_reply()

    async def chunk_turn(goal, topic, plan, chunk_id, prior=None, depth="standard", knowledge="", style="", feedback=""):
        return chunk_reply()

    monkeypatch.setattr(main, "plan_turn", plan_turn)
    client.post("/api/lessons", json={
        "project_id": 1, "topic_id": "t1", "goal": "Learn caching",
        "topic": {"title": "Caching", "objective": "Explain a TTL.", "known": False},
    })
    rev = main.lesson_rev(v3["t1"])
    monkeypatch.setattr(main, "chunk_turn", chunk_turn)
    res = client.post("/api/projects/1/lessons/t1/chunks/k2", json={"lesson_rev": rev})
    assert res.status_code == 200
    body = res.json()
    assert body["next_chunk"] is None
    assert body["lesson_rev"] == rev
    assert [item["kind"] for item in body["episode"]["timeline"]] == ["segment", "check", "segment", "check", "teachback"]


def test_chunk_failure_keeps_previous_chunks(v3, monkeypatch):
    async def plan_turn(goal, topic, prior=None, depth="standard", knowledge="", episode=False, style="", feedback=""):
        return plan_reply()

    async def bad_chunk(*args, **kwargs):
        return {"segment": {"title": "x"}, "check": {}}

    monkeypatch.setattr(main, "plan_turn", plan_turn)
    client.post("/api/lessons", json={
        "project_id": 1, "topic_id": "t1", "goal": "Learn caching",
        "topic": {"title": "Caching", "objective": "Explain a TTL.", "known": False},
    })
    rev = main.lesson_rev(v3["t1"])
    monkeypatch.setattr(main, "chunk_turn", bad_chunk)
    res = client.post("/api/projects/1/lessons/t1/chunks/k2", json={"lesson_rev": rev})
    assert res.status_code == 502
    got = client.get("/api/projects/1/lessons/t1/episode")
    assert got.json()["next_chunk"] == "k2"


def test_concurrent_chunk_calls_share_one_model_call(v3, monkeypatch):
    async def plan_turn(goal, topic, prior=None, depth="standard", knowledge="", episode=False, style="", feedback=""):
        return plan_reply()

    calls = 0

    async def slow_chunk(goal, topic, plan, chunk_id, prior=None, depth="standard", knowledge="", style="", feedback=""):
        nonlocal calls
        calls += 1
        await asyncio.sleep(0.05)
        return chunk_reply()

    monkeypatch.setattr(main, "plan_turn", plan_turn)
    client.post("/api/lessons", json={
        "project_id": 1, "topic_id": "t1", "goal": "Learn caching",
        "topic": {"title": "Caching", "objective": "Explain a TTL.", "known": False},
    })
    rev = main.lesson_rev(v3["t1"])
    monkeypatch.setattr(main, "chunk_turn", slow_chunk)
    req = main.ChunkRequest(lesson_rev=rev)

    async def both():
        return await asyncio.gather(
            main.get_chunk(1, "t1", "k2", req, user_id="user"),
            main.get_chunk(1, "t1", "k2", req, user_id="user"),
        )

    first, second = asyncio.run(both())
    assert calls == 1
    assert first == second


def short_reply(assesses, prompt, rubric):
    return {"assesses": assesses, "prompt": prompt, "rubric": rubric}


def test_draft_lesson_stores_pretest_and_chunk_one_short(v3, monkeypatch):
    short = short_reply(["c1"], "Explain a TTL in your own words.", ["An answer is trusted until its TTL runs out."])
    reply = {**plan_reply(), "pretest": "How long do you think a saved answer lasts?", "short": short}

    async def plan_turn(goal, topic, prior=None, depth="standard", knowledge="", episode=False, style="", feedback=""):
        return reply

    monkeypatch.setattr(main, "plan_turn", plan_turn)
    res = client.post("/api/lessons", json={
        "project_id": 1, "topic_id": "t1", "goal": "Learn caching",
        "topic": {"title": "Caching", "objective": "Explain a TTL.", "known": False},
    })
    assert res.status_code == 200
    body = res.json()
    assert body["pretest"] == "How long do you think a saved answer lasts?"
    assert [item["kind"] for item in body["timeline"]] == ["segment", "check", "short"]
    assert body["timeline"][2] == {"assesses": ["c1"], "prompt": short["prompt"], "kind": "short", "chunk": "k1"}
    assert "rubric" not in body["timeline"][2]
    assert "pretest" not in main.PLAN_KEYS
    assert main.lesson_rev(v3["t1"]) == main.lesson_rev({**v3["t1"], "pretest": "Different?"})


def test_chunk_route_appends_short_before_teachback(v3, monkeypatch):
    async def plan_turn(goal, topic, prior=None, depth="standard", knowledge="", episode=False, style="", feedback=""):
        return plan_reply()

    short = short_reply(["c2"], "Explain a stale answer in your own words.", ["A stale answer is fetched again."])

    async def chunk_turn(goal, topic, plan, chunk_id, prior=None, depth="standard", knowledge="", style="", feedback=""):
        return {**chunk_reply(), "short": short}

    monkeypatch.setattr(main, "plan_turn", plan_turn)
    client.post("/api/lessons", json={
        "project_id": 1, "topic_id": "t1", "goal": "Learn caching",
        "topic": {"title": "Caching", "objective": "Explain a TTL.", "known": False},
    })
    rev = main.lesson_rev(v3["t1"])
    monkeypatch.setattr(main, "chunk_turn", chunk_turn)
    res = client.post("/api/projects/1/lessons/t1/chunks/k2", json={"lesson_rev": rev})
    assert res.status_code == 200
    body = res.json()
    assert [item["kind"] for item in body["episode"]["timeline"]] == [
        "segment", "check", "segment", "check", "short", "teachback"]
    assert body["episode"]["timeline"][4] == {"assesses": ["c2"], "prompt": short["prompt"], "kind": "short", "chunk": "k2"}
    assert "rubric" not in body["episode"]["timeline"][4]
    assert body["lesson_rev"] == rev


def test_plan_rejects_a_chunk_teaching_two_concepts():
    plan = make_plan()
    plan["chunks"][0]["teaches"] = ["c1", "c2"]
    with pytest.raises(ValueError, match="expected one"):
        episode.check_plan(plan)


def test_plan_depth_chunk_count():
    plan = make_plan()
    assert episode.check_chunk_count(plan, "standard") is plan
    with pytest.raises(ValueError, match="in_depth depth needs 4 to 8 chunks"):
        episode.check_chunk_count(plan, "in_depth")


def test_check_rejects_misaligned_distractor():
    from pydantic import ValidationError

    with pytest.raises(ValidationError, match="distractor_for must be null"):
        main.TimelineCheck.model_validate({
            "kind": "check", "assesses": ["c1"], "question": "Q?",
            "options": ["a", "b", "c", "d"], "explanation": "E", "answer": 1,
            "distractor_for": ["a", "b", "c", "d"],
        })


def test_plan_rejects_prior_not_supplied():
    plan = plan_reply()
    plan["prior"] = ["invented-topic"]
    with pytest.raises(ValueError, match="prior names unknown topics"):
        main._plan_draft(plan, "standard", allowed_prior=[])


def test_chunk_prompt_includes_plan_and_written_history():
    from agent import graph as agent_graph

    plan = {
        "objective": "Explain expiry.",
        "misconception": "Caches keep answers forever.",
        "concepts": [{"id": "c1"}],
        "prior": [],
        "chunks": [{"id": "k1"}, {"id": "k2"}],
        "written": [{
            "kind": "segment", "title": "Saved answers", "prose": "A resolver keeps an answer.",
            "scene": {"beats": [{"say": "A resolver asks upstream."}]},
        }, {"kind": "check", "question": "What limits a saved answer?"}],
    }
    sent = agent_graph._chunk_messages(
        "goal", {"title": "Caching", "objective": "Explain TTL."}, plan, "k2"
    )[-1][1]
    assert "Explain expiry." in sent
    assert "Caches keep answers forever." in sent
    assert "A resolver asks upstream." in sent
    assert "What limits a saved answer?" in sent


def test_plan_retry_feeds_validation_error_back(v3, monkeypatch):
    seen = []
    replies = [
        {**plan_reply(), "chunks": []},
        plan_reply(),
    ]

    async def plan_turn(goal, topic, prior=None, depth="standard", knowledge="",
                        episode=False, style="", feedback=""):
        seen.append(feedback)
        return replies[len(seen) - 1]

    monkeypatch.setattr(main, "plan_turn", plan_turn)
    res = client.post("/api/lessons", json={
        "project_id": 1, "topic_id": "t1", "goal": "Learn caching",
        "topic": {"title": "Caching", "objective": "Explain a TTL.", "known": False},
    })
    assert res.status_code == 200
    assert seen[0] == ""
    assert "ValueError" in seen[1]


def test_mentions_later_uses_word_boundaries():
    concepts = {
        "c1": {"id": "c1", "name": "set"},
        "c2": {"id": "c2", "name": "offset"},
    }
    introduced = {"c2": 0, "c1": 1}
    assert episode.mentions_later("the offset grows", concepts, introduced, 0) == []
    assert [c["id"] for c in episode.mentions_later("use a set here", concepts, introduced, 0)] == ["c1"]
