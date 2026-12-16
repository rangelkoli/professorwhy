"""Spaced review state for completed topics, scheduled by FSRS-6."""

from datetime import datetime, timedelta, timezone
from typing import Literal

from fsrs import Card, Rating, Scheduler, State

DESIRED_RETENTION = 0.9
# One deliberate first revision a few hours after the topic is completed, then long-term FSRS.
FIRST_REVIEW = timedelta(hours=4)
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


def start_card(now: datetime | None = None) -> dict:
    """A fresh card in Learning whose first revision is due FIRST_REVIEW from now."""
    return Card(due=(now or datetime.now(timezone.utc)) + FIRST_REVIEW).to_dict()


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


def review(card: dict | None, rating: Rating, now: datetime | None = None) -> dict:
    current = Card.from_dict(card) if card else Card()
    updated, _ = SCHEDULER.review_card(current, rating, review_datetime=now)
    return updated.to_dict()


def due_at(card: dict) -> datetime:
    return Card.from_dict(card).due


def is_due(card: dict | None, now: datetime | None = None) -> bool:
    if card is None:
        return True
    return due_at(card) <= (now or datetime.now(timezone.utc))


def state(card: dict | None, now: datetime | None = None) -> MemoryState:
    if card is None:
        return "solid"
    current = Card.from_dict(card)
    if current.state == State.Learning:
        return "learning"
    if current.state == State.Relearning:
        return "lapsed"
    if current.state == State.Review:
        retrievability = SCHEDULER.get_card_retrievability(current, now)
        if retrievability >= DESIRED_RETENTION:
            return "solid"
    return "fading"
