import asyncio
import os
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from app import db, main
from app.auth import require_auth

app = main.app
client = TestClient(app)


def test_health():
    res = client.get("/health")
    assert res.status_code == 200
    assert res.json() == {"ok": True}


def test_chat_requires_auth():
    assert client.get("/api/chat").status_code == 401
    assert client.post("/api/chat", json={"content": "hello"}).status_code == 401


def test_chat_requires_clerk_subject(monkeypatch):
    monkeypatch.setitem(app.dependency_overrides, require_auth, lambda: {})
    assert client.get("/api/chat").status_code == 401


def test_chat_without_database_returns_unavailable(monkeypatch):
    monkeypatch.delenv("DATABASE_URL", raising=False)
    monkeypatch.setitem(app.dependency_overrides, require_auth, lambda: {"sub": "user"})
    assert client.get("/api/chat").status_code == 503


@pytest.fixture
def chat_users(monkeypatch):
    url = os.getenv("TEST_DATABASE_URL")
    if not url:
        pytest.skip("Set TEST_DATABASE_URL to run the Postgres integration test")
    monkeypatch.setenv("DATABASE_URL", url)
    users = [f"professorwhy_test_{uuid4()}" for _ in range(2)]
    asyncio.run(db.migrate())
    yield users

    async def cleanup():
        async with db.database() as conn:
            await conn.execute("DELETE FROM chat_turns WHERE user_id = ANY(%s)", (users,))
            await conn.execute("DELETE FROM projects WHERE user_id = ANY(%s)", (users,))

    asyncio.run(cleanup())


def test_chat_persists_and_isolates_history(chat_users, monkeypatch):
    user_id, other_user = chat_users
    monkeypatch.setitem(app.dependency_overrides, require_auth, lambda: {"sub": user_id})
    calls = []

    async def agent(messages):
        calls.append(messages)
        if messages[-1]["content"] == "fails":
            raise RuntimeError("agent unavailable")
        if messages[-1]["content"] == "first":
            assert await db.history(user_id) == [
                {"role": "user", "content": "first", "attachments": []}
            ]
        return "answer"

    monkeypatch.setattr(main, "run_agent", agent)
    assert client.post("/api/chat", json={"content": " "}).status_code == 422
    first = [
        {"role": "user", "content": "first", "attachments": []},
        {"role": "assistant", "content": "answer", "attachments": []},
    ]
    assert client.post("/api/chat", json={"content": "first"}).json() == {"messages": first}
    assert client.post("/api/chat", json={"content": "fails"}).status_code == 502
    saved = client.get("/api/chat")
    assert saved.headers["Cache-Control"] == "no-store"
    assert saved.json() == {
        "messages": [*first, {"role": "user", "content": "fails", "attachments": []}]
    }

    assert client.post("/api/chat", json={"content": "follow-up"}).status_code == 200
    assert calls[-1] == [
        {"role": "user", "content": "first"},
        {"role": "assistant", "content": "answer"},
        {"role": "user", "content": "follow-up"},
    ]

    monkeypatch.setitem(app.dependency_overrides, require_auth, lambda: {"sub": other_user})
    assert client.get("/api/chat").json() == {"messages": []}
    assert client.post("/api/chat", json={"content": "private"}).status_code == 200
    assert calls[-1] == [{"role": "user", "content": "private"}]


def test_chat_attachments(chat_users, monkeypatch):
    user_id, _ = chat_users
    monkeypatch.setitem(app.dependency_overrides, require_auth, lambda: {"sub": user_id})
    calls = []

    async def agent(messages):
        calls.append(messages)
        return "read it"

    monkeypatch.setattr(main, "run_agent", agent)
    attachment = {"name": "notes.md", "content": "# Notes\nDNS caches answers."}

    assert client.post("/api/chat", json={"content": "", "attachments": []}).status_code == 422
    res = client.post("/api/chat", json={"content": "", "attachments": [attachment]})
    assert res.status_code == 200
    assert res.json()["messages"][0] == {
        "role": "user",
        "content": "",
        "attachments": [attachment],
    }
    assert '<file name="notes.md">' in calls[-1][-1]["content"]
    assert "DNS caches answers." in calls[-1][-1]["content"]
    assert client.get("/api/chat").json()["messages"][0]["attachments"] == [attachment]


def test_projects_create_persist_and_isolate(chat_users, monkeypatch):
    user_id, other_user = chat_users
    monkeypatch.setitem(app.dependency_overrides, require_auth, lambda: {"sub": user_id})
    roadmap = [
        {"id": "step-1", "title": "The core idea", "body": "Start here.", "status": "current"},
        {"id": "step-2", "title": "Check yourself", "body": "Quiz.", "status": "todo"},
    ]
    payload = {"title": "Bayes' theorem", "goal": "Learn Bayes' theorem", "roadmap": roadmap}

    created = client.post("/api/projects", json=payload)
    assert created.status_code == 200
    project = created.json()
    assert project["title"] == "Bayes' theorem"
    assert project["topics"] == roadmap
    project_id = project["id"]

    listed = client.get("/api/projects")
    assert listed.headers["Cache-Control"] == "no-store"
    assert listed.json() == {"projects": [project]}

    repeat = client.post("/api/projects", json=payload)
    assert repeat.status_code == 200
    assert repeat.json()["id"] == project_id
    assert len(client.get("/api/projects").json()["projects"]) == 1

    assert client.post("/api/projects", json={**payload, "title": "   "}).status_code == 422

    monkeypatch.setitem(app.dependency_overrides, require_auth, lambda: {"sub": other_user})
    assert client.get("/api/projects").json() == {"projects": []}
