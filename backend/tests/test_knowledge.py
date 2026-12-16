import asyncio
import os
from uuid import uuid4

import pytest

from app import db


def test_helpers_collapse_clip_and_merge():
    assert db._collapse("  a   b\n c ") == "a b c"
    assert db._clip("abcdef", 3) == "abc"
    assert db._clip(None, 3) == ""
    assert db._merge_requires(["a", "b"], ["b", "c", "chat:1"], "chat:1") == ["a", "b", "c"]


@pytest.fixture
def knowledge_users(monkeypatch):
    url = os.getenv("TEST_DATABASE_URL")
    if not url:
        pytest.skip("Set TEST_DATABASE_URL to run the Postgres integration test")
    monkeypatch.setenv("DATABASE_URL", url)
    pool = db.AsyncConnectionPool
    monkeypatch.setattr(db, "AsyncConnectionPool", lambda *a, **k: pool(*a, **{**k, "min_size": 1}))
    users = [f"professorwhy_kb_{uuid4()}" for _ in range(2)]
    asyncio.run(db.migrate())
    yield users

    async def cleanup():
        async with db.database() as conn:
            await conn.execute("DELETE FROM chat_threads WHERE user_id = ANY(%s)", (users,))
            await conn.execute("DELETE FROM general_chat_turns WHERE user_id = ANY(%s)", (users,))
            await conn.execute("DELETE FROM knowledge_entries WHERE user_id = ANY(%s)", (users,))
            await conn.execute("DELETE FROM mastery_nodes WHERE user_id = ANY(%s)", (users,))
            await conn.execute("DELETE FROM projects WHERE user_id = ANY(%s)", (users,))

    asyncio.run(cleanup())


def test_threads_knowledge_graph_and_hooks(knowledge_users):
    user_id, other_user = knowledge_users

    async def run():
        chat = await db.create_chat(user_id)
        assert chat["title"] == "New chat"
        started = await db.start_chat_turn(
            user_id, chat["id"], "first", [{"name": "a.md", "content": "text"}]
        )
        turn_id, messages = started
        assert messages == [
            {"role": "user", "content": "first", "attachments": [{"name": "a.md", "content": "text"}]}
        ]
        await db.finish_chat_turn(user_id, chat["id"], turn_id, "answer")
        started = await db.start_chat_turn(user_id, chat["id"], "second", [])
        assert started[1][-2] == {"role": "assistant", "content": "answer", "attachments": []}
        assert await db.start_chat_turn(other_user, chat["id"], "x", []) is None
        thread = await db.chat_thread(user_id, chat["id"])
        assert [m["role"] for m in thread["messages"]] == ["user", "assistant", "user"]
        assert thread["messages"][0]["attachments"] == [{"name": "a.md", "content": ""}]
        assert await db.chat_thread(other_user, chat["id"]) is None
        assert (await db.rename_chat(user_id, chat["id"], "Titled", only_if_default=True))["title"] == "Titled"
        assert await db.rename_chat(user_id, chat["id"], "Again", only_if_default=True) is None
        assert [c["id"] for c in await db.list_chats(user_id)] == [chat["id"]]
        assert await db.list_chats(other_user) == []

        entry = await db.save_knowledge(
            user_id, "fact", "  DNS   caches answers ", "short",
            source_type="chat", source_id="1", source_label="chat",
        )
        assert entry["created"] is True and entry["text"] == "DNS caches answers"
        duplicate = await db.save_knowledge(user_id, "fact", "dns caches answers", "ignored")
        assert duplicate["created"] is False and duplicate["id"] == entry["id"]
        assert duplicate["summary"] == "short"
        assert [e["id"] for e in await db.search_knowledge(user_id, "dns caches")] == [entry["id"]]
        assert await db.search_knowledge(user_id, "   ") == []
        with pytest.raises(ValueError):
            await db.save_knowledge(user_id, "bogus", "x")
        assert await db.forget_knowledge(user_id, entry["id"])
        assert not await db.forget_knowledge(user_id, entry["id"])

        first = await db.add_graph_node(user_id, "  HTTP  ")
        second = await db.add_graph_node(user_id, "TCP", "transport", [first["id"], first["id"]])
        merged = await db.add_graph_node(user_id, "http", "ignored", [second["id"]])
        assert merged["id"] == first["id"] and merged["requires"] == [second["id"]]
        assert await db.delete_graph_node(user_id, int(first["id"].split(":")[1]))
        remaining = await db.graph_nodes(user_id)
        assert remaining[0]["requires"] == []

        roadmap = [
            {"id": "a", "title": "Prior", "body": "x" * 400, "status": "done", "requires": []},
            {"id": "b", "title": "Likelihood", "body": "like", "status": "done", "requires": ["a"]},
            {"id": "c", "title": "Posterior", "body": "post", "status": "todo", "requires": ["b"]},
        ]
        project_id = await db.add_project(
            user_id, "Bayes", "Learn Bayes", roadmap,
            {"strands": [{"strand": "Probability", "assessment": "needs work"}]},
        )
        await db.on_project_created(
            user_id, project_id, "Bayes", "Learn Bayes", roadmap,
            {"strands": [{"strand": "Probability", "assessment": "needs work"}]},
        )
        await db.complete_topic(user_id, project_id, "c")
        await db.on_topic_completed(user_id, project_id, "c")
        nodes = {
            n["source_id"]: n
            for n in await db.graph_nodes(user_id)
            if n["source_type"] == "project"
        }
        assert set(nodes) == {f"{project_id}:a", f"{project_id}:b", f"{project_id}:c"}
        assert nodes[f"{project_id}:b"]["requires"] == [nodes[f"{project_id}:a"]["id"]]
        assert nodes[f"{project_id}:c"]["requires"] == [nodes[f"{project_id}:b"]["id"]]
        assert len(nodes[f"{project_id}:a"]["summary"]) == 300
        entries = await db.knowledge_entries(user_id)
        assert {"Learn Bayes", "Probability", "Posterior"} <= {e["text"] for e in entries}
        assert any(e["kind"] == "concept" and e["summary"] == "needs work" for e in entries)

        assert await db.delete_chat(user_id, chat["id"])
        assert await db.list_chats(user_id) == []

    asyncio.run(run())
