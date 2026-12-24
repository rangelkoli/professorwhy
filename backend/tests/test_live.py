import asyncio
import json

from fastapi.testclient import TestClient

from app import live
from app.main import app, chat_owner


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


def test_accumulator_joins_fragments_and_closes_each_call_when_the_next_starts():
    calls = live.ToolCalls()
    assert calls.feed([fragment(0, '{"id":"sun",', id="a", name="draw_shape")]) == []
    assert calls.feed([fragment(0, '"x":1}')]) == []
    assert calls.feed([fragment(1, '{"id"', id="b", name="highlight")]) == [
        {"id": "a", "name": "draw_shape", "args": {"id": "sun", "x": 1}}
    ]
    assert calls.feed([fragment(1, ':"sun"}')]) == []
    assert calls.finish() == [{"id": "b", "name": "highlight", "args": {"id": "sun"}}]
    assert [c["id"] for c in calls.complete] == ["a", "b"]


def test_accumulator_skips_malformed_calls_and_defaults_empty_arguments():
    calls = live.ToolCalls()
    calls.feed([fragment(0, '{"id": ', id="a", name="draw_text"), fragment(1, "", id="b", name="clear_canvas")])
    calls.feed([fragment(2, "[1]", id="c", name="highlight")])
    assert calls.finish() == []
    assert calls.complete == [{"id": "b", "name": "clear_canvas", "args": {}}]


def run(events):
    async def collect():
        return [event async for event in events]

    return asyncio.run(collect())


def test_turn_streams_text_and_tools_then_continues_after_tool_results():
    steps = [
        [chunk("Look at "), chunk("the Sun."), chunk(tool_calls=[fragment(0, '{"id":"s"}', id="t1", name="highlight")])],
        [chunk("Got it?")],
    ]
    payloads = []

    async def chunks(payload):
        payloads.append(json.loads(json.dumps(payload)))
        for item in steps[len(payloads) - 1]:
            yield item

    events = run(live.turn_events([{"role": "user", "content": "hi"}], "sun at 10,10", chunks, "m"))
    assert [e["type"] for e in events] == ["text", "text", "tool_call", "text", "done"]
    assert events[2] == {"type": "tool_call", "id": "t1", "name": "highlight", "args": {"id": "s"}}
    done = events[-1]
    assert done["model"] == "m" and done["first_token_ms"] <= done["total_ms"]
    assert done["messages"] == [
        {
            "role": "assistant",
            "content": "Look at the Sun.",
            "tool_calls": [{"id": "t1", "type": "function", "function": {"name": "highlight", "arguments": '{"id": "s"}'}}],
        },
        {"role": "tool", "tool_call_id": "t1", "content": "ok"},
        {"role": "assistant", "content": "Got it?"},
    ]
    assert "sun at 10,10" in payloads[0]["messages"][0]["content"]
    assert payloads[1]["messages"][-2:] == done["messages"][:2]


def test_turn_stops_after_max_steps_and_reports_stream_errors():
    async def always_tools(payload):
        yield chunk(tool_calls=[fragment(0, "{}", id="t", name="highlight")])

    events = run(live.turn_events([{"role": "user", "content": "hi"}], "", always_tools, "m"))
    assert sum(e["type"] == "tool_call" for e in events) == live.MAX_STEPS
    assert events[-1]["type"] == "done"

    async def broken(payload):
        yield chunk("Hel")
        raise RuntimeError("Fireworks returned 500")

    events = run(live.turn_events([{"role": "user", "content": "hi"}], "", broken, "m"))
    assert events == [{"type": "text", "delta": "Hel"}, {"type": "error", "message": "Live turn failed"}]


def test_route_frames_each_event_as_sse_data(monkeypatch):
    async def fake_events(messages, board, chunks, model):
        assert messages == [{"role": "user", "content": "hi"}]
        yield {"type": "text", "delta": "Hi"}
        yield {"type": "done", "messages": [], "model": model, "first_token_ms": 1, "total_ms": 2}

    monkeypatch.setenv("FIREWORKS_API_KEY", "test")
    monkeypatch.setattr(live, "turn_events", fake_events)
    app.dependency_overrides[chat_owner] = lambda: "user"
    try:
        response = TestClient(app).post("/api/live/turn", json={"messages": [{"role": "user", "content": "hi"}]})
    finally:
        app.dependency_overrides.pop(chat_owner)
    assert response.headers["content-type"].startswith("text/event-stream")
    frames = response.text.split("\n\n")
    assert frames[-1] == ""
    assert [json.loads(f.removeprefix("data: ")) for f in frames[:-1]][0] == {"type": "text", "delta": "Hi"}
    assert all(f.startswith("data: ") for f in frames[:-1])


def test_route_requires_auth():
    assert TestClient(app).post("/api/live/turn", json={"messages": [{"role": "user", "content": "hi"}]}).status_code in (401, 403)


def test_turn_spaces_text_across_step_boundaries():
    steps = [
        [chunk("Here is the list."), chunk(tool_calls=[fragment(0, '{"id":"l"}', id="t1", name="highlight")])],
        [chunk("Now look.")],
    ]

    async def chunks(payload):
        for item in steps.pop(0):
            yield item

    events = run(live.turn_events([{"role": "user", "content": "hi"}], "", chunks, "m"))
    assert "".join(e["delta"] for e in events if e["type"] == "text") == "Here is the list. Now look."


def offered(content):
    return {t["function"]["name"] for t in live.offered_tools([{"role": "user", "content": content}])}


def test_clear_canvas_is_only_offered_when_the_learner_asks_for_a_clean_board():
    assert "clear_canvas" not in offered("Explain bubble sort")
    assert "clear_canvas" not in offered("How do I reset a git branch?")
    assert "clear_canvas" in offered("Clear the board and explain orbits")
    assert "clear_canvas" in offered("let's start over")
    history = [{"role": "user", "content": "wipe it"}, {"role": "assistant", "content": "Done."}, {"role": "user", "content": "now gravity"}]
    assert "clear_canvas" not in {t["function"]["name"] for t in live.offered_tools(history)}


def test_turn_drops_calls_to_tools_it_did_not_offer():
    steps = [[chunk("Fresh start."), chunk(tool_calls=[fragment(0, "{}", id="c", name="clear_canvas")])]]
    payloads = []

    async def chunks(payload):
        payloads.append(payload)
        for item in steps.pop(0) if steps else [chunk("Ready?")]:
            yield item

    events = run(live.turn_events([{"role": "user", "content": "Explain orbits"}], "", chunks, "m"))
    assert not any(e["type"] == "tool_call" for e in events)
    assert "clear_canvas" not in {t["function"]["name"] for t in payloads[0]["tools"]}


def test_live_whiteboard_never_offers_the_lesson_note_tool():
    payloads = []

    async def chunks(payload):
        payloads.append(payload)
        yield {"choices": [{"delta": {"content": "Hi."}}]}

    run(live.turn_events([{"role": "user", "content": "hi"}], "", chunks, "m"))
    assert "add_note" not in [tool["function"]["name"] for tool in payloads[0]["tools"]]


def test_whiteboard_coordinates_are_unbounded_and_pan_to_centers_an_absolute_world_point():
    pan_to = next(tool for tool in live.TOOLS if tool["function"]["name"] == "pan_to")
    assert pan_to["function"]["parameters"]["properties"] == {"x": {"type": "number"}, "y": {"type": "number"}}
    assert pan_to["function"]["parameters"]["required"] == ["x", "y"]
    assert "unbounded world" in live.SYSTEM_PROMPT
    assert "negative coordinates are valid" in live.SYSTEM_PROMPT
    assert "absolute world point (x, y)" in live.SYSTEM_PROMPT
    assert "fixed page 1200" not in live.SYSTEM_PROMPT


def test_turn_streams_pan_to_with_signed_world_coordinates():
    payloads = []

    async def chunks(payload):
        payloads.append(payload)
        yield chunk(tool_calls=[fragment(0, '{"x":-50000,"y":140000}', id="p", name="pan_to")])

    events = run(live.turn_events([{"role": "user", "content": "Continue down the board"}], "", chunks, "m"))
    assert {tool["function"]["name"] for tool in payloads[0]["tools"]} >= {"pan_to"}
    assert {event["type"] for event in events} >= {"tool_call", "done"}
    assert next(event for event in events if event["type"] == "tool_call") == {
        "type": "tool_call",
        "id": "p",
        "name": "pan_to",
        "args": {"x": -50000, "y": 140000},
    }


def test_simulations_are_staged_storyboards():
    tool = next(t for t in live.TOOLS if t["function"]["name"] == "run_simulation")["function"]
    assert tool["parameters"]["properties"]["stages"]["type"] == "array"
    assert "stageProgress" in tool["description"]
    assert "Never call run_simulation again in the same turn" in live.SYSTEM_PROMPT
    assert "show_stage" in {t["function"]["name"] for t in live.TOOLS}
    assert "call show_stage" in live.SYSTEM_PROMPT
    assert "hotspot(x,y,w,h,label)" in live.SIMULATION_API


def test_show_ui_is_offered_and_the_prompt_says_when_to_use_it():
    assert "show_ui" in offered("Compare arrays and linked lists")
    tool = next(t for t in live.TOOLS if t["function"]["name"] == "show_ui")["function"]
    assert tool["parameters"]["required"] == ["id", "ui"]
    assert set(tool["parameters"]["properties"]) == {"id", "ui", "x", "y", "width", "height"}
    assert "show_ui card instead when" in live.SYSTEM_PROMPT
    assert "it is a simulation, whatever the topic" not in live.SYSTEM_PROMPT
