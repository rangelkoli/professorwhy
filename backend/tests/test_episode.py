import copy

import pytest

from app import episode


def segment(title, teaches, uses=(), says=None):
    return {
        "kind": "segment",
        "title": title,
        "prose": f"{title}.",
        "teaches": list(teaches),
        "uses": list(uses),
        "scene": {"pattern": "flow", "data": {}, "beats": [{"say": line} for line in (says or [title])]},
    }


def check(assesses, question="Which is right?", answer=1):
    return {
        "kind": "check",
        "assesses": list(assesses),
        "question": question,
        "options": ["one", "two", "three", "four"],
        "explanation": "Because.",
        "answer": answer,
        "distractor_for": ["a", None, "c", "d"],
    }


def make_episode():
    return {
        "teaching_version": 2,
        "objective": "Explain cache expiry.",
        "misconception": "Caches keep answers forever.",
        "concepts": [
            {"id": "c1", "name": "TTL", "aliases": ["time to live"], "plain": "p", "analogy_seed": "milk", "must_say": "m1"},
            {"id": "c2", "name": "stale answer", "plain": "p", "analogy_seed": "bread", "must_say": "m2"},
        ],
        "prior": ["dns-resolver"],
        "timeline": [
            segment("Saved answers", ["c1"], ["dns-resolver"], ["A resolver saves an answer.", "Its time to live counts down."]),
            check(["c1"]),
            segment("Going stale", ["c2"], ["c1"], ["When the TTL ends it is a stale answer."]),
            check(["c2"], "What happens when the clock runs out?", answer=2),
            {"kind": "teachback", "prompt": "Explain it to a friend."},
        ],
        "sublessons": [{"title": "Saving", "start": 0, "end": 1}, {"title": "Expiry", "start": 2, "end": 4}],
    }


EP = make_episode()


def ev(kind, **payload):
    return {"type": kind, "payload": payload}


def rejects(mutate, match):
    ep = make_episode()
    mutate(ep)
    with pytest.raises(ValueError, match=match):
        episode.check_order(ep)


def test_a_well_ordered_episode_passes():
    assert episode.check_order(make_episode()) == EP


def test_i1_concept_introduced_twice():
    rejects(lambda ep: ep["timeline"][2]["teaches"].append("c1"), r"item 2: I1")


def test_i1_concept_never_introduced():
    def drop(ep):
        ep["timeline"][2]["teaches"] = []
    rejects(drop, r"I1 concept 'c2' is never introduced")


def test_i2_uses_a_concept_before_it_is_taught():
    rejects(lambda ep: ep["timeline"][0]["uses"].append("c2"), r"item 0: I2")


def test_i2_uses_something_that_is_not_prior():
    rejects(lambda ep: ep["timeline"][0]["uses"].append("http"), r"item 0: I2 uses 'http'")


def test_i3_check_assesses_a_concept_taught_later():
    rejects(lambda ep: ep["timeline"][1]["assesses"].append("c2"), r"item 1: I3")


def test_i4_concept_never_assessed():
    def drop(ep):
        ep["timeline"][3]["assesses"] = ["c1"]
    rejects(drop, r"I4 concept 'c2' is never assessed")


def test_i4_teachback_must_be_last():
    def move(ep):
        ep["timeline"].insert(1, ep["timeline"].pop())
    rejects(move, r"item 1: I4")


def test_i4_timeline_must_end_with_teachback():
    rejects(lambda ep: ep["timeline"].pop(), r"I4 the timeline must end")


def test_i5_check_names_a_later_concept():
    def leak(ep):
        ep["timeline"][1]["options"][2] = "It becomes a Stale Answer"
    rejects(leak, r"item 1: I5 names 'stale answer'")


def test_i6_segment_narration_never_names_its_concept():
    def mute(ep):
        ep["timeline"][0]["scene"]["beats"] = [{"say": "A resolver saves an answer."}]
    rejects(mute, r"item 0: I6")


def test_i6_alias_counts():
    ep = make_episode()
    assert "TTL" not in episode.say_text(ep["timeline"][0]["scene"])
    episode.check_order(ep)


def test_fresh_session():
    s = episode.fold(EP, [])
    assert s == {
        "cursor": {"index": 0, "beat": 0},
        "furthest": 0,
        "phase": "playing",
        "concepts": {
            "c1": {"status": "unseen", "lucky": False, "misconception": False, "rung": 0, "analogies": []},
            "c2": {"status": "unseen", "lucky": False, "misconception": False, "rung": 0, "analogies": []},
        },
        "detour": None,
    }


def test_segment_done_teaches_and_reaches_the_check():
    s = episode.fold(EP, [ev("segment_done", index=0)])
    assert s["concepts"]["c1"]["status"] == "taught"
    assert s["cursor"] == {"index": 1, "beat": 0}
    assert s["furthest"] == 1
    assert s["phase"] == "check"


def test_i7_check_before_its_segment_is_done():
    events = [ev("seek", index=0, beat=0), ev("check_answered", index=1, choice=1, confidence="certain")]
    with pytest.raises(ValueError, match="past the furthest"):
        episode.fold(EP, events)
    ep = make_episode()
    events = [ev("segment_done", index=0), ev("segment_done", index=1)]
    with pytest.raises(ValueError, match="not a segment"):
        episode.fold(ep, events)


def test_i7_check_rejected_until_every_teaching_segment_is_done():
    ep = make_episode()
    ep["timeline"][3]["assesses"] = ["c1", "c2"]
    events = [ev("segment_done", index=0), ev("check_answered", index=1, choice=1, confidence="certain")]
    events.append(ev("seek", index=1, beat=0))
    s = episode.fold(ep, events)
    assert s["furthest"] == 2
    with pytest.raises(ValueError, match="event 4 \\(check_answered\\)"):
        episode.fold(ep, events + [ev("seek", index=2, beat=0), ev("check_answered", index=3, choice=2, confidence="certain")])


def test_correct_sure_answer_demonstrates():
    s = episode.fold(EP, [ev("segment_done", index=0), ev("check_answered", index=1, choice=1, confidence="fairly_sure")])
    assert s["concepts"]["c1"] == {
        "status": "demonstrated",
        "lucky": False,
        "misconception": False,
        "rung": 0,
        "analogies": [],
    }
    assert s["cursor"] == {"index": 2, "beat": 0}
    assert s["phase"] == "playing"


def test_correct_guess_is_lucky_and_stays_taught():
    s = episode.fold(EP, [ev("segment_done", index=0), ev("check_answered", index=1, choice=1, confidence="guessing")])
    assert s["concepts"]["c1"]["status"] == "taught"
    assert s["concepts"]["c1"]["lucky"] is True
    assert s["cursor"]["index"] == 2


def test_wrong_answer_opens_a_detour_at_the_check():
    s = episode.fold(EP, [ev("segment_done", index=0), ev("check_answered", index=1, choice=0, confidence="certain")])
    assert s["concepts"]["c1"]["status"] == "shaky"
    assert s["detour"] == {"concept": "c1", "rung": 1, "return_to": {"index": 1, "beat": 0}}
    assert s["phase"] == "detour"
    assert s["cursor"] == {"index": 1, "beat": 0}


def test_bad_check_payloads():
    base = [ev("segment_done", index=0)]
    for bad in (
        ev("check_answered", index=1, choice=4, confidence="certain"),
        ev("check_answered", index=1, choice=1, confidence="sure"),
        ev("check_answered", index=1, choice=True, confidence="certain"),
        ev("check_answered", index=1),
        {"type": "check_answered"},
        ev("nope"),
    ):
        with pytest.raises(ValueError, match="event 1"):
            episode.fold(EP, base + [bad])


def test_confused_defaults_to_the_concept_being_taught():
    s = episode.fold(EP, [ev("confused", index=0, beat=1)])
    assert s["concepts"]["c1"]["status"] == "shaky"
    assert s["detour"] == {"concept": "c1", "rung": 1, "return_to": {"index": 0, "beat": 1}}
    assert s["cursor"] == {"index": 0, "beat": 1}


def test_confused_keeps_demonstrated_and_honours_an_explicit_concept():
    events = [ev("segment_done", index=0), ev("check_answered", index=1, choice=1, confidence="certain")]
    s = episode.fold(EP, events + [ev("confused", index=2, beat=0, concept_id="c1")])
    assert s["concepts"]["c1"]["status"] == "demonstrated"
    assert s["detour"]["concept"] == "c1"
    with pytest.raises(ValueError, match="unknown concept"):
        episode.fold(EP, events + [ev("confused", index=2, beat=0, concept_id="zz")])


def test_reteach_ladder_climbs_then_hands_off():
    events = [ev("segment_done", index=0), ev("check_answered", index=1, choice=0, confidence="certain")]
    events.append(ev("reteach_shown", concept_id="c1", rung=1, analogy="milk carton"))
    s = episode.fold(EP, events)
    assert s["concepts"]["c1"]["rung"] == 1
    assert s["concepts"]["c1"]["analogies"] == ["milk carton"]
    events.append(ev("reteach_answered", concept_id="c1", rung=1, choice=0, correct=False))
    assert episode.fold(EP, events)["detour"]["rung"] == 2
    events.append(ev("reteach_answered", concept_id="c1", rung=2, choice=0, correct=False))
    events.append(ev("reteach_answered", concept_id="c1", rung=3, choice=0, correct=False))
    s = episode.fold(EP, events)
    assert s["phase"] == "handoff"
    assert s["detour"]["rung"] == 3


def test_reteach_correct_returns_to_the_check():
    events = [ev("segment_done", index=0), ev("check_answered", index=1, choice=0, confidence="certain")]
    events.append(ev("reteach_answered", concept_id="c1", rung=1, choice=2, correct=True))
    s = episode.fold(EP, events)
    assert s["concepts"]["c1"]["status"] == "demonstrated"
    assert s["detour"] is None
    assert s["cursor"] == {"index": 1, "beat": 0}
    assert s["furthest"] == 1
    assert s["phase"] == "check"


def test_reteach_advance_moves_past_the_missed_check():
    events = [ev("segment_done", index=0), ev("check_answered", index=1, choice=0, confidence="certain")]
    events.append(ev("reteach_answered", concept_id="c1", rung=1, choice=2, correct=True, advance=True))
    s = episode.fold(EP, events)
    assert s["concepts"]["c1"]["status"] == "demonstrated"
    assert s["detour"] is None
    assert s["cursor"] == {"index": 2, "beat": 0}
    assert s["furthest"] == 2
    events += [ev("segment_done", index=2), ev("check_answered", index=3, choice=2, confidence="certain")]
    s = episode.fold(EP, events)
    assert s["concepts"]["c2"]["status"] == "demonstrated"
    assert s["cursor"] == {"index": 4, "beat": 0}
    assert s["phase"] == "teachback"


def test_reteach_advance_wrong_keeps_the_ladder():
    events = [ev("segment_done", index=0), ev("check_answered", index=1, choice=0, confidence="certain")]
    events.append(ev("reteach_answered", concept_id="c1", rung=1, choice=0, correct=False, advance=True))
    s = episode.fold(EP, events)
    assert s["detour"]["rung"] == 2
    assert s["cursor"] == {"index": 1, "beat": 0}
    assert s["furthest"] == 1
    assert s["concepts"]["c1"]["status"] == "shaky"
    events.append(ev("reteach_answered", concept_id="c1", rung=2, choice=0, correct=False, advance=True))
    events.append(ev("reteach_answered", concept_id="c1", rung=3, choice=0, correct=False, advance=True))
    s = episode.fold(EP, events)
    assert s["phase"] == "handoff"


def test_reteach_advance_must_be_a_boolean():
    events = [ev("segment_done", index=0), ev("check_answered", index=1, choice=0, confidence="certain")]
    with pytest.raises(ValueError, match="advance must be a boolean"):
        episode.fold(EP, events + [ev("reteach_answered", concept_id="c1", rung=1, choice=2, correct=True, advance="yes")])


def test_reteach_answered_without_a_detour_is_illegal():
    with pytest.raises(ValueError, match="no detour"):
        episode.fold(EP, [ev("reteach_answered", concept_id="c1", rung=1, choice=0, correct=True)])


def play_to_teachback():
    return [
        ev("segment_done", index=0),
        ev("check_answered", index=1, choice=1, confidence="certain"),
        ev("segment_done", index=2),
        ev("check_answered", index=3, choice=2, confidence="certain"),
    ]


def test_teachback_with_every_idea_completes():
    events = play_to_teachback()
    assert episode.fold(EP, events)["phase"] == "teachback"
    ideas = [{"concept_id": "c1", "status": "present"}, {"concept_id": "c2", "status": "present"}]
    s = episode.fold(EP, events + [ev("teachback_graded", ideas=ideas)])
    assert s["phase"] == "complete"
    assert {c["status"] for c in s["concepts"].values()} == {"mastered"}


def test_teachback_gap_detours_and_mastered_never_drops():
    events = play_to_teachback()
    ideas = [{"concept_id": "c1", "status": "present"}, {"concept_id": "c2", "status": "contradicted"}]
    events.append(ev("teachback_graded", ideas=ideas))
    s = episode.fold(EP, events)
    assert s["concepts"]["c1"]["status"] == "mastered"
    assert s["concepts"]["c2"]["status"] == "shaky"
    assert s["detour"] == {"concept": "c2", "rung": 1, "return_to": {"index": 4, "beat": 0}}
    events += [
        ev("skip_shaky", concept_id="c2"),
        ev("confused", index=0, beat=0, concept_id="c1"),
        ev("teachback_graded", ideas=[{"concept_id": "c1", "status": "missing"}]),
    ]
    assert episode.fold(EP, events)["concepts"]["c1"]["status"] == "mastered"


def test_handoff_then_skip_shaky_moves_past_the_check():
    events = [ev("segment_done", index=0), ev("check_answered", index=1, choice=0, confidence="certain")]
    assert episode.fold(EP, events + [ev("handoff", concept_id="c1")])["phase"] == "handoff"
    s = episode.fold(EP, events + [ev("handoff", concept_id="c1"), ev("skip_shaky", concept_id="c1")])
    assert s["phase"] == "playing"
    assert s["detour"] is None
    assert s["concepts"]["c1"]["status"] == "shaky"
    assert s["cursor"] == {"index": 2, "beat": 0}


def test_seek_is_capped_at_furthest():
    events = [ev("segment_done", index=0)]
    assert episode.fold(EP, events + [ev("seek", index=0, beat=2)])["cursor"] == {"index": 0, "beat": 2}
    with pytest.raises(ValueError, match="past the furthest"):
        episode.fold(EP, events + [ev("seek", index=2, beat=0)])


def test_fold_does_not_mutate_the_episode():
    ep = make_episode()
    before = copy.deepcopy(ep)
    episode.fold(ep, play_to_teachback())
    assert ep == before


def short(chunk, assesses, prompt="Explain TTL in your own words.", rubric=("It counts down.",)):
    return {
        "kind": "short",
        "chunk": chunk,
        "assesses": list(assesses),
        "prompt": prompt,
        "rubric": list(rubric),
    }


def make_chunked():
    return {
        "concepts": [
            {"id": "c1", "name": "TTL", "aliases": ["time to live"], "plain": "p", "analogy_seed": "milk", "must_say": "m1"},
            {"id": "c2", "name": "stale answer", "plain": "p", "analogy_seed": "bread", "must_say": "m2"},
        ],
        "prior": ["dns-resolver"],
        "chunks": [
            {"id": "k1", "teaches": ["c1"]},
            {"id": "k2", "teaches": ["c2"]},
        ],
        "timeline": [
            {**segment("Saved answers", ["c1"], ["dns-resolver"], ["A resolver saves an answer.", "Its time to live counts down."]), "chunk": "k1"},
            {**check(["c1"]), "chunk": "k1"},
            short("k1", ["c1"]),
            {**segment("Going stale", ["c2"], ["c1"], ["When the TTL ends it is a stale answer."]), "chunk": "k2"},
            {**check(["c2"], "What happens when the clock runs out?", answer=2), "chunk": "k2"},
        ],
    }


def make_short_episode():
    ep = make_episode()
    ep["timeline"] = [
        ep["timeline"][0],
        ep["timeline"][1],
        short("k1", ["c1"]),
        ep["timeline"][2],
        ep["timeline"][3],
        short("k2", ["c2"], prompt="Explain what happens when the clock runs out."),
        ep["timeline"][4],
    ]
    return ep


def test_prefix_accepts_segment_check_short():
    assert episode.check_prefix(make_chunked()) is not None


def test_prefix_rejects_short_assessing_another_chunks_concept():
    ep = make_chunked()
    ep["timeline"][2]["assesses"] = ["c2"]
    with pytest.raises(ValueError, match=r"item 2: I3 short assesses 'c2', not taught by chunk 'k1'"):
        episode.check_prefix(ep)


def test_prefix_rejects_short_naming_a_later_concept():
    ep = make_chunked()
    ep["timeline"][2]["rubric"] = ["It becomes a stale answer."]
    with pytest.raises(ValueError, match=r"item 2: I5 names 'stale answer'"):
        episode.check_prefix(ep)


def test_prefix_rejects_wrong_chunk_kind_order():
    ep = make_chunked()
    ep["timeline"][1], ep["timeline"][2] = ep["timeline"][2], ep["timeline"][1]
    with pytest.raises(ValueError, match=r"chunk 'k1' must have one segment then one check"):
        episode.check_prefix(ep)


def test_check_order_still_rejects_short_as_unknown_kind():
    ep = make_short_episode()
    with pytest.raises(ValueError, match=r"item 2: unknown kind 'short'"):
        episode.check_order(ep)


def test_check_order_accepts_short_when_allowed():
    ep = make_short_episode()
    assert episode.check_order(ep, allow_short=True) == ep


def test_check_order_short_path_counts_assessment():
    ep = make_short_episode()
    ep["timeline"][4]["assesses"] = ["c1"]
    assert episode.check_order(ep, allow_short=True) == ep
    ep["timeline"][5]["assesses"] = ["c1"]
    with pytest.raises(ValueError, match=r"I4 concept 'c2' is never assessed"):
        episode.check_order(ep, allow_short=True)


def test_short_correct_demonstrates_and_advances():
    ep = make_short_episode()
    events = [ev("segment_done", index=0), ev("check_answered", index=1, choice=1, confidence="certain")]
    assert episode.fold(ep, events)["phase"] == "short"
    s = episode.fold(ep, events + [ev("short_answered", index=2, correct=True)])
    assert s["concepts"]["c1"]["status"] == "demonstrated"
    assert s["concepts"]["c1"]["misconception"] is False
    assert s["cursor"] == {"index": 3, "beat": 0}
    assert s["furthest"] == 3
    assert s["phase"] == "playing"
    assert s["detour"] is None


def test_confident_wrong_does_not_flag_a_mastered_concept():
    ep = make_episode()
    events = play_to_teachback() + [
        ev("teachback_graded", ideas=[{"concept_id": "c1", "status": "present"}, {"concept_id": "c2", "status": "present"}])
    ]
    assert episode.fold(ep, events)["phase"] == "complete"
    s = episode.fold(ep, events + [ev("seek", index=1, beat=0), ev("check_answered", index=1, choice=0, confidence="certain")])
    assert s["concepts"]["c1"]["status"] == "mastered"
    assert s["concepts"]["c1"]["misconception"] is False


def test_short_wrong_opens_detour_at_the_short():
    ep = make_short_episode()
    events = [ev("segment_done", index=0), ev("check_answered", index=1, choice=1, confidence="certain")]
    s = episode.fold(ep, events + [ev("short_answered", index=2, correct=False)])
    assert s["concepts"]["c1"]["status"] == "shaky"
    assert s["detour"] == {"concept": "c1", "rung": 1, "return_to": {"index": 2, "beat": 0}}
    assert s["cursor"] == {"index": 2, "beat": 0}
    assert s["phase"] == "detour"


def test_short_rejected_before_teaching_segment_is_done():
    ep = {
        "concepts": EP["concepts"],
        "timeline": [
            EP["timeline"][0],
            {**short("k1", ["c1", "c2"]), "index": 1},
            EP["timeline"][2],
            EP["timeline"][4],
        ],
    }
    events = [ev("segment_done", index=0), ev("short_answered", index=1, correct=True)]
    with pytest.raises(ValueError, match=r"event 1 \(short_answered\): I7 segments \[2\]"):
        episode.fold(ep, events)


def test_short_rejects_bad_payloads():
    ep = make_short_episode()
    base = [ev("segment_done", index=0), ev("check_answered", index=1, choice=1, confidence="certain")]
    for bad in (
        ev("short_answered", index=2, correct=1),
        ev("short_answered", index=2),
        ev("short_answered", index=1, correct=True),
        ev("short_answered", index=3, correct=True),
    ):
        with pytest.raises(ValueError, match="event 2"):
            episode.fold(ep, base + [bad])


def test_confident_wrong_sets_misconception_and_clears_on_correct():
    events = [ev("segment_done", index=0), ev("check_answered", index=1, choice=0, confidence="certain")]
    s = episode.fold(EP, events)
    assert s["concepts"]["c1"]["misconception"] is True
    s = episode.fold(EP, events + [ev("check_answered", index=1, choice=1, confidence="certain")])
    assert s["concepts"]["c1"]["status"] == "demonstrated"
    assert s["concepts"]["c1"]["misconception"] is False


def test_fairly_sure_wrong_does_not_set_misconception():
    s = episode.fold(EP, [ev("segment_done", index=0), ev("check_answered", index=1, choice=0, confidence="fairly_sure")])
    assert s["concepts"]["c1"]["misconception"] is False


def test_teachback_gaps_put_misconceptions_first():
    events = [
        ev("segment_done", index=0),
        ev("check_answered", index=1, choice=1, confidence="fairly_sure"),
        ev("segment_done", index=2),
        ev("check_answered", index=3, choice=0, confidence="certain"),
    ]
    s = episode.fold(EP, events)
    assert s["concepts"]["c1"]["misconception"] is False
    assert s["concepts"]["c2"]["misconception"] is True
    ideas = [{"concept_id": "c1", "status": "missing"}, {"concept_id": "c2", "status": "missing"}]
    s = episode.fold(EP, events + [ev("teachback_graded", ideas=ideas)])
    assert s["detour"] == {"concept": "c2", "rung": 1, "return_to": {"index": 4, "beat": 0}}
    ideas = [{"concept_id": "c1", "status": "missing"}, {"concept_id": "c2", "status": "present"}]
    s = episode.fold(EP, events + [ev("teachback_graded", ideas=ideas)])
    assert s["concepts"]["c2"]["status"] == "mastered"
    assert s["concepts"]["c2"]["misconception"] is False


def test_guessing_right_does_not_demonstrate_or_clear_misconception():
    events = [
        ev("segment_done", index=0),
        ev("check_answered", index=1, choice=0, confidence="certain"),
        ev("check_answered", index=1, choice=1, confidence="guessing"),
    ]
    s = episode.fold(EP, events)
    assert s["concepts"]["c1"]["status"] == "shaky"
    assert s["concepts"]["c1"]["lucky"] is True
    assert s["concepts"]["c1"]["misconception"] is True


def test_chapters_and_transcript_helpers():
    assert episode.chapter_of(EP, 1) == 0
    assert episode.chapter_of(EP, 2) == 1
    assert episode.chapter_concepts(EP, 1) == ["c2"]
    no_chapters = {**EP, "sublessons": None}
    assert episode.chapter_concepts(no_chapters, 0) == ["c1", "c2"]
    assert [c["id"] for c in episode.allowed_concepts(EP, 1)] == ["c1"]
    assert episode.heard_transcript(EP, [[0, 1], [0, 0], [0, 1], [1, 0], [9, 9]]) == (
        "A resolver saves an answer.\nIts time to live counts down."
    )


def test_skip_shaky_advances_past_short_check():
    ep = make_episode()
    ep["timeline"].insert(2, short("k1", ["c1"]))
    events = [
        ev("segment_done", index=0),
        ev("check_answered", index=1, choice=1, confidence="certain"),
        ev("short_answered", index=2, correct=False),
        ev("skip_shaky", concept_id="c1"),
    ]
    s = episode.fold(ep, events)
    assert s["detour"] is None
    assert s["cursor"] == {"index": 3, "beat": 0}
    assert s["phase"] == "playing"


def test_reteach_advance_from_teachback_returns_to_teachback():
    events = play_to_teachback()
    events.append(
        ev(
            "teachback_graded",
            ideas=[{"concept_id": "c1", "status": "present"}, {"concept_id": "c2", "status": "missing"}],
        )
    )
    events.append(ev("reteach_answered", concept_id="c2", rung=1, choice=2, correct=True, advance=True))
    s = episode.fold(EP, events)
    assert s["detour"] is None
    assert s["cursor"] == {"index": len(EP["timeline"]) - 1, "beat": 0}
    assert s["phase"] == "teachback"
