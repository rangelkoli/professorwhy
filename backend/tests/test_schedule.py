from datetime import date, timedelta

import pytest
from fastapi.testclient import TestClient

from app import db, main
from app.auth import require_auth

client = TestClient(main.app)
TODAY = date.today().isoformat()
TOMORROW = (date.today() + timedelta(days=1)).isoformat()


@pytest.fixture(autouse=True)
def signed_in(monkeypatch):
    monkeypatch.setitem(main.app.dependency_overrides, require_auth, lambda: {"sub": "user"})


def project(schedule=None):
    return {
        "id": "1",
        "title": "DNS",
        "goal": "",
        "topics": [],
        "logo": None,
        "depth": "standard",
        "review_due": {},
        "schedule": schedule,
    }


@pytest.fixture
def store(monkeypatch):
    saved = {"schedule": None}

    async def set_schedule(user_id, project_id, schedule):
        if (user_id, project_id) != ("user", 1):
            return False
        saved["schedule"] = schedule
        return True

    async def get_project(user_id, project_id):
        if (user_id, project_id) != ("user", 1):
            return None
        return project(saved["schedule"])

    monkeypatch.setattr(db, "set_schedule", set_schedule)
    monkeypatch.setattr(db, "project", get_project)
    return saved


def test_schedule_round_trip(store):
    res = client.put("/api/projects/1/schedule", json={"target_date": TOMORROW, "days": [5, 1, 3]})
    assert res.status_code == 200
    assert res.json()["schedule"] == {"target_date": TOMORROW, "days": [1, 3, 5]}
    assert store["schedule"] == {"target_date": TOMORROW, "days": [1, 3, 5]}

    res = client.put("/api/projects/1/schedule", json={"target_date": TODAY, "days": [0]})
    assert res.status_code == 200
    assert res.json()["schedule"] == {"target_date": TODAY, "days": [0]}


def test_null_body_clears_schedule(store):
    store["schedule"] = {"target_date": TOMORROW, "days": [1]}
    res = client.put("/api/projects/1/schedule", content="null", headers={"Content-Type": "application/json"})
    assert res.status_code == 200
    assert res.json()["schedule"] is None
    assert store["schedule"] is None


def test_missing_project_returns_404(store):
    res = client.put("/api/projects/2/schedule", json={"target_date": TOMORROW, "days": [1]})
    assert res.status_code == 404
    assert res.json()["detail"] == "No such project"


@pytest.mark.parametrize(
    "body",
    [
        {"target_date": (date.today() - timedelta(days=1)).isoformat(), "days": [1]},
        {"target_date": TOMORROW, "days": []},
        {"target_date": TOMORROW, "days": [1, 1]},
        {"target_date": TOMORROW, "days": [7]},
        {"target_date": TOMORROW, "days": [-1]},
    ],
)
def test_schedule_validation_rejects_bad_input(body, store):
    res = client.put("/api/projects/1/schedule", json=body)
    assert res.status_code == 422
    assert store["schedule"] is None


def test_schedule_accepts_client_today_within_one_day(store):
    yesterday = (date.today() - timedelta(days=1)).isoformat()
    res = client.put("/api/projects/1/schedule", json={"target_date": yesterday, "days": [1], "today": yesterday})
    assert res.status_code == 200
    assert res.json()["schedule"] == {"target_date": yesterday, "days": [1]}
    assert store["schedule"] == {"target_date": yesterday, "days": [1]}

    three_days_ago = (date.today() - timedelta(days=3)).isoformat()
    res = client.put("/api/projects/1/schedule", json={"target_date": TOMORROW, "days": [1], "today": three_days_ago})
    assert res.status_code == 422
