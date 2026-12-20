import asyncio
import json
from types import SimpleNamespace

import pytest

from agent import graph
from app.main import Scene


def make_scene(prefix="", *, complete=False):
    beats = [
        {"say": "The resolver starts with the same example."},
        {"say": "It follows the request to the server."},
        {"say": "The server returns the finished answer."},
    ]
    if complete:
        for beat, item_id in zip(beats, ("input", "server", "answer"), strict=True):
            beat.update({"reveal": [f"{prefix}{item_id}"], "focus": [f"{prefix}{item_id}"]})
    return {
        "title": "A request and its answer",
        "pattern": "flow",
        "data": {
            "items": [
                {"id": f"{prefix}input", "label": "Request", **({"icon": "user"} if complete else {})},
                {"id": f"{prefix}server", "label": "Server", **({"icon": "server"} if complete else {})},
                {"id": f"{prefix}answer", "label": "Answer", **({"icon": "file"} if complete else {})},
            ]
        },
        "beats": beats,
    }


def make_reply(scene):
    return {
        "segment": {
            "kind": "segment",
            "chunk": "k1",
            "title": "A request and its answer",
            "prose": "A request travels to a server and returns with an answer.",
            "teaches": ["c1"],
            "uses": [],
            "scene": scene,
        },
        "check": {"kind": "check"},
        "short": {"kind": "short"},
    }


class ReplyModel:
    def __init__(self, reply):
        self.reply = reply
        self.calls = 0

    def bind(self, **_kwargs):
        return self

    async def ainvoke(self, _messages):
        self.calls += 1
        return SimpleNamespace(content=json.dumps(self.reply))


def asset_result(system_prompt, payload):
    if system_prompt == graph.SCENE_ICON_ASSET_PROMPT:
        choices = {"input": "user", "server": "server", "answer": "file"}
        return {
            "icons": [
                {"id": item["id"], "icon": choices[item["id"].rsplit("_", 1)[-1]]}
                for item in payload["items"]
            ]
        }
    required = payload["required_ids"]
    sentences = payload["sentences"]
    beats = []
    for index, _sentence in enumerate(sentences):
        suffix = ("input", "server", "answer")[index]
        item_id = next(ref for ref in required if ref.rsplit("_", 1)[-1] == suffix)
        beats.append({"reveal": [item_id], "focus": [item_id]})
    return {"beats": beats}


@pytest.mark.parametrize("turn", ["plan", "chunk"])
def test_plan_and_chunk_turn_enrich_visuals_without_changing_narration(monkeypatch, turn):
    original = make_scene()
    transfer = {"kind": "transfer", "label": "Request", "stops": ["Browser", "Router", "Server"]}
    original["beats"][1]["simulation"] = transfer
    monkeypatch.setattr(graph, "_llm", lambda *_args, **_kwargs: ReplyModel(make_reply(original)))

    async def visual_agent(system_prompt, payload):
        return asset_result(system_prompt, payload)

    monkeypatch.setattr(graph, "_visual_asset_agent", visual_agent)

    async def run():
        if turn == "plan":
            return await graph.plan_turn(
                "Explain how a web request works.",
                {"title": "Web requests", "objective": "You will be able to trace a web request."},
            )
        return await graph.chunk_turn(
            "Explain how a web request works.",
            {"title": "Web requests", "objective": "You will be able to trace a web request."},
            {"chunks": [{"id": "k1", "title": "A request", "teaches": ["c1"]}]},
            "k1",
        )

    result = asyncio.run(run())
    scene = result["segment"]["scene"]
    assert [beat["say"] for beat in scene["beats"]] == [beat["say"] for beat in original["beats"]]
    assert [item.get("icon") for item in scene["data"]["items"]] == ["user", "server", "file"]
    assert [beat["focus"] for beat in scene["beats"]] == [["input"], ["server"], ["answer"]]
    assert scene["beats"][1]["simulation"] == transfer
    Scene.model_validate(scene)


@pytest.mark.parametrize("simulation", [
    {"kind": "motion", "seconds": 2.0, "tracks": [{"label": "Ball", "object": "ball", "speed": 1.0, "acceleration": 2.0}]},
    {"kind": "change", "unit": "m", "tracks": [{"label": "Height", "start": 0.0, "end": 4.0}]},
    {"kind": "transfer", "label": "Request", "stops": ["Browser", "Router", "Server"]},
], ids=["motion", "change", "transfer"])
def test_pattern_enrichment_preserves_each_simulation_variant(monkeypatch, simulation):
    scene = make_scene()
    scene["beats"][1]["simulation"] = simulation

    async def visual_agent(system_prompt, payload):
        return asset_result(system_prompt, payload)

    monkeypatch.setattr(graph, "_visual_asset_agent", visual_agent)
    result = asyncio.run(graph.enrich_pattern_scene(scene, "goal", "topic"))
    assert result["beats"][1]["simulation"] == simulation
    Scene.model_validate(result)


@pytest.mark.parametrize("turn", ["plan", "chunk"])
def test_static_scene_keeps_the_board_after_simulation_review(monkeypatch, turn):
    scene = make_scene(complete=True)
    model = ReplyModel(make_reply(scene))
    monkeypatch.setattr(graph, "_llm", lambda *_args, **_kwargs: model)

    calls = []

    async def review(prompt, payload):
        calls.append(prompt)
        return {"simulation": None}

    monkeypatch.setattr(graph, "_visual_asset_agent", review)

    async def run():
        if turn == "plan":
            return await graph.plan_turn("Explain web requests.", {"title": "Web requests", "objective": "Trace a request."})
        return await graph.chunk_turn(
            "Explain web requests.",
            {"title": "Web requests", "objective": "Trace a request."},
            {"chunks": [{"id": "k1", "title": "A request", "teaches": ["c1"]}]},
            "k1",
        )

    result = asyncio.run(run())
    assert result["segment"]["scene"] == scene
    assert calls == [graph.SIMULATION_PROMPT]
    assert model.calls == 1


def test_visual_asset_calls_run_in_parallel_with_a_global_bound(monkeypatch):
    state = {"active": 0, "maximum": 0}

    class DelayedModel:
        def bind(self, **_kwargs):
            return self

        async def ainvoke(self, messages):
            state["active"] += 1
            state["maximum"] = max(state["maximum"], state["active"])
            await asyncio.sleep(0.01)
            system_prompt = messages[0][1]
            payload = json.loads(messages[1][1])
            response = asset_result(system_prompt, payload)
            state["active"] -= 1
            return SimpleNamespace(content=json.dumps(response))

    monkeypatch.setattr(graph, "_llm", lambda *_args, **_kwargs: DelayedModel())

    async def run():
        return await asyncio.gather(*(
            graph.enrich_pattern_scene(make_scene(f"s{index}_"), "goal", "topic")
            for index in range(5)
        ))

    scenes = asyncio.run(run())
    assert 1 < state["maximum"] <= graph.VISUAL_ASSET_CONCURRENCY
    assert all(len(scene["beats"]) == 3 for scene in scenes)
    for scene in scenes:
        Scene.model_validate(scene)


def test_asset_failure_keeps_the_original_scene_and_lesson(monkeypatch):
    original = make_scene()
    reply = make_reply(original)
    monkeypatch.setattr(graph, "_llm", lambda *_args, **_kwargs: ReplyModel(reply))

    async def failed_agent(*_args, **_kwargs):
        raise TimeoutError("asset agent timed out")

    monkeypatch.setattr(graph, "_visual_asset_agent", failed_agent)
    topic = {"title": "Web requests", "objective": "You will be able to trace a web request."}
    result = asyncio.run(graph.plan_turn("Explain web requests.", topic))
    assert result["segment"]["scene"] == original
    assert result["segment"]["prose"] == reply["segment"]["prose"]


def test_choreography_rejects_focus_before_reveal():
    scene = make_scene(complete=True)
    scene["beats"][0]["focus"] = ["answer"]
    refs = graph._pattern_scene_refs(scene)
    required = graph._pattern_scene_required_refs(scene)
    assert graph._scene_needs_choreography(scene, refs, required)


def test_choreography_regenerates_a_scene_revealed_all_at_once():
    scene = make_scene(complete=True)
    scene["beats"][0]["reveal"] = ["input", "server", "answer"]
    refs = graph._pattern_scene_refs(scene)
    required = graph._pattern_scene_required_refs(scene)
    assert graph._scene_needs_choreography(scene, refs, required)


def test_choreography_rejects_more_than_twelve_reveals_per_beat():
    refs = {f"item{index}" for index in range(13)}
    scene = {"beats": [{"say": "Show the completed result."}]}
    result = {"beats": [{"reveal": sorted(refs), "focus": ["item0"]}]}
    assert not graph._merge_beat_assets(scene, refs, refs, result)


def test_visual_agent_timeout_includes_semaphore_queue(monkeypatch):
    monkeypatch.setattr(graph, "VISUAL_ASSET_TIMEOUT_SECONDS", 0.01)
    monkeypatch.setattr(graph, "_visual_asset_semaphore", lambda: asyncio.Semaphore(0))

    def unexpected_model(*_args, **_kwargs):
        raise AssertionError("queue timed out first")

    monkeypatch.setattr(graph, "_llm", unexpected_model)

    async def run():
        with pytest.raises(TimeoutError):
            await graph._visual_asset_agent("system", {})

    asyncio.run(run())


def test_chunked_generation_prompts_keep_a_worked_example_visible():
    for prompt in (graph.LESSON_PLAN_PROMPT, graph.CHUNK_PROMPT):
        assert "one concrete worked example" in prompt
        assert "Let each beat advance one meaningful step" in prompt
        assert "Reuse each tone consistently" in prompt
        assert "completed example and its outcome" in prompt


def test_every_lesson_scene_prompt_assesses_simulation_need():
    prompts = (
        graph.LESSON_PROMPT,
        graph.DEEP_LESSON_PROMPT,
        graph.EPISODE_PROMPT,
        graph.LESSON_PLAN_PROMPT,
        graph.CHUNK_PROMPT,
        graph.SCENE_PROMPT,
        graph.RETEACH_PROMPT,
    )
    for prompt in prompts:
        assert "Assess every segment independently" in prompt
        assert '"kind": "motion"' in prompt
        assert '"kind": "change"' in prompt
        assert '"kind": "transfer"' in prompt
        assert "Decide from the actual example, not topic words alone" in prompt
        assert 'Omit "simulation" when none' in prompt


def test_missing_simulation_review_overlaps_asset_work(monkeypatch):
    scene = make_scene()
    calls = set()
    ready = asyncio.Event()

    async def specialist(prompt, payload):
        calls.add(prompt)
        if len(calls) == 3:
            ready.set()
        await asyncio.wait_for(ready.wait(), 1)
        if prompt == graph.SIMULATION_PROMPT:
            assert payload["narration"] == [beat["say"] for beat in scene["beats"]]
            return {"beat": 1, "simulation": {"kind": "transfer", "label": "Request", "stops": ["Browser", "Server"]}}
        return asset_result(prompt, payload)

    monkeypatch.setattr(graph, "_visual_asset_agent", specialist)
    result = asyncio.run(graph._enrich_segment_scene(make_reply(scene), "segment", "goal", "topic"))
    enriched = Scene.model_validate(result["segment"]["scene"])
    assert enriched.beats[1].simulation.kind == "transfer"
    assert enriched.beats[1].focus == ["server"]
    assert enriched.data.items[1].icon == "server"
    assert "simulation" not in scene["beats"][1]


@pytest.mark.parametrize("index", [-1, 3, True, "1"])
def test_bad_simulation_beat_preserves_the_lesson(monkeypatch, index):
    original = make_scene(complete=True)

    async def specialist(*args):
        return {"beat": index, "simulation": {"kind": "transfer", "label": "Request", "stops": ["A", "B"]}}

    monkeypatch.setattr(graph, "_visual_asset_agent", specialist)
    result = asyncio.run(graph._enrich_segment_scene(make_reply(original), "segment", "goal", "topic"))
    assert result["segment"]["scene"] == original


def test_lesson_calls_limit_reasoning_to_the_depth():
    class Model:
        def __init__(self):
            self.bound = None
        def __call__(self, max_tokens):
            self.max_tokens = max_tokens
            return self
        def bind(self, **kwargs):
            self.bound = kwargs
            return self
        async def ainvoke(self, _messages):
            return SimpleNamespace(content='{"chunks":[{"id":"k1"}]}')

    model = Model()
    original = graph._llm
    graph._llm = model
    try:
        asyncio.run(graph.plan_turn('goal', {'title': 'Topic', 'objective': 'Learn it.'}, depth='standard'))
        assert (model.max_tokens, model.bound['extra_body']) == (graph.LESSON_REPLY_TOKENS, {'reasoning_effort': 'low'})
        asyncio.run(graph.chunk_turn('goal', {'title': 'Topic', 'objective': 'Learn it.'}, {'chunks': [{'id': 'k1'}], 'concepts': [{'id': 'c1'}]}, 'k1', depth='in_depth'))
        assert model.bound['extra_body'] == {'reasoning_effort': 'medium'}
    finally:
        graph._llm = original
