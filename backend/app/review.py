"""Spaced review state for completed topics, scheduled by FSRS-6."""

from datetime import datetime, timezone
from typing import Literal

from fsrs import Card, Rating, Scheduler, State

DESIRED_RETENTION = 0.9
SCHEDULER = Scheduler(desired_retention=DESIRED_RETENTION)

MemoryState = Literal["solid", "fading", "lapsed"]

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
    if current.state == State.Relearning:
        return "lapsed"
    if current.state == State.Review:
        retrievability = SCHEDULER.get_card_retrievability(current, now)
        if retrievability >= DESIRED_RETENTION:
            return "solid"
    return "fading"
