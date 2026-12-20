from fastapi.testclient import TestClient

from app.auth import chat_owner
from app.main import MAX_BODY_BYTES, app

client = TestClient(app)


def test_costly_routes_are_rate_limited_per_user(monkeypatch):
    monkeypatch.setitem(app.dependency_overrides, chat_owner, lambda: "user")
    codes = [client.post("/api/probe", json={}).status_code for _ in range(61)]
    assert codes[:60] == [422] * 60
    assert codes[60] == 429
    monkeypatch.setitem(app.dependency_overrides, chat_owner, lambda: "someone-else")
    assert client.post("/api/probe", json={}).status_code == 422


def test_oversized_bodies_are_rejected_before_parsing(monkeypatch):
    monkeypatch.setitem(app.dependency_overrides, chat_owner, lambda: "user")
    res = client.put("/api/projects/1/note", content=b"x" * (MAX_BODY_BYTES + 1), headers={"content-type": "application/json"})
    assert res.status_code == 413


def test_api_docs_are_off_by_default():
    assert client.get("/openapi.json").status_code == 404
    assert client.get("/docs").status_code == 404
