import pytest

from app import main
from test_chunked import chunk_reply, client, flow_scene, plan_reply, v3

MOTION = {
    "kind": "motion", "seconds": 2,
    "tracks": [
        {"label": "Empty", "object": "cart", "speed": 0, "acceleration": 4},
        {"label": "Loaded", "object": "cart", "speed": 0, "acceleration": 2},
    ],
}
CHANGE = {"kind": "change", "unit": "L", "tracks": [{"label": "Tank", "start": 30, "end": 5}]}
TRANSFER = {"kind": "transfer", "label": "Request", "stops": ["Browser", "Resolver", "Server"]}


@pytest.mark.parametrize("simulation", [MOTION, CHANGE, TRANSFER])
def test_simulation_survives_pattern_and_raw_board_round_trip(simulation):
    pattern = flow_scene("Watch what changes.")
    raw = {"beats": [{"say": "Watch what changes.", "write": [{"op": "circle", "at": [80, 80], "r": 10}]}]}
    for scene in (pattern, raw):
        scene["beats"][0]["simulation"] = simulation
        assert main.Scene.model_validate(scene).model_dump(exclude_none=True)["beats"][0]["simulation"] == simulation


@pytest.mark.parametrize("invalid", [
    {"kind": "script", "code": "run()"}, {**MOTION, "seconds": 0}, {**MOTION, "seconds": float("inf")},
    {**MOTION, "tracks": MOTION["tracks"] * 2}, {**MOTION, "tracks": []},
    {**MOTION, "tracks": [{**MOTION["tracks"][0], "acceleration": -3}]},
    {**CHANGE, "tracks": [{"label": "Water", "start": 2, "end": 2}]},
    {**TRANSFER, "stops": ["A", "A"]}, {**TRANSFER, "stops": ["A"]},
])
def test_invalid_simulation_preserves_original_whiteboard(invalid):
    original = flow_scene("Keep this narration.")
    scene = flow_scene("Keep this narration.")
    scene["beats"][0]["simulation"] = invalid
    assert main.Scene.model_validate(scene).model_dump(exclude_none=True) == original


def test_generated_lesson_persists_only_valid_simulations(v3, monkeypatch):
    async def plan(*args, **kwargs):
        reply = plan_reply()
        reply["segment"]["scene"]["beats"][0]["simulation"] = TRANSFER
        return reply

    async def chunk(*args, **kwargs):
        reply = chunk_reply()
        reply["segment"]["scene"]["beats"][0]["simulation"] = {"kind": "unknown"}
        return reply

    monkeypatch.setattr(main, "plan_turn", plan)
    monkeypatch.setattr(main, "chunk_turn", chunk)
    response = client.post("/api/lessons", json={
        "project_id": 1, "topic_id": "t1", "goal": "Learn caching",
        "topic": {"title": "Caching", "objective": "Explain a TTL.", "known": False},
    })
    response.raise_for_status()
    assert response.json()["timeline"][0]["scene"]["beats"][0]["simulation"] == TRANSFER
    result = client.post("/api/projects/1/lessons/t1/chunks/k2", json={"lesson_rev": main.lesson_rev(v3["t1"])})
    result.raise_for_status()
    for lesson in (v3["t1"], result.json()["episode"]):
        assert lesson["timeline"][0]["scene"]["beats"][0]["simulation"] == TRANSFER
        assert "simulation" not in lesson["timeline"][2]["scene"]["beats"][0]


def test_board_and_pattern_schema_expose_the_same_simulations():
    schemas = main.app.openapi()["components"]["schemas"]
    for name in ("Beat", "PatternBeat"):
        variants = schemas[name]["properties"]["simulation"]["anyOf"]
        assert set(variants[0]["discriminator"]["mapping"]) == {"motion", "change", "transfer"}
