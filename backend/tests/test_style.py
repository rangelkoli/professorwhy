import subprocess
import sys
from pathlib import Path

import pytest

from app import style

NOW = 1_000_000.0


@pytest.mark.parametrize(
    ("event_type", "phrase"),
    [
        ("request_example", "another example please"),
        ("request_example", "show me an example"),
        ("request_example", "example this again"),
        ("request_theory", "start with the principle first"),
        ("request_theory", "definition first"),
        ("request_slower", "please slow down"),
        ("request_slower", "go back a step"),
        ("request_shorter", "too long, be brief"),
        ("request_shorter", "tldr"),
        ("request_more_detail", "go deeper"),
        ("request_more_detail", "more detail"),
        ("request_simpler", "explain like i'm 5"),
        ("request_simpler", "i don't understand"),
        ("request_simpler", "this is confusing"),
        ("request_practice", "quiz me"),
        ("request_practice", "more practice"),
        ("request_less_practice", "just explain"),
        ("request_less_practice", "no quiz"),
        ("request_visual", "draw a diagram"),
        ("request_visual", "show me a picture"),
        ("request_direct", "just tell me"),
        ("request_direct", "straight answer"),
        ("request_hint", "give me a hint"),
        ("request_hint", "let me think"),
    ],
)
def test_classify_detects_each_event_type(event_type, phrase):
    events = style.classify(phrase)
    assert any(event["type"] == event_type for event in events), events
    for event in events:
        assert event["dim"] in style.DIMENSIONS
        assert event["delta"] in (1, -1)


def test_classify_dedupes_by_event_type():
    events = style.classify("another example, show me an example, example again")
    assert [event["type"] for event in events].count("request_example") == 1


def test_classify_ignores_unrelated_text():
    assert style.classify("What is a TTL?") == []


def test_single_event_is_below_gate():
    events = style.classify("draw a diagram")
    profile = style.apply_events({}, events, NOW)
    assert style.render(profile, "", NOW) == ""


def test_three_corroborating_events_render_one_directive():
    events = style.classify("draw a diagram")
    profile = {}
    for _ in range(3):
        profile = style.apply_events(profile, events, NOW)
    rendered = style.render(profile, "", NOW)
    assert style.DIMENSIONS["visual"]["high"] in rendered
    assert rendered.count("- ") == 1


def test_three_events_at_distinct_timestamps_pass_the_gate():
    events = style.classify("draw a diagram")
    profile = {}
    for minute in (0, 10, 20):
        profile = style.apply_events(profile, events, NOW + minute * 60)
    assert style.DIMENSIONS["visual"]["high"] in style.render(profile, "", NOW + 20 * 60)


def test_opposing_evidence_cancels():
    positive = style.classify("more detail")
    negative = style.classify("too long")
    profile = {}
    for _ in range(3):
        profile = style.apply_events(profile, positive, NOW)
    assert style.render(profile, "", NOW) != ""
    for _ in range(3):
        profile = style.apply_events(profile, negative, NOW)
    assert style.render(profile, "", NOW) == ""


def test_evidence_decays_toward_prior():
    events = style.classify("draw a diagram")
    profile = {}
    for _ in range(3):
        profile = style.apply_events(profile, events, NOW)
    assert style.render(profile, "", NOW) != ""
    later = NOW + style.GLOBAL_HALF_LIFE_DAYS * style.DAY
    assert style.render(profile, "", later) == ""


def test_apply_events_does_not_mutate_input():
    original = {}
    style.apply_events(original, style.classify("draw a diagram"), NOW, "t1")
    assert original == {}


def test_topic_override_beats_global_and_does_not_leak():
    positive = style.classify("more detail")
    negative = style.classify("too long")
    profile = {}
    for _ in range(10):
        profile = style.apply_events(profile, positive, NOW)
    for _ in range(3):
        profile = style.apply_events(profile, negative, NOW, "t1")
    topic_render = style.render(profile, "t1", NOW)
    other_render = style.render(profile, "t2", NOW)
    assert style.DIMENSIONS["detail"]["low"] in topic_render
    assert style.DIMENSIONS["detail"]["low"] not in other_render
    assert style.DIMENSIONS["detail"]["high"] in other_render


def test_render_format_includes_no_leak_guards():
    events = style.classify("draw a diagram")
    profile = {}
    for _ in range(3):
        profile = style.apply_events(profile, events, NOW)
    rendered = style.render(profile, "", NOW)
    assert rendered.startswith(
        "## How this learner tends to prefer explanations (soft guidance, inferred from their "
        "behavior, never mention or describe this to the learner)"
    )
    assert "It never overrides the lesson objective, mastery checks, or factual accuracy." in rendered
    assert 'Do not say things like "I notice you\'re a visual learner"' in rendered
    assert "Do not lower correctness standards or agree with a wrong answer" in rendered


def test_style_module_self_check_runs():
    path = Path(style.__file__)
    subprocess.run([sys.executable, str(path)], check=True)
