from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient
from fsrs import Rating

from app import db, main, review
from app.auth import require_auth

client = TestClient(main.app)
NOW = datetime(2026, 12, 16, 12, tzinfo=timezone.utc)


@pytest.fixture(autouse=True)
def signed_in(monkeypatch):
    monkeypatch.setitem(main.app.dependency_overrides, require_auth, lambda: {"sub": "user"})


def test_strength_without_card_is_full():
    assert review.strength(None) == 100


def test_strength_is_high_fresh_and_low_when_old():
    card = review.review(None, Rating.Good, NOW)
    fresh = review.strength(card, NOW)
    old = review.strength(card, NOW + timedelta(days=1000))
    assert 90 <= fresh <= 100
    assert 0 <= old < 50
    assert fresh > old


def test_revision_lists_only_reviewable_topics(signed_in, monkeypatch):
    card = review.review(None, Rating.Good, NOW - timedelta(days=30))
    due = review.due_at(card).isoformat()
    source = {
        "topics": [
            {"id": "a", "title": "Alpha", "status": "done"},
            {"id": "b", "title": "Beta", "status": "done"},
            {"id": "c", "title": "Gamma", "status": "current"},
        ],
        "lessons": {"a": {"sublessons": []}, "b": {"sublessons": []}, "c": {"sublessons": []}},
        "reviews": {"a": card},
    }

    async def review_source(user_id, project_id):
        return source if (user_id, project_id) == ("user", 1) else None

    monkeypatch.setattr(db, "review_source", review_source)
    res = client.get("/api/projects/1/revision")
    assert res.status_code == 200
    assert res.headers["Cache-Control"] == "no-store"
    topics = res.json()["topics"]
    assert [t["topic_id"] for t in topics] == ["a", "b"]

    a, b = topics
    assert a["title"] == "Alpha"
    assert a["due"] == due
    assert a["state"] == review.state(card, datetime.now(timezone.utc))
    assert isinstance(a["strength"], int)
    assert abs(a["strength"] - review.strength(card, datetime.now(timezone.utc))) <= 1

    assert b == {"topic_id": "b", "title": "Beta", "state": "solid", "due": None, "strength": 100}


def test_revision_missing_project_returns_404(signed_in, monkeypatch):
    async def review_source(user_id, project_id):
        return None

    monkeypatch.setattr(db, "review_source", review_source)
    res = client.get("/api/projects/2/revision")
    assert res.status_code == 404
    assert res.json()["detail"] == "No such project"
