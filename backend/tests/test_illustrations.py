import asyncio
import json
import os
from unittest.mock import AsyncMock
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from app import db, illustrations, main, reel_video
from app.auth import require_auth
from test_reel import reel

client = TestClient(main.app)
ART = {"label": "Book", "paths": [
    {"d": "M -100 -90 L 100 -90 L 100 90 L -100 90 Z", "fill": "#3165df"},
    {"d": "M -70 -60 H 70 V 60 H -70 Z", "fill": "#fff8e7"},
]}


def test_create_starts_background_job_and_read_is_owner_scoped(monkeypatch):
    monkeypatch.setitem(main.app.dependency_overrides, require_auth, lambda: {"sub": "owner"})
    roadmap = [{"id": "a", "title": "Caching", "status": "current"}]
    monkeypatch.setattr(db, "add_project", AsyncMock(return_value=7))
    monkeypatch.setattr(db, "project", AsyncMock(return_value={"id": "7", "title": "Web", "topics": roadmap}))
    monkeypatch.setattr(db, "on_project_created", AsyncMock())
    monkeypatch.setattr(main, "schedule_prefetch", lambda *args: None)
    generate = AsyncMock()
    monkeypatch.setattr(illustrations, "generate", generate)
    res = client.post("/api/projects", json={"title": "Web", "roadmap": roadmap})
    assert res.status_code == 200
    generate.assert_called_once_with("owner", 7)

    pending = {"status": "pending", "topics": {"a": ART}, "cover": ART}
    read = AsyncMock(return_value=(pending, False))
    monkeypatch.setattr(illustrations, "read", read)
    res = client.get("/api/projects/7/illustrations")
    read.assert_awaited_once_with("owner", 7)
    assert res.json() == pending and "no-store" in res.headers["cache-control"]
    assert generate.call_count == 1
    read.return_value = (pending, True)
    assert client.get("/api/projects/7/illustrations").json()["status"] == "pending"
    assert generate.call_count == 2
    read.return_value = None
    assert client.get("/api/projects/7/illustrations").status_code == 404


def test_illustrations_require_login():
    assert client.get("/api/projects/7/illustrations").status_code == 401


def test_revision_cards_come_only_from_taught_lessons(monkeypatch):
    monkeypatch.setitem(main.app.dependency_overrides, require_auth, lambda: {"sub": "owner"})
    lesson = {"concepts": [{"name": "TTL", "must_say": "TTL limits reuse."}]}
    source = {"topics": [{"id": "a", "title": "Caching", "status": "done"},
                         {"id": "b", "title": "Next", "status": "todo"}],
              "lessons": {"a": lesson, "b": lesson}}
    monkeypatch.setattr(db, "review_source", AsyncMock(return_value=source))
    topics = client.get("/api/projects/7/revision").json()["topics"]
    assert len(topics) == 1 and topics[0]["cards"] == [
        {"prompt": "Explain TTL in your own words.", "answer": "TTL limits reuse."}
    ]


def test_postgres_batch_recovery_isolation_and_deletion(monkeypatch):
    if not os.getenv("TEST_DATABASE_URL"):
        pytest.skip("Set TEST_DATABASE_URL for PostgreSQL integration")
    monkeypatch.setenv("DATABASE_URL", os.environ["TEST_DATABASE_URL"])
    owner = str(uuid4())
    topics = [{"id": str(i), "title": f"Topic {i}"} for i in range(5)]
    calls = []

    async def draw(title, goal, batch, feedback):
        ids = [t["id"] for t in batch]
        calls.append(ids)
        if len(calls) == 2:
            raise RuntimeError("offline")
        return {"cover": ART, "topics": {key: ART for key in ids}}

    monkeypatch.setattr(illustrations.project_art, "project_art_turn", draw)

    async def run():
        await db.migrate()
        pid = await db.add_project(owner, "Web", "Understand caching", topics, {})
        try:
            await asyncio.gather(*(illustrations.generate(owner, pid) for _ in range(3)))
            art, available = await illustrations.read(owner, pid)
            assert art["status"] == "failed" and not available and len(art["topics"]) == 4
            assert await illustrations.read("other", pid) is None
            assert await illustrations.for_video("other", pid, "0") is None
            assert await illustrations.for_video(owner, pid, "0") == ART
            async with db.database() as conn:
                await conn.execute("UPDATE projects SET illustration_lease = NULL WHERE user_id = %s AND id = %s", (owner, pid))
            await illustrations.generate(owner, pid)
            await illustrations.generate(owner, pid)
            assert calls == [["0", "1", "2", "3"], ["4"], ["4"]]
            ready, _ = await illustrations.read(owner, pid)
            assert ready["status"] == "ready" and len(ready["topics"]) == 5
        finally:
            await db.delete_project(owner, pid)
        assert await illustrations.read(owner, pid) is None

    asyncio.run(run())


def test_empty_roadmap_converges_ready_without_model_call(monkeypatch):
    library = {"status": "pending", "topics": {}, "cover": None}
    published = []

    async def claim(user_id, project_id):
        return ("Web", "Learn", [], library, "lease-1")

    async def publish(user_id, project_id, lease, lib):
        published.append((user_id, project_id, lease, lib["status"]))
        return None

    turn = AsyncMock(side_effect=AssertionError("project_art_turn must not be called"))
    monkeypatch.setattr(illustrations, "_claim", claim)
    monkeypatch.setattr(illustrations, "_publish", publish)
    monkeypatch.setattr(illustrations.project_art, "project_art_turn", turn)

    asyncio.run(illustrations.generate("owner", 7))

    turn.assert_not_called()
    assert published == [("owner", 7, "lease-1", "ready")]


def test_multi_batch_retry_from_failed_publishes_pending_between_batches(monkeypatch):
    roadmap = [{"id": str(i), "title": f"Topic {i}"} for i in range(6)]
    library = {"status": "failed", "topics": {}, "cover": None}
    published = []

    async def claim(user_id, project_id):
        return ("Web", "Learn", roadmap, library, "lease-0")

    async def draw(title, goal, batch):
        return {"cover": ART, "topics": {t["id"]: ART for t in batch}}

    async def publish(user_id, project_id, lease, lib):
        published.append((lib["status"], sorted(lib["topics"])))
        return f"lease-{len(published)}"

    monkeypatch.setattr(illustrations, "_claim", claim)
    monkeypatch.setattr(illustrations, "_draw", draw)
    monkeypatch.setattr(illustrations, "_publish", publish)

    asyncio.run(illustrations.generate("owner", 7))

    assert published == [
        ("pending", ["0", "1", "2", "3"]),
        ("ready", ["0", "1", "2", "3", "4", "5"]),
    ]


def test_reel_video_passes_saved_project_illustration_to_storyboard(tmp_path, monkeypatch):
    monkeypatch.setenv("REEL_CACHE_DIR", str(tmp_path))
    monkeypatch.setenv("REEL_GENERATOR", "storyboard")
    monkeypatch.setitem(main.app.dependency_overrides, require_auth, lambda: {"sub": "owner"})
    monkeypatch.setattr(db, "read_lesson", AsyncMock(return_value=main.usable_reel(reel()).new_draft()))
    monkeypatch.setattr(
        db,
        "project",
        AsyncMock(return_value={
            "id": 7,
            "title": "DNS",
            "goal": "Learn DNS",
            "topics": [{"id": "step-1", "title": "Caching and TTLs", "body": "Explain TTL."}],
        }),
    )
    for_video = AsyncMock(return_value=ART)
    monkeypatch.setattr(illustrations, "for_video", for_video)
    seen = []

    async def director(goal, topic, lesson, feedback=""):
        seen.append((goal, topic, lesson))
        beat = {
            "say": "A cached answer stays fresh until it expires.",
            "caption": "Cached answer stays fresh.",
            "heading": "TTL",
            "format": "comparison",
            "action": "pop",
            "objects": [{"asset": "custom", **ART}],
        }
        return {"title": "Caching", "beats": [dict(beat) for _ in range(6)]}

    async def fake_render(user_id, project_id, topic_id, video, lesson_rev="", **kwargs):
        path = reel_video.video_path(user_id, project_id, topic_id)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(b"fake-mp4")
        reel_video.meta_path(user_id, project_id, topic_id).write_text(
            json.dumps({**video, "lesson_rev": lesson_rev}), encoding="utf-8"
        )
        return path

    monkeypatch.setattr(main.storyboard, "storyboard_turn", director)
    monkeypatch.setattr(reel_video, "render_reel_video", fake_render)

    assert asyncio.run(main.ensure_reel_video("owner", 7, "step-1")) is False
    for_video.assert_awaited_once_with("owner", 7, "step-1")
    assert len(seen) == 1 and seen[0][1]["illustration"] == ART
