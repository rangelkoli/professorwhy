import asyncio
import os
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from app import db, main, seed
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


GOAL = "Learn DNS"


def draft(concepts=5, **concept):
    return {
        "title": "Understand DNS",
        "concepts": [
            {
                "title": f"Concept {i}",
                "objective": f"Explain idea {i}.",
                "question": f"What is idea {i}?",
                "options": [f"{i}a", f"{i}b", f"{i}c", f"{i}d"],
                "answer": i % 4,
                **concept,
            }
            for i in range(concepts)
        ],
    }


def serve_drafts(monkeypatch, *drafts):
    """Replace the model call: hand out drafts in order, repeat the last, raise the exceptions."""
    calls = []

    async def draft_probe(goal):
        calls.append(goal)
        result = drafts[min(len(calls), len(drafts)) - 1]
        if isinstance(result, Exception):
            raise result
        return result

    monkeypatch.setattr(main, "draft_probe", draft_probe)
    return calls


def test_probe_requires_auth():
    assert client.post("/api/probe", json={"goal": GOAL}).status_code == 401


def test_probe_shuffles_options_and_keeps_the_answer(monkeypatch):
    monkeypatch.setitem(app.dependency_overrides, require_auth, lambda: {"sub": "user"})
    sent = draft(concepts=7)
    calls = serve_drafts(monkeypatch, sent)

    res = client.post("/api/probe", json={"goal": f"  {GOAL}  "})
    assert res.status_code == 200
    assert calls == [GOAL]
    got = res.json()
    assert got["title"] == sent["title"]
    assert len(got["concepts"]) == 7
    for after, before in zip(got["concepts"], sent["concepts"]):
        for field in ("title", "objective", "question"):
            assert after[field] == before[field]
        assert sorted(after["options"]) == before["options"]
        assert after["options"][after["answer"]] == before["options"][before["answer"]]
    assert any(
        after["options"] != before["options"]
        for after, before in zip(got["concepts"], sent["concepts"])
    ), "seven concepts all kept the model's option order"


@pytest.mark.parametrize(
    "unusable",
    [
        pytest.param(draft(concepts=4), id="too few concepts"),
        pytest.param(draft(concepts=8), id="too many concepts"),
        pytest.param(draft(options=["a", "a", "b", "c"]), id="duplicate options"),
        pytest.param(draft(options=["a", "b", "c"]), id="three options"),
        pytest.param(draft(answer=4), id="answer out of range"),
        pytest.param(draft(question=" "), id="blank string"),
        pytest.param(draft(objective=GOAL * 60), id="over-long string"),
        pytest.param(["not", "an", "object"], id="not an object"),
        pytest.param(RuntimeError(GOAL), id="call raises"),
    ],
)
def test_probe_retries_an_unusable_draft_once(monkeypatch, caplog, unusable):
    monkeypatch.setitem(app.dependency_overrides, require_auth, lambda: {"sub": "user"})

    calls = serve_drafts(monkeypatch, unusable)
    assert client.post("/api/probe", json={"goal": GOAL}).status_code == 502
    assert len(calls) == 2
    assert len(caplog.records) == 2
    assert GOAL not in caplog.text

    calls = serve_drafts(monkeypatch, unusable, draft())
    assert client.post("/api/probe", json={"goal": GOAL}).status_code == 200
    assert len(calls) == 2


def test_probe_rejects_a_blank_or_over_long_goal(monkeypatch):
    monkeypatch.setitem(app.dependency_overrides, require_auth, lambda: {"sub": "user"})
    calls = serve_drafts(monkeypatch, draft())
    assert client.post("/api/probe", json={"goal": "  "}).status_code == 422
    assert client.post("/api/probe", json={"goal": "g" * 501}).status_code == 422
    assert calls == []
    assert client.post("/api/probe", json={"goal": "g" * 500}).status_code == 200


def entry(**overrides):
    return {
        "title": "Caching and TTL",
        "question": "What does a TTL control?",
        "options": ["How long an answer is cached", "Packet size", "Port number", "Record type"],
        "chosen": 0,
        "state": "known",
        **overrides,
    }


@pytest.mark.parametrize(
    "bad",
    [
        pytest.param({"diagnostic": [entry(state="mastered")]}, id="bad state"),
        pytest.param({"diagnostic": [entry(options=["a", "b", "c"])]}, id="three options"),
        pytest.param({"diagnostic": [entry(chosen=5)]}, id="chosen out of range"),
        pytest.param({"diagnostic": [entry(question="q" * 501)]}, id="over-long string"),
        pytest.param({"diagnostic": [entry()] * 8}, id="more than 7 entries"),
        pytest.param({"goal": "g" * 501}, id="over-long goal"),
    ],
)
def test_projects_validate_before_touching_the_database(monkeypatch, bad):
    monkeypatch.delenv("DATABASE_URL", raising=False)
    monkeypatch.setitem(app.dependency_overrides, require_auth, lambda: {"sub": "user"})
    valid = {
        "title": "Understand DNS",
        "goal": "g" * 500,
        "roadmap": [{"id": "step-1", "title": "Names to numbers"}],
        "diagnostic": [entry(), entry(chosen=4, state="uncertain"), entry(chosen=None, state="missing")],
    }
    assert client.post("/api/projects", json=valid).status_code == 503
    assert client.post("/api/projects", json={**valid, **bad}).status_code == 422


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
    assert repeat.json()["id"] != project_id
    assert len(client.get("/api/projects").json()["projects"]) == 2

    assert client.post("/api/projects", json={**payload, "title": "   "}).status_code == 422

    monkeypatch.setitem(app.dependency_overrides, require_auth, lambda: {"sub": other_user})
    assert client.get("/api/projects").json() == {"projects": []}


def test_project_diagnostic_round_trips(chat_users, monkeypatch):
    user_id, _ = chat_users
    monkeypatch.setitem(app.dependency_overrides, require_auth, lambda: {"sub": user_id})
    diagnostic = [entry(), entry(chosen=4, state="uncertain"), entry(chosen=None, state="missing")]
    payload = {
        "title": "Understand DNS",
        "roadmap": [{"id": "step-1", "title": "Names to numbers"}],
        "diagnostic": diagnostic,
    }
    created = client.post("/api/projects", json=payload)
    assert created.status_code == 200

    async def stored():
        async with db.database() as conn:
            rows = await conn.execute(
                "SELECT diagnostic FROM projects WHERE id = %s", (int(created.json()["id"]),)
            )
            return (await rows.fetchone())[0]

    assert asyncio.run(stored()) == diagnostic


def test_seed_twice_adds_each_project_once(chat_users, capsys):
    user_id, _ = chat_users
    titles = [project["title"] for project in seed.PROJECTS]

    asyncio.run(seed.seed(user_id))
    assert capsys.readouterr().out.splitlines() == [f"added: {title}" for title in titles]
    asyncio.run(seed.seed(user_id))
    assert capsys.readouterr().out.splitlines() == [f"exists: {title}" for title in titles]

    assert [project["title"] for project in asyncio.run(db.projects(user_id))] == titles
