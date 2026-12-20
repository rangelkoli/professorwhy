"""Spaced review state for completed topics, scheduled by FSRS-6."""

from datetime import datetime, timedelta, timezone
from typing import Literal

from fsrs import Card, Rating, Scheduler, State

DESIRED_RETENTION = 0.9
# One deliberate first revision a few hours after the topic is completed, then long-term FSRS.
FIRST_REVIEW = timedelta(hours=4)
QUIET_START_HOUR = 22
QUIET_END_HOUR = 7
SCHEDULER = Scheduler(
    desired_retention=DESIRED_RETENTION,
    learning_steps=(timedelta(minutes=10),),
    relearning_steps=(timedelta(minutes=10),),
)

MemoryState = Literal["learning", "solid", "fading", "lapsed"]

# Correct with a low-confidence guess earns Hard; a confident correct answer earns Good.
RATING_BY_CONFIDENCE = {
    "guessing": Rating.Hard,
    "fairly_sure": Rating.Good,
    "certain": Rating.Good,
}


def rating_for(correct: bool, confidence: str) -> Rating:
    if not correct:
        return Rating.Again
    return RATING_BY_CONFIDENCE[confidence]


def _outside_quiet_hours(due: datetime) -> datetime:
    if due.hour >= QUIET_START_HOUR:
        return due.replace(hour=QUIET_END_HOUR, minute=0, second=0, microsecond=0) + timedelta(days=1)
    if due.hour < QUIET_END_HOUR:
        return due.replace(hour=QUIET_END_HOUR, minute=0, second=0, microsecond=0)
    return due


def start_card(now: datetime | None = None) -> dict:
    """A fresh card in Learning whose first revision is due FIRST_REVIEW from now, shifted out of quiet hours."""
    now = now or datetime.now().astimezone()
    due = now + FIRST_REVIEW
    if now.utcoffset() not in (None, timedelta(0)):
        due = _outside_quiet_hours(due)
    return Card(due=due).to_dict()


def session_rating(
    checks: list[tuple[bool, str]],
    recall_score: int | None = None,
    recall_contradicted: bool = False,
) -> Rating:
    """The lowest rating across a revision session's checks and free recall.

    A skipped recall (score None) or a section with no rubric never lowers the rating.
    """
    ratings = [rating_for(correct, confidence) for correct, confidence in checks]
    if recall_contradicted:
        ratings.append(Rating.Again)
    elif recall_score is not None:
        ratings.append(Rating.Hard if recall_score < 50 else Rating.Good)
    return min(ratings, default=Rating.Good)


def reviewable(status: str | None, has_lesson: bool) -> bool:
    """A topic joins revision once it is done and has a stored lesson to quiz from."""
    return status == "done" and has_lesson


def _utc(now: datetime | None) -> datetime | None:
    if now is None:
        return None
    return now.replace(tzinfo=timezone.utc) if now.tzinfo is None else now.astimezone(timezone.utc)


def review(card: dict | None, rating: Rating, now: datetime | None = None) -> dict:
    current = Card.from_dict(card) if card else Card()
    updated, _ = SCHEDULER.review_card(current, rating, review_datetime=_utc(now))
    return updated.to_dict()


def due_at(card: dict) -> datetime:
    return Card.from_dict(card).due


def is_due(card: dict | None, now: datetime | None = None) -> bool:
    if card is None:
        return True
    return due_at(card) <= (_utc(now) or datetime.now(timezone.utc))


def strength(card: dict | None, now: datetime | None = None) -> int:
    if card is None:
        return 100
    retrievability = SCHEDULER.get_card_retrievability(
        Card.from_dict(card), _utc(now) or datetime.now(timezone.utc)
    )
    if retrievability is None:
        return 0
    return max(0, min(100, round(retrievability * 100)))


def state(card: dict | None, now: datetime | None = None) -> MemoryState:
    if card is None:
        return "solid"
    current = Card.from_dict(card)
    if current.state == State.Learning:
        return "learning"
    if current.state == State.Relearning:
        return "lapsed"
    if current.state == State.Review:
        retrievability = SCHEDULER.get_card_retrievability(current, _utc(now))
        if retrievability >= DESIRED_RETENTION:
            return "solid"
    return "fading"
