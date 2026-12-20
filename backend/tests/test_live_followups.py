import json

from fastapi.testclient import TestClient

from app import live_followups
from app.main import app, chat_owner

BODY = {
    "messages": [
        {"role": "user", "content": "Explain why we have seasons"},
        {"role": "assistant", "content": "", "tool_calls": [{"id": "t"}]},
        {"role": "tool", "content": "ok", "tool_call_id": "t"},
        {"role": "assistant", "content": "It's the tilt, not the distance."},
    ],
    "board": "sim: Earth orbit",
}


def post(monkeypatch, reply):
    payloads = []

    async def fake_complete(payload, key):
        payloads.append(payload)
        if isinstance(reply, Exception):
            raise reply
        return reply

    monkeypatch.setenv("FIREWORKS_API_KEY", "test")
    monkeypatch.setattr(live_followups, "complete", fake_complete)
    app.dependency_overrides[chat_owner] = lambda: "user"
    try:
        return TestClient(app).post("/api/live/followups", json=BODY), payloads
    finally:
        app.dependency_overrides.pop(chat_owner)


def test_returns_short_suggestions_and_sends_the_text_transcript(monkeypatch):
    reply = json.dumps({"suggestions": ["Change the tilt to 0°", "Quiz me.", "", 3, "This one is far too long to be a chip", "Show the math", "Slower"]})
    response, payloads = post(monkeypatch, reply)
    assert response.status_code == 200
    assert response.json() == {"suggestions": ["Change the tilt to 0°", "Quiz me", "Show the math", "Slower"]}
    prompt = payloads[0]["messages"][1]["content"]
    assert "user: Explain why we have seasons" in prompt
    assert "assistant: It's the tilt" in prompt
    assert "tool:" not in prompt
    assert "sim: Earth orbit" in prompt
    assert payloads[0]["reasoning_effort"] == "none"


def test_failures_return_no_suggestions(monkeypatch):
    assert post(monkeypatch, "not json")[0].json() == {"suggestions": []}
    assert post(monkeypatch, ValueError("boom"))[0].json() == {"suggestions": []}


def test_requires_auth():
    assert TestClient(app).post("/api/live/followups", json=BODY).status_code in (401, 403)
