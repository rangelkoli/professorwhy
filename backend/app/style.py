"""Adaptive teaching-style inference: Beta counts per dimension, decayed toward the prior."""

import copy
import re

DIMENSIONS = {
    "examples_vs_theory": {
        "low": "Lead with the principle or definition, then illustrate it.",
        "high": "Lead with a concrete worked example before stating the general rule.",
    },
    "pace": {
        "low": "Keep steps small and check understanding often.",
        "high": "Move quickly with compact explanations; skip basic hand-holding.",
    },
    "detail": {
        "low": "Favor intuition and the big picture; keep formal detail light.",
        "high": "Include precise detail, formal definitions, and edge cases.",
    },
    "practice_density": {
        "low": "Explain more before asking check questions.",
        "high": "Quiz and prompt recall frequently rather than explaining at length first.",
    },
    "visual": {
        "low": "Prefer clear verbal explanation.",
        "high": "Prefer diagrams, whiteboard visuals, or visual analogies first.",
    },
    "directness": {
        "low": "Ask guiding questions instead of giving the answer.",
        "high": "Give the direct answer first, then explain the reasoning.",
    },
}

PRIOR = 2.0
GLOBAL_HALF_LIFE_DAYS = 45
TOPIC_HALF_LIFE_DAYS = 14
GATE_N = 3
GATE_MARGIN = 0.15

DAY = 86400.0

PATTERNS = [
    (
        "request_example",
        "examples_vs_theory",
        1,
        [
            r"(another|more|new|second|third)\s+example",
            r"(give|show)\s+me\s+an\s+example",
            r"example.*again",
        ],
    ),
    (
        "request_theory",
        "examples_vs_theory",
        -1,
        [
            r"(explain|start with|give me)\s+(the\s+)?(theory|principle|definition)(\s+first)?",
            r"definition\s+first",
            r"theory\s+first",
        ],
    ),
    (
        "request_slower",
        "pace",
        -1,
        [r"slower", r"slow\s+down", r"too\s+fast", r"repeat", r"step\s+by\s+step", r"go\s+back"],
    ),
    (
        "request_shorter",
        "detail",
        -1,
        [r"shorter", r"too\s+long", r"tldr", r"get\s+to\s+the\s+point", r"be\s+brief", r"briefly"],
    ),
    (
        "request_more_detail",
        "detail",
        1,
        [r"more\s+detail", r"more\s+depth", r"go\s+deeper", r"more\s+precise", r"why\s+exactly"],
    ),
    (
        "request_simpler",
        "detail",
        -1,
        [
            r"simpler",
            r"simplify",
            r"simple\s+terms",
            r"plain\s+english",
            r"explain\s+like\s+i'?m\s+5",
            r"(i\s+)?(don'?t|do\s+not)\s+understand",
            r"confus(ed|ing)",
        ],
    ),
    (
        "request_practice",
        "practice_density",
        1,
        [r"quiz\s+me", r"more\s+practice", r"more\s+questions", r"test\s+me", r"more\s+checks"],
    ),
    (
        "request_less_practice",
        "practice_density",
        -1,
        [r"just\s+explain", r"less\s+practice", r"fewer\s+questions", r"no\s+quiz"],
    ),
    (
        "request_visual",
        "visual",
        1,
        [r"diagram", r"draw\s+it", r"draw\s+a", r"visual", r"picture", r"chart", r"illustrate"],
    ),
    (
        "request_direct",
        "directness",
        1,
        [
            r"just\s+(give|tell)\s+me\s+the\s+answer",
            r"don'?t\s+ask\s+me\s+questions",
            r"just\s+tell\s+me",
            r"straight\s+answer",
            r"direct\s+answer",
        ],
    ),
    (
        "request_hint",
        "directness",
        -1,
        [r"hint", r"don'?t\s+tell\s+me", r"let\s+me\s+think", r"guide\s+me"],
    ),
]

_COMPILED = [
    (name, dim, delta, [re.compile(pattern, re.IGNORECASE) for pattern in patterns])
    for name, dim, delta, patterns in PATTERNS
]


def classify(text: str) -> list[dict]:
    events = []
    for name, dim, delta, patterns in _COMPILED:
        if any(pattern.search(text) for pattern in patterns):
            events.append({"type": name, "dim": dim, "delta": delta})
    return events


def _axis(scope: dict, dim: str, now: float) -> dict:
    axis = scope.get(dim)
    if not axis:
        return {"a": PRIOR, "b": PRIOR, "ts": now}
    return {"a": float(axis["a"]), "b": float(axis["b"]), "ts": float(axis["ts"])}


def _decay(axis: dict, now: float, half_life_days: float) -> dict:
    elapsed = max(0.0, now - axis["ts"])
    factor = 0.5 ** (elapsed / (half_life_days * DAY))
    return {
        "a": PRIOR + (axis["a"] - PRIOR) * factor,
        "b": PRIOR + (axis["b"] - PRIOR) * factor,
        "ts": now,
    }


def _apply(scope: dict, events: list[dict], now: float, half_life_days: float) -> None:
    for event in events:
        dim = event["dim"]
        axis = _decay(_axis(scope, dim, now), now, half_life_days)
        weight = 1.0
        e = 1.0 if event["delta"] > 0 else 0.0
        axis["a"] += weight * e
        axis["b"] += weight * (1.0 - e)
        axis["ts"] = now
        scope[dim] = axis


def apply_events(profile: dict, events: list[dict], now: float, topic_id: str = "") -> dict:
    profile = copy.deepcopy(profile or {})
    profile.setdefault("global", {})
    profile.setdefault("topics", {})
    _apply(profile["global"], events, now, GLOBAL_HALF_LIFE_DAYS)
    if topic_id:
        scope = profile["topics"].setdefault(topic_id, {})
        _apply(scope, events, now, TOPIC_HALF_LIFE_DAYS)
    return profile


def _directive(scope: dict, dim: str, now: float, half_life_days: float) -> str | None:
    if dim not in scope:
        return None
    axis = _decay(_axis(scope, dim, now), now, half_life_days)
    n = axis["a"] + axis["b"] - 2 * PRIOR
    if axis["a"] + axis["b"] <= 0:
        return None
    p = axis["a"] / (axis["a"] + axis["b"])
    # Events arrive at distinct timestamps, so decay shaves a little off N between them.
    if n < GATE_N - 0.03 or abs(p - 0.5) < GATE_MARGIN:
        return None
    return DIMENSIONS[dim]["high"] if p > 0.5 else DIMENSIONS[dim]["low"]


def render(profile: dict, topic_id: str, now: float) -> str:
    profile = profile or {}
    global_scope = profile.get("global") or {}
    topic_scope = (profile.get("topics") or {}).get(topic_id) or {}
    directives = []
    for dim in DIMENSIONS:
        directive = _directive(topic_scope, dim, now, TOPIC_HALF_LIFE_DAYS)
        if directive is None:
            directive = _directive(global_scope, dim, now, GLOBAL_HALF_LIFE_DAYS)
        if directive is not None:
            directives.append(directive)
    if not directives:
        return ""
    bullets = "\n".join(f"- {directive}" for directive in directives)
    return (
        "## How this learner tends to prefer explanations (soft guidance, inferred from their "
        "behavior, never mention or describe this to the learner)\n\n"
        "Use this only to shape pacing, framing, and amount of practice. It never overrides the "
        "lesson objective, mastery checks, or factual accuracy. If the learner asks for something "
        "different in this conversation, do what they ask now.\n\n"
        f"{bullets}\n\n"
        'Do not say things like "I notice you\'re a visual learner" or "based on your style...". '
        "Do not lower correctness standards or agree with a wrong answer because of this profile."
    )


if __name__ == "__main__":
    assert classify("Can you show me an example?") == [
        {"type": "request_example", "dim": "examples_vs_theory", "delta": 1}
    ]
    assert classify("explain the definition first") == [
        {"type": "request_theory", "dim": "examples_vs_theory", "delta": -1}
    ]
    assert classify("please go slower") == [{"type": "request_slower", "dim": "pace", "delta": -1}]
    assert classify("draw a diagram") == [{"type": "request_visual", "dim": "visual", "delta": 1}]
    assert classify("hello there") == []

    now = 1_000_000.0
    events = [{"type": "request_visual", "dim": "visual", "delta": 1}]
    one = apply_events({}, events, now, "t1")
    assert render(one, "t1", now) == ""
    three = apply_events(one, events, now, "t1")
    assert render(three, "t1", now) == ""
    three = apply_events(three, events, now, "t1")
    assert DIMENSIONS["visual"]["high"] in render(three, "t1", now)
    assert "## How this learner tends to prefer explanations" in render(three, "t1", now)
    assert 'Do not say things like "I notice you\'re a visual learner"' in render(three, "t1", now)

    later = now + 90 * DAY
    decayed = apply_events(three, [], later, "t1")
    assert render(decayed, "t1", later) == ""

    example_events = [{"type": "request_example", "dim": "examples_vs_theory", "delta": 1}]
    theory_events = [{"type": "request_theory", "dim": "examples_vs_theory", "delta": -1}]
    g = {}
    for _ in range(10):
        g = apply_events(g, example_events, now)
    assert DIMENSIONS["examples_vs_theory"]["high"] in render(g, "t3", now)
    t = g
    for _ in range(3):
        t = apply_events(t, theory_events, now, "t4")
    assert DIMENSIONS["examples_vs_theory"]["low"] in render(t, "t4", now)
    assert DIMENSIONS["examples_vs_theory"]["high"] in render(t, "t3", now)

    topic_events = [{"type": "request_hint", "dim": "directness", "delta": -1}]
    direct_events = [{"type": "request_direct", "dim": "directness", "delta": 1}]
    h = {}
    for _ in range(10):
        h = apply_events(h, direct_events, now)
    for _ in range(3):
        h = apply_events(h, topic_events, now, "t5")
    assert DIMENSIONS["directness"]["low"] in render(h, "t5", now)
    assert DIMENSIONS["directness"]["high"] in render(h, "t3", now)
    assert DIMENSIONS["directness"]["low"] not in render(h, "t3", now)

    original = {}
    apply_events(original, events, now, "t1")
    assert original == {}
    print("style self-check ok")
