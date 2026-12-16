from datetime import datetime, timedelta, timezone

import pytest
from fsrs import Card, Rating, State

from app import review

NOW = datetime(2026, 12, 16, 12, tzinfo=timezone.utc)


def test_start_card_is_learning_and_due_in_four_hours():
    card = review.start_card(NOW)
    assert Card.from_dict(card).state == State.Learning
    assert review.due_at(card) == NOW + timedelta(hours=4)
    assert review.state(card, NOW) == "learning"
    assert not review.is_due(card, NOW)
    assert review.is_due(card, NOW + timedelta(hours=4))


def test_first_good_review_graduates_to_review():
    card = review.review(review.start_card(NOW), Rating.Good, NOW + timedelta(hours=4))
    assert Card.from_dict(card).state == State.Review
    assert review.due_at(card) - (NOW + timedelta(hours=4)) >= timedelta(days=1)


def test_first_again_and_hard_stay_learning_with_short_steps():
    start = review.start_card(NOW)
    at = NOW + timedelta(hours=4)
    again = review.review(start, Rating.Again, at)
    hard = review.review(start, Rating.Hard, at)
    assert (review.state(again, at), review.due_at(again) - at) == ("learning", timedelta(minutes=10))
    assert (review.state(hard, at), review.due_at(hard) - at) == ("learning", timedelta(minutes=15))
    assert review.state(review.review(start, Rating.Good, at), at) == "solid"


def test_legacy_review_without_a_card_graduates_on_good():
    card = review.review(None, Rating.Good, NOW)
    assert Card.from_dict(card).state == State.Review
    assert review.due_at(card) - NOW >= timedelta(days=1)


def test_state_per_fsrs_state():
    assert review.state(None) == "solid"
    solid = review.review(None, Rating.Good, NOW)
    assert review.state(solid, NOW) == "solid"
    assert review.state(solid, NOW + timedelta(days=30)) == "fading"
    assert review.state(review.review(solid, Rating.Again, NOW), NOW) == "lapsed"


@pytest.mark.parametrize(
    "checks,score,contradicted,expected",
    [
        ([(True, "certain"), (True, "fairly_sure")], None, False, Rating.Good),
        ([(True, "certain"), (True, "guessing")], None, False, Rating.Hard),
        ([(True, "certain"), (False, "guessing")], None, False, Rating.Again),
        ([(True, "certain")], 100, False, Rating.Good),
        ([(True, "certain")], 50, False, Rating.Good),
        ([(True, "certain")], 49, False, Rating.Hard),
        ([(True, "certain")], 0, False, Rating.Hard),
        ([(True, "certain")], 100, True, Rating.Again),
        ([(True, "guessing")], 100, False, Rating.Hard),
        ([(False, "certain")], 100, False, Rating.Again),
        ([(True, "certain")], None, False, Rating.Good),
        ([], 20, False, Rating.Hard),
    ],
)
def test_session_rating_is_the_minimum(checks, score, contradicted, expected):
    assert review.session_rating(checks, score, contradicted) == expected


def test_reviewable_needs_done_and_a_lesson():
    assert review.reviewable("done", True)
    assert not review.reviewable("done", False)
    assert not review.reviewable("current", True)
    assert not review.reviewable(None, True)
