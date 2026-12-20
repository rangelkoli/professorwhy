import pytest
from fastapi.testclient import TestClient

from app import db, main, review
from app.auth import require_auth

app = main.app
client = TestClient(app)


def check(answer):
    return {
        "kind": "check",
        "assesses": ["c1"],
        "question": "A logo has a 60 second TTL. What happens at second 61?",
        "options": ["One", "Two", "Three", "Four"],
        "explanation": "The TTL expired. The cache drops the answer.",
        "answer": answer,
        "distractor_for": [None if i == answer else "Wrong belief." for i in range(4)],
    }


def episode_lesson():
    data = {
        "teaching_version": 2,
        "objective": "You will be able to explain what a TTL does.",
        "misconception": "A cached answer stays valid forever.",
        "concepts": [
            {
                "id": "c1",
                "name": "TTL",
                "aliases": ["time to live"],
                "plain": "How long a saved answer is trusted.",
                "analogy_seed": "Milk carton expiry date",
                "must_say": "A cached answer is trusted only until its TTL runs out.",
            }
        ],
        "prior": [],
        "timeline": [
            {
                "kind": "segment",
                "title": "An answer with an expiry date",
                "prose": "A cached answer carries a TTL, and is dropped when it runs out.",
                "teaches": ["c1"],
                "uses": [],
                "scene": {
                    "title": "An answer with an expiry date",
                    "pattern": "flow",
                    "data": {
                        "items": [
                            {"id": "ask", "label": "Lookup", "tone": 1},
                            {"id": "cache", "label": "Cache", "tone": 3},
                            {"id": "ttl", "label": "TTL", "tone": 5},
                        ]
                    },
                    "beats": [
                        {"say": "You look up a website and expect an answer.", "reveal": ["ask"], "focus": ["ask"]},
                        {"say": "A cache keeps recent answers close by.", "reveal": ["cache"], "focus": ["cache"]},
                        {"say": "Each saved answer carries a TTL.", "reveal": ["ttl"], "focus": ["ttl"]},
                        {"say": "That TTL counts down while the answer waits.", "reveal": ["ttl"], "focus": ["ttl"]},
                        {
                            "say": "A cached answer is trusted only until its TTL runs out.",
                            "reveal": ["ask", "cache", "ttl"],
                            "focus": ["ttl"],
                        },
                    ],
                },
            },
            check(0),
            check(2),
            {"kind": "teachback", "prompt": "Explain what a TTL does."},
        ],
        "next": ["How does a CDN refresh an image?", "What happens when two copies exist?"],
    }
    return data


@pytest.fixture(autouse=True)
def no_network(monkeypatch):
    async def topic_sources(subject, titles):
        return [[] for _ in titles]

    async def read_style(user_id):
        return {}

    async def apply_style_events(user_id, events, topic_id="", now=None):
        return {}

    async def noop(*args, **kwargs):
        pass

    monkeypatch.setattr(main, "topic_sources", topic_sources)
    monkeypatch.setattr(db, "read_style", read_style)
    monkeypatch.setattr(db, "apply_style_events", apply_style_events)
    monkeypatch.setattr(main, "quiet_graph", noop)
    monkeypatch.setattr(main.tts, "warm_narration", noop)


@pytest.fixture
def signed_in(monkeypatch):
    monkeypatch.setitem(app.dependency_overrides, require_auth, lambda: {"sub": "user"})


@pytest.fixture
def stored(signed_in, monkeypatch):
    lessons = {}

    async def topic_ids(user_id, project_id):
        return ["step-1", "step-2"] if (user_id, project_id) == ("user", 1) else None

    async def course(user_id, project_id):
        if (user_id, project_id) != ("user", 1):
            return None
        return {
            "topics": [
                {"id": "step-1", "title": "Names to numbers"},
                {"id": "step-2", "title": "Caching and TTLs"},
            ],
            "graphs": {},
            "taught": [],
            "depth": "standard",
        }

    async def read_lesson(user_id, project_id, topic_id):
        return lessons.get((user_id, project_id, topic_id))

    async def write_lesson(user_id, project_id, topic_id, lesson):
        if project_id != 1:
            return None
        return lessons.setdefault((user_id, project_id, topic_id), lesson)

    async def knowledge_entries(user_id, limit=200):
        return []

    async def search_knowledge(user_id, query, limit=8):
        return []

    monkeypatch.setattr(db, "topic_ids", topic_ids)
    monkeypatch.setattr(db, "course", course)
    monkeypatch.setattr(db, "read_lesson", read_lesson)
    monkeypatch.setattr(db, "write_lesson", write_lesson)
    monkeypatch.setattr(db, "knowledge_entries", knowledge_entries)
    monkeypatch.setattr(db, "search_knowledge", search_knowledge)
    return lessons


def serve_review_source(monkeypatch, source):
    async def review_source(user_id, project_id):
        return source if (user_id, project_id) == ("user", 1) else None

    monkeypatch.setattr(db, "review_source", review_source)


def test_pre_question_returns_previous_done_topic_check(stored, signed_in, monkeypatch):
    lesson = episode_lesson()
    lesson["timeline"][1]["question"] = "Previous question?"
    card = review.start_card()
    serve_review_source(
        monkeypatch,
        {
            "topics": [
                {"id": "step-1", "title": "Names to numbers", "status": "done"},
                {"id": "step-2", "title": "Caching and TTLs", "status": "current"},
            ],
            "lessons": {"step-1": lesson},
            "reviews": {"step-1": card},
        },
    )
    res = client.get("/api/projects/1/pre-question", params={"topic_id": "step-2"})
    assert res.status_code == 200
    question = res.json()["pre_question"]
    assert question["topic_id"] == "step-1"
    assert question["title"] == "Names to numbers"
    assert question["due"] == review.due_at(card).isoformat()
    assert question["section"] == 0 and question["index"] == 0
    assert question["question"] == "Previous question?"
    assert question["options"] == lesson["timeline"][1]["options"]
    assert question["explanation"] == lesson["timeline"][1]["explanation"]
    assert question["answer"] == lesson["timeline"][1]["answer"]
    assert "distractor_for" not in question


def test_pre_question_is_null_without_a_preceding_done_topic(stored, signed_in, monkeypatch):
    serve_review_source(
        monkeypatch,
        {
            "topics": [{"id": "step-2", "title": "Caching and TTLs", "status": "current"}],
            "lessons": {},
            "reviews": {},
        },
    )
    res = client.get("/api/projects/1/pre-question", params={"topic_id": "step-2"})
    assert res.status_code == 200
    assert res.json() == {"pre_question": None}


def test_pre_question_requires_a_project(signed_in, monkeypatch):
    serve_review_source(monkeypatch, None)
    res = client.get("/api/projects/1/pre-question", params={"topic_id": "step-2"})
    assert res.status_code == 404
