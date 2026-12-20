import asyncio
import json
import time

import pytest
from fastapi.testclient import TestClient

from app import db, episode, live, live_lesson, main
from app.auth import require_auth

app = main.app
client = TestClient(app)


def chunk(content=None, tool_calls=None):
    delta = {}
    if content:
        delta["content"] = content
    if tool_calls:
        delta["tool_calls"] = tool_calls
    return {"choices": [{"delta": delta}]}


def fragment(index, args, id=None, name=None):
    function = {"arguments": args}
    if name:
        function["name"] = name
    return {"index": index, **({"id": id} if id else {}), "function": function}


def run(events):
    async def collect():
        return [event async for event in events]

    return asyncio.run(collect())


def read_sse(text):
    frames = text.split("\n\n")
    assert frames[-1] == ""
    assert all(frame.startswith("data: ") for frame in frames[:-1])
    return [json.loads(frame.removeprefix("data: ")) for frame in frames[:-1]]


def episode_scene(*says):
    return {
        "title": "A concept pattern",
        "pattern": "flow",
        "data": {"items": [{"id": "ask", "label": "Ask"}, {"id": "keep", "label": "Keep"}]},
        "beats": [{"say": say} for say in says],
    }


def episode_check(assesses, question, answer, **overrides):
    return {
        "kind": "check",
        "assesses": assesses,
        "question": question,
        "options": ["It is kept", "It is dropped", "It is copied", "It is renamed"],
        "explanation": "A saved answer is only trusted for a while.",
        "answer": answer,
        "distractor_for": ["Thinks caches are forever", None, "Confuses copy and cache", "Confuses names"],
        **overrides,
    }


def episode_lesson():
    return {
        "teaching_version": 2,
        "objective": "Predict when a cached answer is dropped.",
        "misconception": "A cache keeps answers forever.",
        "concepts": [
            {"id": "c1", "name": "TTL", "aliases": ["time to live"], "plain": "How long an answer is trusted.",
             "analogy_seed": "A milk carton date.", "must_say": "An answer is trusted until its TTL runs out."},
            {"id": "c2", "name": "stale", "plain": "Past its trusted time.",
             "analogy_seed": "Old bread.", "must_say": "A stale answer is fetched again."},
        ],
        "prior": ["step-1"],
        "timeline": [
            {"kind": "segment", "title": "Saved answers", "prose": "A resolver saves answers.", "teaches": ["c1"],
             "uses": ["step-1"], "scene": episode_scene("A resolver saves an answer.", "Each has a TTL.")},
            episode_check(["c1"], "What limits how long a saved answer is used?", 1),
            {"kind": "segment", "title": "Going stale", "prose": "Old answers go stale.", "teaches": ["c2"],
             "uses": ["c1"], "scene": episode_scene("When the TTL ends the answer is stale.")},
            episode_check(["c2"], "What happens after the time runs out?", 1),
            {"kind": "teachback", "prompt": "Explain it to a friend."},
        ],
        "next": ["What sets the TTL?", "Can a TTL be zero?"],
    }


def leaky_chunked_lesson():
    return {
        "teaching_version": 3,
        "pretest": "How long do you think a saved answer lasts?",
        "objective": "Predict when a cached answer is dropped.",
        "misconception": "A cache keeps answers forever.",
        "concepts": [
            {"id": "c1", "name": "TTL", "aliases": ["time to live"], "plain": "How long an answer is trusted.",
             "analogy_seed": "A milk carton date.", "must_say": "An answer is trusted until its TTL runs out."},
            {"id": "c2", "name": "stale", "plain": "Past its trusted time.",
             "analogy_seed": "Old bread.", "must_say": "A stale answer is fetched again."},
        ],
        "prior": ["step-1"],
        "chunks": [
            {"id": "k1", "title": "A cached answer", "teaches": ["c1"], "assesses": ["c1"]},
            {"id": "k2", "title": "When it expires", "teaches": ["c2"], "assesses": ["c2"]},
        ],
        "timeline": [
            {"kind": "segment", "chunk": "k1", "title": "Saved answers", "prose": "A resolver saves answers.",
             "teaches": ["c1"], "uses": ["step-1"],
             "scene": episode_scene("A resolver saves an answer.", "Each has a TTL.")},
            {**episode_check(["c1"], "What limits how long a saved answer is used?", 1), "chunk": "k1",
             "explanation": "EXPLANATION-MARKER",
             "distractor_for": ["DISTRACTOR-MARKER", None, "THIRD-DISTRACTOR", "FOURTH-DISTRACTOR"]},
            {"kind": "short", "chunk": "k1", "assesses": ["c1"], "prompt": "Explain a TTL in your own words.",
             "rubric": ["RUBRIC-MARKER"]},
            {"kind": "segment", "chunk": "k2", "title": "Going stale",
             "prose": "FUTURE-PROSE-MARKER old answers go stale.", "teaches": ["c2"], "uses": ["c1"],
             "scene": episode_scene("FUTURE-SCENE-MARKER when the TTL ends the answer is stale.")},
            {**episode_check(["c2"], "What happens after the time runs out?", 1), "chunk": "k2",
             "explanation": "SECOND-EXPLANATION-MARKER"},
            {"kind": "short", "chunk": "k2", "assesses": ["c2"], "prompt": "Explain what a stale answer is.",
             "rubric": ["SECOND-RUBRIC-MARKER"]},
            {"kind": "teachback", "prompt": "Explain it to a friend."},
        ],
        "next": ["What sets the TTL?", "Can a TTL be zero?"],
    }


def segment_done(index):
    return {"type": "segment_done", "payload": {"index": index}}


def check_answered(index, choice, confidence="certain"):
    return {"type": "check_answered", "payload": {"index": index, "choice": choice, "confidence": confidence}}


def short_answered(index, correct=True):
    return {"type": "short_answered", "payload": {"index": index, "correct": correct}}


@pytest.fixture
def signed_in(monkeypatch):
    monkeypatch.setitem(app.dependency_overrides, require_auth, lambda: {"sub": "user"})


@pytest.fixture
def live_state(signed_in, monkeypatch):
    state = {
        "lessons": {},
        "events": [],
        "live": {},
        "appends": [],
        "project": {
            "id": "1",
            "title": "DNS",
            "goal": "Learn DNS",
            "topics": [
                {"id": "step-1", "title": "Names to numbers", "body": "Explain how names become numbers.",
                 "status": "done", "requires": [], "sources": []},
                {"id": "step-2", "title": "Caching and TTLs", "body": "Explain TTLs.",
                 "status": "current", "requires": ["step-1"], "sources": []},
            ],
        },
    }

    async def read_lesson(user_id, project_id, topic_id):
        return state["lessons"].get((user_id, project_id, topic_id))

    async def read_lesson_events(user_id, project_id, topic_id, rev):
        return list(state["events"])

    async def read_live_lesson(user_id, project_id, topic_id, rev):
        row = state["live"].get((user_id, project_id, topic_id, rev))
        if row is None:
            return None
        return {
            "messages": list(row["messages"]),
            "board": row["board"],
            "board_summary": row["board_summary"],
            "version": row["version"],
        }

    async def save_live_board(user_id, project_id, topic_id, rev, board, summary, version):
        key = (user_id, project_id, topic_id, rev)
        row = state["live"].get(key) or {"messages": [], "board": None, "board_summary": "", "version": 0}
        if row["version"] != version:
            return None
        new_version = version + 1
        state["live"][key] = {**row, "board": board, "board_summary": summary, "version": new_version}
        return new_version

    async def append_live_messages(user_id, project_id, topic_id, rev, messages):
        key = (user_id, project_id, topic_id, rev)
        row = state["live"].get(key) or {"messages": [], "board": None, "board_summary": "", "version": 0}
        row["messages"] = [*row["messages"], *messages]
        state["live"][key] = row
        state["appends"].append((user_id, project_id, topic_id, rev, messages))

    async def project(user_id, project_id):
        return state["project"] if (user_id, project_id) == ("user", 1) else None

    async def course(user_id, project_id):
        if (user_id, project_id) != ("user", 1):
            return None
        return {
            "topics": state["project"]["topics"],
            "graphs": {},
            "taught": ["step-1"],
            "depth": "standard",
            "reviews": {},
        }

    async def knowledge_entries(user_id, limit=200):
        return [{"id": 1, "kind": "note", "text": "KNOWLEDGE-MARKER", "summary": "", "source_label": ""}]

    async def search_knowledge(user_id, query, limit=8):
        return []

    async def read_style(user_id):
        return {"global": {"visual": {"a": 10.0, "b": 2.0, "ts": time.time()}}, "topics": {}}

    for name, fake in {
        "read_lesson": read_lesson,
        "read_lesson_events": read_lesson_events,
        "read_live_lesson": read_live_lesson,
        "save_live_board": save_live_board,
        "append_live_messages": append_live_messages,
        "project": project,
        "course": course,
        "knowledge_entries": knowledge_entries,
        "search_knowledge": search_knowledge,
        "read_style": read_style,
    }.items():
        monkeypatch.setattr(db, name, fake, raising=False)
    return state


def install(state, stored=None, topic_id="step-2"):
    stored = stored or episode_lesson()
    state["lessons"][("user", 1, topic_id)] = stored
    return main.lesson_rev(stored)


def serve_chunks(monkeypatch, *steps, error=None):
    payloads = []

    async def chunks(payload):
        payloads.append(json.loads(json.dumps(payload)))
        if len(payloads) > len(steps):
            yield chunk("Ready?")
            return
        for item in steps[len(payloads) - 1]:
            yield item
        if error is not None:
            raise error

    monkeypatch.setattr(live, "fireworks_chunks", lambda client, key: chunks)
    monkeypatch.setenv("FIREWORKS_API_KEY", "test")
    return payloads


def post_turn(rev, action="ask", message="", board="", topic_id="step-2", project_id=1):
    return client.post(
        f"/api/projects/{project_id}/lessons/{topic_id}/live/turn",
        json={"lesson_rev": rev, "action": action, "message": message, "board": board},
    )


def system_text(payloads, index=0):
    return payloads[index]["messages"][0]["content"]


def test_turn_events_inserts_context_between_prompt_and_board_and_keeps_the_default():
    payloads = []

    async def chunks(payload):
        payloads.append(payload)
        yield chunk("Done.")

    run(live.turn_events([{"role": "user", "content": "hi"}], "sun at 10,10", chunks, "m"))
    assert payloads[0]["messages"][0]["content"] == (
        live.SYSTEM_PROMPT + "\n\nOn the board now:\nsun at 10,10"
    )
    payloads.clear()
    run(live.turn_events([{"role": "user", "content": "hi"}], "", chunks, "m", context="CONTEXT-MARKER"))
    assert payloads[0]["messages"][0]["content"] == (
        live.SYSTEM_PROMPT + "\n\nCONTEXT-MARKER\n\nOn the board now:\n(empty)"
    )


def test_context_contains_current_segment_statuses_and_tutor_grounding():
    stored = episode_lesson()
    public = main.Lesson.model_validate(stored).public()
    session = episode.fold(stored, [])
    context = live_lesson.build_context(
        goal="Learn DNS",
        topic={"title": "Caching and TTLs", "objective": "Explain TTLs.", "known": False},
        lesson=public,
        session=session,
        action="start",
        prior=[{"title": "Names to numbers", "objective": "Explain how names become numbers.", "state": "solid"}],
        knowledge="KNOWLEDGE-MARKER",
        style="STYLE-MARKER",
    )
    assert "Saved answers" in context
    assert "A resolver saves an answer." in context
    assert "Each has a TTL." in context
    assert "Going stale" not in context
    assert "TTL (c1): status unseen" in context
    assert "stale (c2): status unseen" in context
    assert "Open detour: none" in context
    assert "Predict when a cached answer is dropped." in context
    assert "A cache keeps answers forever." in context
    assert "How long an answer is trusted." in context
    assert "Names to numbers" in context
    assert "KNOWLEDGE-MARKER" in context
    assert "STYLE-MARKER" in context
    assert "answer briefly, then return" in context
    assert "Never claim the learner has mastered anything" in context
    assert "Never reveal a check answer" in context
    assert "End the turn with one brief question." in context

    taught = episode.fold(stored, [segment_done(0)])
    context = live_lesson.build_context(
        goal="Learn DNS",
        topic={"title": "Caching and TTLs", "objective": "Explain TTLs.", "known": False},
        lesson=public,
        session=taught,
        action="ask",
    )
    assert "TTL (c1): status taught" in context
    assert "What limits how long a saved answer is used?" in context


def test_context_keeps_beat_narration_but_drops_the_static_scene_figure():
    stored = episode_lesson()
    stored["timeline"][0]["scene"]["beats"][0]["reveal"] = ["ask"]
    stored["timeline"][0]["scene"]["beats"][1]["focus"] = ["keep"]
    public = main.Lesson.model_validate(stored).public()
    context = live_lesson.build_context(
        goal="Learn DNS",
        topic={"title": "Caching and TTLs", "objective": "Explain TTLs.", "known": False},
        lesson=public,
        session=episode.fold(stored, []),
        action="start",
    )
    assert "A resolver saves an answer." in context
    assert "Each has a TTL." in context
    for figure in ('"scene"', '"pattern"', "A concept pattern", '"reveal"', '"focus"', '"ask"', '"keep"'):
        assert figure not in context
    assert public["timeline"][0]["scene"]["beats"][0]["reveal"] == ["ask"]


def test_context_never_leaks_answers_explanations_distractors_rubrics_or_future_segments():
    stored = leaky_chunked_lesson()
    public = main.Lesson.model_validate(stored).public()
    topic = {"title": "Caching and TTLs", "objective": "Explain TTLs.", "known": False}

    def context_for(events, action="start"):
        return live_lesson.build_context(
            goal="Learn DNS", topic=topic, lesson=public, session=episode.fold(stored, events), action=action
        )

    first = context_for([])
    assert "Saved answers" in first
    for secret in (
        "EXPLANATION-MARKER", "DISTRACTOR-MARKER", "THIRD-DISTRACTOR", "RUBRIC-MARKER",
        "FUTURE-PROSE-MARKER", "FUTURE-SCENE-MARKER", "SECOND-EXPLANATION-MARKER",
        "SECOND-RUBRIC-MARKER", "Going stale",
    ):
        assert secret not in first
    for field in ('"answer":', '"explanation":', '"distractor_for":', '"rubric":'):
        assert field not in first

    at_check = context_for([segment_done(0)], action="ask")
    assert "What limits how long a saved answer is used?" in at_check
    assert "EXPLANATION-MARKER" not in at_check
    assert "DISTRACTOR-MARKER" not in at_check
    assert '"answer":' not in at_check
    assert "FUTURE-PROSE-MARKER" not in at_check
    assert "FUTURE-SCENE-MARKER" not in at_check

    at_short = context_for([segment_done(0), check_answered(1, 1)], action="ask")
    assert "Explain a TTL in your own words." in at_short
    assert "RUBRIC-MARKER" not in at_short
    assert '"rubric":' not in at_short
    assert "FUTURE-PROSE-MARKER" not in at_short

    at_second = context_for([segment_done(0), check_answered(1, 1), short_answered(2)])
    assert "FUTURE-PROSE-MARKER" in at_second
    assert "RUBRIC-MARKER" not in at_second
    assert "SECOND-RUBRIC-MARKER" not in at_second


def test_reteach_context_names_the_detour_concept_and_rule():
    stored = episode_lesson()
    public = main.Lesson.model_validate(stored).public()
    session = episode.fold(stored, [segment_done(0), check_answered(1, 0)])
    assert session["detour"] == {"concept": "c1", "rung": 1, "return_to": {"index": 1, "beat": 0}}
    context = live_lesson.build_context(
        goal="Learn DNS",
        topic={"title": "Caching and TTLs", "objective": "Explain TTLs.", "known": False},
        lesson=public,
        session=session,
        action="reteach",
    )
    assert "TTL (c1): status shaky, misconception yes, rung 0" in context
    assert "Open detour: TTL (c1), rung 1, return to item 1 beat 0" in context
    assert "What limits how long a saved answer is used?" in context
    assert '"answer":' not in context
    assert "A saved answer is only trusted for a while." not in context
    assert "Reteach the detour concept on the same board with a different example" in context
    assert "Do not advance the lesson" in context
    instruction = live_lesson.turn_instruction("reteach", public, session)
    assert "Reteach TTL" in instruction
    assert "different example" in instruction
    assert "Start now" in live_lesson.turn_instruction("start", public, episode.fold(stored, []))


def tool_call_message(call_id, content=""):
    return {
        "role": "assistant",
        "content": content,
        "tool_calls": [
            {
                "id": call_id,
                "type": "function",
                "function": {"name": "highlight", "arguments": json.dumps({"id": "s"})},
            }
        ],
    }


def test_history_window_never_starts_on_a_tool_message_or_splits_tool_calls():
    messages = [
        {"role": "user", "content": "u0"},
        tool_call_message("t_pre"),
        {"role": "tool", "tool_call_id": "t_pre", "content": "ok"},
    ]
    for i in range(13):
        messages += [
            tool_call_message(f"t{i}"),
            {"role": "tool", "tool_call_id": f"t{i}", "content": "ok"},
            {"role": "assistant", "content": f"a{i}"},
        ]
    assert len(messages) == 42
    assert messages[len(messages) - 40]["role"] == "tool"
    for limit in range(1, len(messages) + 1):
        window = live_lesson.history_window(messages, limit=limit)
        assert window == messages[len(messages) - len(window):]
        if window:
            assert window[0]["role"] != "tool"
        for index, message in enumerate(window):
            if message.get("tool_calls"):
                original = messages.index(message)
                following = messages[original + 1:original + 1 + len(message["tool_calls"])]
                assert all(reply["role"] == "tool" for reply in following)
                assert all(reply in window for reply in following)
    window = live_lesson.history_window(messages)
    assert len(window) == 39
    assert window[0] == tool_call_message("t0")
    assert window[1] == {"role": "tool", "tool_call_id": "t0", "content": "ok"}
    assert live_lesson.history_window([{"role": "tool", "tool_call_id": "x", "content": "ok"}]) == []


def test_live_routes_require_auth():
    for method, path, body in [
        ("GET", "/api/projects/1/lessons/step-2/live", None),
        ("PUT", "/api/projects/1/lessons/step-2/live/board",
         {"lesson_rev": "x", "version": 0, "board": {}, "summary": ""}),
        ("POST", "/api/projects/1/lessons/step-2/live/turn", {"lesson_rev": "x", "action": "start"}),
    ]:
        res = client.request(method, path, json=body)
        assert res.status_code in (401, 403)


def test_get_live_returns_empty_defaults_then_saved_state(live_state):
    rev = install(live_state)
    res = client.get("/api/projects/1/lessons/step-2/live")
    assert res.status_code == 200
    assert res.headers["cache-control"] == "no-store"
    assert res.json() == {"lesson_rev": rev, "messages": [], "board": None, "version": 0}

    saved = client.put(
        "/api/projects/1/lessons/step-2/live/board",
        json={"lesson_rev": rev, "version": 0, "board": {"shapes": [{"id": "s1"}]}, "summary": "one shape"},
    )
    assert saved.status_code == 200
    assert saved.json() == {"version": 1}
    res = client.get("/api/projects/1/lessons/step-2/live").json()
    assert res == {
        "lesson_rev": rev,
        "messages": [],
        "board": {"shapes": [{"id": "s1"}]},
        "version": 1,
    }


def test_board_save_rejects_stale_version_stale_rev_oversized_and_long_summary(live_state):
    rev = install(live_state)
    path = "/api/projects/1/lessons/step-2/live/board"
    assert client.put(path, json={"lesson_rev": rev, "version": 0, "board": {"a": 1}, "summary": ""}).status_code == 200
    stale = client.put(path, json={"lesson_rev": rev, "version": 0, "board": {"a": 2}, "summary": ""})
    assert stale.status_code == 409
    assert client.put(path, json={"lesson_rev": rev, "version": 1, "board": {"a": 2}, "summary": "x"}).json() == {"version": 2}
    assert client.put(path, json={"lesson_rev": rev, "version": 1, "board": {"a": 3}, "summary": ""}).status_code == 409

    stale_rev = client.put(path, json={"lesson_rev": "0" * 40, "version": 2, "board": {}, "summary": ""})
    assert stale_rev.status_code == 409
    assert stale_rev.json()["detail"]["lesson_rev"] == rev

    big = client.put(path, json={"lesson_rev": rev, "version": 2, "board": {"blob": "x" * 2_000_001}, "summary": ""})
    assert big.status_code == 413
    assert client.put(path, json={"lesson_rev": rev, "version": 2, "board": {}, "summary": "x" * 20_001}).status_code == 422
    assert client.get("/api/projects/1/lessons/step-2/live").json()["version"] == 2

    live_state["lessons"][("user", 1, "step-2")] = {**episode_lesson(), "objective": "A new objective entirely."}
    new_rev = main.lesson_rev(live_state["lessons"][("user", 1, "step-2")])
    assert new_rev != rev
    assert client.get("/api/projects/1/lessons/step-2/live").json() == {
        "lesson_rev": new_rev, "messages": [], "board": None, "version": 0,
    }


def test_live_routes_404_for_another_users_project(live_state, monkeypatch):
    rev = install(live_state)
    monkeypatch.setitem(app.dependency_overrides, require_auth, lambda: {"sub": "other"})
    assert client.get("/api/projects/1/lessons/step-2/live").status_code == 404
    assert client.put(
        "/api/projects/1/lessons/step-2/live/board",
        json={"lesson_rev": rev, "version": 0, "board": {}, "summary": ""},
    ).status_code == 404
    assert post_turn(rev, action="start").status_code == 404

    monkeypatch.setitem(app.dependency_overrides, require_auth, lambda: {"sub": "user"})
    assert client.get("/api/projects/2/lessons/step-2/live").status_code == 404
    assert post_turn(rev, action="start", project_id=2).status_code == 404


def test_start_turn_sends_instruction_and_context_but_persists_only_assistant_messages(live_state, monkeypatch):
    rev = install(live_state)
    payloads = serve_chunks(
        monkeypatch,
        [chunk("Look at "), chunk("the TTL."),
         chunk(tool_calls=[fragment(0, '{"id":"s"}', id="t1", name="highlight")])],
        [chunk("What limits it?")],
    )
    res = post_turn(rev, action="start", board="board listing text")
    assert res.status_code == 200
    assert res.headers["content-type"].startswith("text/event-stream")
    assert res.headers["cache-control"] == "no-store"
    events = read_sse(res.text)
    assert [event["type"] for event in events] == ["text", "text", "tool_call", "text", "done"]
    done = events[-1]
    assert done["model"] == live.model_name()
    assert done["first_token_ms"] <= done["total_ms"]
    assert done["messages"] == [
        tool_call_message("t1", "Look at the TTL."),
        {"role": "tool", "tool_call_id": "t1", "content": "ok"},
        {"role": "assistant", "content": "What limits it?"},
    ]

    system = system_text(payloads)
    assert system.startswith(live.SYSTEM_PROMPT)
    assert "Saved answers" in system
    assert "TTL (c1): status unseen" in system
    assert "KNOWLEDGE-MARKER" in system
    assert "Prefer diagrams, whiteboard visuals, or visual analogies first." in system
    assert "board listing text" in system
    assert system.index("Lesson context") > len(live.SYSTEM_PROMPT)
    assert system.index("On the board now:") > system.index("Lesson context")
    instruction = payloads[0]["messages"][-1]
    assert instruction["role"] == "user"
    assert "Start now" in instruction["content"]
    assert "Saved answers" in instruction["content"]
    assert payloads[0]["messages"][1:-1] == []
    assert "add_note" in [tool["function"]["name"] for tool in payloads[0]["tools"]]
    assert "add_note" in system

    key = ("user", 1, "step-2", rev)
    stored = live_state["live"][key]["messages"]
    assert stored == done["messages"]
    assert all(message["role"] != "user" for message in stored)
    assert "Start now" not in json.dumps(stored)
    assert live_state["appends"] == [("user", 1, "step-2", rev, done["messages"])]
    assert client.get("/api/projects/1/lessons/step-2/live").json()["messages"] == stored

    payloads = serve_chunks(monkeypatch, [chunk("Next answer.")])
    assert post_turn(rev, action="ask", message="Why is it dropped?").status_code == 200
    assert payloads[0]["messages"][1:-1] == done["messages"]
    assert payloads[0]["messages"][-1] == {"role": "user", "content": "Why is it dropped?"}


def test_ask_turn_persists_the_learner_message_and_done_messages(live_state, monkeypatch):
    rev = install(live_state)
    payloads = serve_chunks(monkeypatch, [chunk("Because its TTL ran out.")])
    res = post_turn(rev, action="ask", message="  Why is it stale?  ", board="board text")
    assert res.status_code == 200
    events = read_sse(res.text)
    assert [event["type"] for event in events] == ["text", "done"]
    done = events[-1]
    assert payloads[0]["messages"][-1] == {"role": "user", "content": "Why is it stale?"}
    stored = live_state["live"][("user", 1, "step-2", rev)]["messages"]
    assert stored == [
        {"role": "user", "content": "Why is it stale?"},
        {"role": "assistant", "content": "Because its TTL ran out."},
    ]
    assert live_state["appends"][-1][4] == stored
    assert done["messages"] == [{"role": "assistant", "content": "Because its TTL ran out."}]
    assert post_turn(rev, action="ask", message="   ").status_code == 422
    assert post_turn(rev, action="ask", message="x" * 4001).status_code == 422


def test_turn_rejects_stale_lesson_rev_and_reteach_without_a_detour(live_state, monkeypatch):
    rev = install(live_state)
    serve_chunks(monkeypatch, [chunk("Ready?")])
    stale = post_turn("0" * 40, action="start")
    assert stale.status_code == 409
    assert stale.json()["detail"]["lesson_rev"] == rev
    assert post_turn("0" * 40, action="ask", message="hi").status_code == 409
    assert post_turn(rev, action="reteach").status_code == 400
    assert live_state["live"] == {}


def test_reteach_turn_uses_the_open_detour_and_does_not_persist_its_instruction(live_state, monkeypatch):
    rev = install(live_state)
    live_state["events"].extend([segment_done(0), check_answered(1, 0)])
    payloads = serve_chunks(monkeypatch, [chunk("Think of a milk carton date.")])
    res = post_turn(rev, action="reteach")
    assert res.status_code == 200
    events = read_sse(res.text)
    assert [event["type"] for event in events] == ["text", "done"]
    system = system_text(payloads)
    assert "Open detour: TTL (c1), rung 1, return to item 1 beat 0" in system
    assert "TTL (c1): status shaky, misconception yes" in system
    assert "Reteach the detour concept on the same board with a different example" in system
    assert "EXPLANATION" not in system and '"answer":' not in system
    instruction = payloads[0]["messages"][-1]
    assert instruction["role"] == "user"
    assert "Reteach TTL" in instruction["content"]
    stored = live_state["live"][("user", 1, "step-2", rev)]["messages"]
    assert stored == [{"role": "assistant", "content": "Think of a milk carton date."}]
    assert "Reteach" not in json.dumps(stored)


def test_turn_route_never_leaks_secrets_into_the_model_context(live_state, monkeypatch):
    rev = install(live_state, leaky_chunked_lesson())
    payloads = serve_chunks(monkeypatch, [chunk("Ready?")])
    assert post_turn(rev, action="start").status_code == 200
    system = system_text(payloads)
    assert "Saved answers" in system
    for secret in (
        "EXPLANATION-MARKER", "DISTRACTOR-MARKER", "RUBRIC-MARKER", "FUTURE-PROSE-MARKER",
        "FUTURE-SCENE-MARKER", "SECOND-EXPLANATION-MARKER", "SECOND-RUBRIC-MARKER",
    ):
        assert secret not in system
    for field in ('"answer":', '"explanation":', '"distractor_for":', '"rubric":'):
        assert field not in system

    live_state["events"].extend([segment_done(0)])
    payloads = serve_chunks(monkeypatch, [chunk("Answer.")])
    assert post_turn(rev, action="ask", message="What is this asking?").status_code == 200
    system = system_text(payloads)
    assert "What limits how long a saved answer is used?" in system
    assert "EXPLANATION-MARKER" not in system
    assert "DISTRACTOR-MARKER" not in system
    assert '"answer":' not in system


def test_turn_sends_a_windowed_history_that_never_starts_on_a_tool_message(live_state, monkeypatch):
    rev = install(live_state)
    history = [
        {"role": "user", "content": "u0"},
        tool_call_message("t_pre"),
        {"role": "tool", "tool_call_id": "t_pre", "content": "ok"},
    ]
    for i in range(13):
        history += [
            tool_call_message(f"t{i}"),
            {"role": "tool", "tool_call_id": f"t{i}", "content": "ok"},
            {"role": "assistant", "content": f"a{i}"},
        ]
    live_state["live"][("user", 1, "step-2", rev)] = {
        "messages": history, "board": None, "board_summary": "", "version": 0,
    }
    payloads = serve_chunks(monkeypatch, [chunk("Fresh reply.")])
    assert post_turn(rev, action="ask", message="new question").status_code == 200
    sent = payloads[0]["messages"]
    assert sent[0]["role"] == "system"
    assert sent[-1] == {"role": "user", "content": "new question"}
    sent_history = sent[1:-1]
    assert len(sent_history) == 39
    assert sent_history[0] == tool_call_message("t0")
    assert sent_history[1] == {"role": "tool", "tool_call_id": "t0", "content": "ok"}
    assert sent_history[0]["role"] != "tool"
    assert not any(
        message["role"] == "tool" and message["tool_call_id"] == "t_pre" for message in sent_history
    )
    for index, message in enumerate(sent_history):
        if message.get("tool_calls"):
            assert sent_history[index + 1]["role"] == "tool"


def test_aborted_or_unconfigured_turn_persists_nothing(live_state, monkeypatch):
    rev = install(live_state)
    serve_chunks(monkeypatch, [chunk("Hel")], error=RuntimeError("Fireworks returned 500"))
    res = post_turn(rev, action="ask", message="hi")
    assert res.status_code == 200
    events = read_sse(res.text)
    assert events == [{"type": "text", "delta": "Hel"}, {"type": "error", "message": "Fireworks returned 500"}]
    assert live_state["appends"] == []
    assert live_state["live"] == {}

    monkeypatch.delenv("FIREWORKS_API_KEY", raising=False)
    res = post_turn(rev, action="ask", message="hi")
    assert read_sse(res.text) == [{"type": "error", "message": "FIREWORKS_API_KEY is not set"}]
    assert live_state["appends"] == []
    assert live_state["live"] == {}
