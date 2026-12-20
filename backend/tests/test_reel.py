import copy
import json

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app import db, episode, main, review
from app.auth import require_auth

app = main.app
client = TestClient(app)

GOAL = "Learn DNS"
TOPIC = {"title": "Caching and TTLs", "objective": "Predict when a cached answer is dropped.", "known": False}


def test_reel_prompt_example_keeps_answers_aligned_after_shuffling():
    from agent.graph import REEL_PROMPT

    example = next(line for line in REEL_PROMPT.splitlines() if line.startswith('{"teaching_version":'))
    lesson = main.usable_reel(json.loads(example))
    draft = lesson.new_draft()
    for original, shuffled in zip(lesson.timeline[1:], draft["timeline"][1:], strict=True):
        assert original.answer == 0
        assert shuffled["options"][shuffled["answer"]] == original.options[0]
        assert shuffled["distractor_for"][shuffled["answer"]] is None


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


def reel(**overrides):
    data = {
        "teaching_version": 2,
        "reel": True,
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
        ],
        "next": ["How does a CDN refresh an image?", "What happens when two copies exist?"],
    }
    return {**data, **overrides}


def v1_lesson(reel_flag=True):
    scene = copy.deepcopy(reel()["timeline"][0]["scene"])
    parts = [{"prose": f"Part {i}.", "scene": copy.deepcopy(scene)} for i in range(3)]
    parts.append({"prose": "Last.", "teachBack": "Explain TTL."})
    return {
        **({"reel": True} if reel_flag else {}),
        "objective": "Explain TTL.",
        "misconception": "Answers never expire.",
        "teach_back_rubric": ["A.", "B.", "C."],
        "parts": parts,
        "check": [
            {"question": "Q1?", "options": ["a", "b", "c", "d"], "explanation": "E.", "answer": 0},
            {"question": "Q2?", "options": ["a", "b", "c", "d"], "explanation": "E.", "answer": 1},
        ],
    }


def rejects(mutate, match):
    data = reel()
    mutate(data)
    with pytest.raises(ValueError, match=match):
        episode.check_reel(data)


def test_valid_reel_passes_check_and_usable_reel():
    assert episode.check_reel(reel()) == reel()
    lesson = main.usable_reel(reel())
    assert lesson.reel is True and lesson.is_episode
    assert lesson.stored()["reel"] is True
    forced = reel()
    forced.pop("reel")
    assert main.usable_reel(forced).reel is True


def test_reel_rejects_two_concepts():
    def add(data):
        data["concepts"].append({**data["concepts"][0], "id": "c2", "name": "Other"})
    rejects(add, r"exactly 1 concept")


def test_reel_rejects_wrong_pattern():
    rejects(lambda data: data["timeline"][0]["scene"].update(pattern="plot"), r"uses one of")
    with pytest.raises(ValueError):
        main.usable_reel(reel(timeline=[{**reel()["timeline"][0], "scene": {**reel()["timeline"][0]["scene"], "pattern": "plot"}}, *reel()["timeline"][1:]]))


def test_reel_rejects_three_beats():
    rejects(lambda data: data["timeline"][0]["scene"].update(beats=data["timeline"][0]["scene"]["beats"][:3]), r"4 to 6 beats")


def test_reel_rejects_seven_beats():
    def add(data):
        beats = data["timeline"][0]["scene"]["beats"]
        beats.extend([dict(beats[-1]), dict(beats[-1])])
    rejects(add, r"4 to 6 beats")


def test_reel_rejects_more_than_150_words():
    def long(data):
        for beat in data["timeline"][0]["scene"]["beats"]:
            beat["say"] = "TTL " + "word " * 40
    rejects(long, r"at most 150 words")


def test_reel_rejects_one_check():
    rejects(lambda data: data["timeline"].pop(1), r"segment, check, check")


def test_reel_rejects_three_checks():
    rejects(lambda data: data["timeline"].insert(3, check(1)), r"segment, check, check")


def test_reel_rejects_wrong_kinds():
    rejects(lambda data: data["timeline"].pop(), r"segment, check, check")
    rejects(
        lambda data: data["timeline"].__setitem__(2, {"kind": "teachback", "prompt": "Explain TTL."}),
        r"segment, check, check",
    )


def test_reel_accepts_legacy_teachback_timeline():
    legacy = reel()
    legacy["timeline"].append({"kind": "teachback", "prompt": "Explain what a TTL does."})
    assert episode.check_reel(legacy) == legacy
    assert main.usable_reel(legacy).reel is True


def test_reel_flag_rejected_on_v1_lesson():
    assert main.Lesson.model_validate(v1_lesson(reel_flag=False)).reel is None
    with pytest.raises(ValidationError, match="a reel is only an episode"):
        main.Lesson.model_validate(v1_lesson(reel_flag=True))
    with pytest.raises(ValueError, match="a reel is only an episode"):
        main.usable_reel(v1_lesson(reel_flag=False))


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


def test_reel_http_routes_are_disabled():
    body = {"project_id": 1, "topic_id": "step-2", "goal": GOAL, "topic": TOPIC}
    assert client.post("/api/reels", json=body).status_code == 404
    for path in (
        "/api/projects/1/lessons/step-2/reel-video",
        "/api/projects/1/lessons/step-2/reel-video/captions.vtt",
        "/api/projects/1/lessons/step-2/reel-video/status",
    ):
        assert client.post(path).status_code == 404
        assert client.get(path).status_code == 404


def test_stored_reel_lessons_remain_readable(stored, signed_in, monkeypatch):
    async def noop(*args, **kwargs):
        return None

    async def no_events(*args, **kwargs):
        return []

    monkeypatch.setattr(main, "warm_lesson", noop)
    monkeypatch.setattr(db, "read_lesson_events", no_events)
    stored[("user", 1, "step-2")] = main.usable_reel(reel()).new_draft()
    lesson = client.get("/api/projects/1/lessons/step-2")
    assert lesson.status_code == 200 and "reel" not in lesson.json()
    episode_response = client.get("/api/projects/1/lessons/step-2/episode")
    assert episode_response.status_code == 200
    assert "reel" not in episode_response.json()["episode"]
    assert stored[("user", 1, "step-2")]["reel"] is True


def test_reel_session_completes_after_both_checks():
    events = [
        {"type": "segment_done", "payload": {"index": 0}},
        {"type": "check_answered", "payload": {"index": 1, "choice": 0, "confidence": "fairly_sure"}},
        {"type": "check_answered", "payload": {"index": 2, "choice": 2, "confidence": "fairly_sure"}},
    ]
    session = episode.fold(reel(), events)
    assert session["phase"] == "complete"
    assert session["concepts"]["c1"]["status"] == "demonstrated"


def test_reel_legacy_session_completes_after_teachback():
    legacy = reel()
    legacy["timeline"].append({"kind": "teachback", "prompt": "Explain what a TTL does."})
    events = [
        {"type": "segment_done", "payload": {"index": 0}},
        {"type": "check_answered", "payload": {"index": 1, "choice": 0, "confidence": "fairly_sure"}},
        {"type": "check_answered", "payload": {"index": 2, "choice": 2, "confidence": "fairly_sure"}},
        {"type": "teachback_graded", "payload": {"ideas": [{"concept_id": "c1", "status": "present"}]}},
    ]
    session = episode.fold(legacy, events)
    assert session["phase"] == "complete"
    assert session["concepts"]["c1"]["status"] == "mastered"


def test_reel_wrong_final_check_detours_then_completes_after_advance():
    events = [
        {"type": "segment_done", "payload": {"index": 0}},
        {"type": "check_answered", "payload": {"index": 1, "choice": 0, "confidence": "fairly_sure"}},
        {"type": "check_answered", "payload": {"index": 2, "choice": 1, "confidence": "fairly_sure"}},
    ]
    session = episode.fold(reel(), events)
    assert session["phase"] == "detour"
    assert session["cursor"] == {"index": 2, "beat": 0}
    assert session["concepts"]["c1"]["status"] == "shaky"
    done = episode.fold(
        reel(),
        [*events, {"type": "reteach_answered", "payload": {"concept_id": "c1", "rung": 1, "correct": True, "advance": True}}],
    )
    assert done["phase"] == "complete"
    assert done["detour"] is None
    assert done["concepts"]["c1"]["status"] == "demonstrated"


def test_reel_wrong_answer_opens_detour_and_skip_advances():
    events = [
        {"type": "segment_done", "payload": {"index": 0}},
        {"type": "check_answered", "payload": {"index": 1, "choice": 1, "confidence": "fairly_sure"}},
    ]
    session = episode.fold(reel(), events)
    assert session["phase"] == "detour"
    assert session["concepts"]["c1"]["status"] == "shaky"
    skipped = episode.fold(
        reel(), [*events, {"type": "skip_shaky", "payload": {"concept_id": "c1"}}]
    )
    assert skipped["phase"] == "check"
    assert skipped["cursor"]["index"] == 2


def serve_review_source(monkeypatch, source):
    async def review_source(user_id, project_id):
        return source if (user_id, project_id) == ("user", 1) else None

    monkeypatch.setattr(db, "review_source", review_source)


def test_pre_question_returns_previous_done_topic_check(stored, signed_in, monkeypatch):
    lesson = reel()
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
    assert "answer" not in question and "distractor_for" not in question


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
