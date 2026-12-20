import asyncio

from httpx import ASGITransport, AsyncClient

from app import db, illustrations, main, reel_video
from app.main import schedule_prefetch, warm_chunk
from test_chunked import chunk_reply, ev, plan_reply, v3
from test_reel import reel as reel_reply


def test_whiteboard_flows_do_not_auto_draft_render_or_buffer_reels(v3, monkeypatch):
    topics = [{"id": f"t{i}", "title": f"Topic {i}", "status": "todo"} for i in range(1, 8)]
    plans, chunks, narration, reels, videos, prefetches = [], [], [], [], [], []

    async def course(*args):
        return {"topics": topics, "taught": list(v3), "graphs": {}, "depth": "standard"}

    async def project(*args):
        return {"id": "1", "title": "Caching", "goal": "Learn caching", "topics": topics}

    async def complete(user_id, project_id, topic_id, soft_pass=False):
        next(topic for topic in topics if topic["id"] == topic_id)["status"] = "done"
        return await project()

    async def create(*args):
        return 1

    async def noop(*args, **kwargs):
        pass

    async def plan(goal, topic, *args, **kwargs):
        plans.append(topic["title"])
        await asyncio.sleep(0)
        return plan_reply()

    async def chunk(goal, topic, *args, **kwargs):
        chunks.append(topic["title"])
        await asyncio.sleep(0)
        return chunk_reply()

    async def reel_turn(goal, topic, prior=None, knowledge="", style=""):
        reels.append(topic["title"])
        await asyncio.sleep(0)
        return reel_reply()

    async def voice(items):
        narration.extend(item["title"] for item in items if item["kind"] == "segment")

    async def video(*args, **kwargs):
        videos.append(args)
        await asyncio.sleep(0)

    async def prefetch(*args, **kwargs):
        prefetches.append(args)
        await asyncio.sleep(0)

    monkeypatch.setattr(db, "course", course)
    monkeypatch.setattr(db, "project", project)
    monkeypatch.setattr(db, "complete_topic", complete)
    monkeypatch.setattr(db, "add_project", create)
    monkeypatch.setattr(db, "on_project_created", noop)
    monkeypatch.setattr(db, "on_topic_completed", noop)
    monkeypatch.setattr(illustrations, "generate", noop)
    monkeypatch.setattr(main, "schedule_prefetch", schedule_prefetch)
    monkeypatch.setattr(main, "prefetch", prefetch)
    monkeypatch.setattr(main, "warm_chunk", warm_chunk)
    monkeypatch.setattr(main, "plan_turn", plan)
    monkeypatch.setattr(main, "chunk_turn", chunk)
    monkeypatch.setattr(main.agent, "reel_turn", reel_turn)
    monkeypatch.setattr(main, "ensure_reel_video", video)
    monkeypatch.setattr(reel_video, "render_reel_video", video)
    monkeypatch.setattr(main.tts, "warm_narration", voice)

    async def settled():
        while main._spawned:
            await asyncio.gather(*main._spawned)
            await asyncio.sleep(0)

    async def exercise():
        async with AsyncClient(transport=ASGITransport(app=main.app), base_url="http://test") as client:
            roadmap = [{"id": t["id"], "title": t["title"]} for t in topics]
            result = await client.post("/api/projects", json={
                "title": "Caching", "goal": "Learn caching", "roadmap": roadmap,
            })
            result.raise_for_status()
            await settled()
            assert v3 == {}
            assert plans == [] and chunks == []
            assert reels == [] and videos == [] and prefetches == []

            lesson = await client.post("/api/lessons", json={
                "project_id": 1, "topic_id": "t6", "goal": "Learn caching",
                "topic": {"title": "Topic 6", "objective": "Explain a TTL.", "known": False},
            })
            lesson.raise_for_status()
            await settled()
            assert set(v3) == {"t6"}
            assert v3["t6"]["teaching_version"] == 3
            assert not v3["t6"].get("reel")
            assert plans == ["Topic 6"] and chunks == ["Topic 6"]
            assert narration.count("Saved answers") == 1
            assert narration.count("Going stale") == 1
            assert reels == [] and videos == [] and prefetches == []

            stored = await client.get("/api/projects/1/lessons/t6")
            stored.raise_for_status()
            await settled()
            assert stored.json()["teaching_version"] == 3
            assert reels == [] and videos == [] and prefetches == []

            v3["t2"] = main._plan_draft(plan_reply(), "standard")
            reopened = await client.get("/api/projects/1/lessons/t2/episode")
            reopened.raise_for_status()
            await settled()
            assert plans == ["Topic 6"]
            assert chunks == ["Topic 6", "Topic 2"]
            assert main._next_chunk(v3["t2"]) is None
            assert reels == [] and videos == [] and prefetches == []

            stream = await client.post("/api/lessons/stream", json={
                "project_id": 1, "topic_id": "t6", "goal": "Learn caching",
                "topic": {"title": "Topic 6", "objective": "Explain a TTL.", "known": False},
            })
            stream.raise_for_status()
            await settled()
            assert "event: done" in stream.text
            assert reels == [] and videos == [] and prefetches == []

            path = "/api/projects/1/topics/t1/complete"
            for response in await asyncio.gather(client.post(path), client.post(path)):
                response.raise_for_status()
            await settled()
            assert set(v3) == {"t2", "t6"}
            assert reels == [] and videos == [] and prefetches == []

            async def append_event(user_id, project_id, topic_id, rev, client_id, make):
                events = [
                    ev("segment_done", index=0),
                    ev("check_answered", index=1, choice=v3[topic_id]["timeline"][1]["answer"], confidence="certain"),
                    ev("segment_done", index=2),
                    ev("check_answered", index=3, choice=v3[topic_id]["timeline"][3]["answer"], confidence="certain"),
                ]
                return [*events, make(events)], True

            monkeypatch.setattr(db, "append_lesson_event", append_event)
            grade = ev("teachback_graded", ideas=[
                {"concept_id": concept, "status": "present"} for concept in ("c1", "c2")
            ])
            session, applied = await main.apply_lesson_event("user", 1, "t2", v3["t2"], "grade", grade)
            assert applied and session["phase"] == "complete"
            await settled()
            assert next(topic for topic in topics if topic["id"] == "t2")["status"] == "done"
            assert set(v3) == {"t2", "t6"}
            assert reels == [] and videos == [] and prefetches == []

    asyncio.run(asyncio.wait_for(exercise(), timeout=5))
