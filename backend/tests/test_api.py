from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_health():
    res = client.get("/health")
    assert res.status_code == 200
    assert res.json() == {"ok": True}


def test_chat_requires_messages():
    assert client.post("/api/chat", json={"messages": []}).status_code == 422
