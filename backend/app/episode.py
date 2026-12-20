"""Episode (lesson v2) ordering rules and the learner session folded from events. Pure: dicts in, dicts out."""

import re

CONFIDENCE = ("guessing", "fairly_sure", "certain")
IDEA_STATUSES = ("present", "missing", "contradicted")
PHASE_OF_KIND = {"segment": "playing", "check": "check", "short": "short", "teachback": "teachback"}


def say_text(scene: dict | None) -> str:
    return " ".join(beat.get("say", "") for beat in (scene or {}).get("beats") or [])


def _name_pattern(name: str) -> re.Pattern[str]:
    return re.compile(rf"(?<!\w){re.escape(name.strip())}(?!\w)", re.IGNORECASE)


def mentions(text: str, concept: dict) -> bool:
    names = [concept["name"], *(concept.get("aliases") or [])]
    return any(name.strip() and _name_pattern(name).search(text) for name in names)


def _mask_taught(text: str, concepts: dict, introduced: dict[str, int], index: int) -> str:
    """Drop names of concepts already introduced, so 'Stub resolver' does not count as 'resolver'."""
    masked = text
    names = sorted(
        (
            name
            for concept_id, at in introduced.items()
            if at <= index
            for name in [concepts[concept_id]["name"], *(concepts[concept_id].get("aliases") or [])]
            if name.strip()
        ),
        key=len,
        reverse=True,
    )
    for name in names:
        masked = _name_pattern(name).sub(" ", masked)
    return masked


def mentions_later(text: str, concepts: dict, introduced: dict[str, int], index: int) -> list[dict]:
    """Concepts introduced after `index` that the text names, ignoring names of already-taught concepts."""
    masked = _mask_taught(text, concepts, introduced, index)
    return [
        concepts[concept_id]
        for concept_id, at in introduced.items()
        if at > index and mentions(masked, concepts[concept_id])
    ]


def taught_at(ep: dict) -> dict[str, int]:
    """Concept id to the index of the segment that introduces it."""
    return {
        concept_id: index
        for index, item in enumerate(ep["timeline"])
        if item["kind"] == "segment"
        for concept_id in item["teaches"]
    }


def chapter_of(ep: dict, index: int) -> int:
    """The chapter holding a timeline index. Only `start` decides, so inclusive and exclusive `end` both work."""
    chapter = 0
    for number, sub in enumerate(ep.get("sublessons") or []):
        if sub["start"] <= index:
            chapter = number
    return chapter


def chapter_concepts(ep: dict, chapter: int) -> list[str]:
    """Concepts introduced in a chapter, in teaching order. Every concept when there are no chapters."""
    subs = ep.get("sublessons") or []
    if not subs:
        return [concept_id for concept_id, _ in sorted(taught_at(ep).items(), key=lambda pair: pair[1])]
    return [
        concept_id
        for concept_id, index in sorted(taught_at(ep).items(), key=lambda pair: pair[1])
        if chapter_of(ep, index) == chapter
    ]


def allowed_concepts(ep: dict, index: int) -> list[dict]:
    """Concepts a detour at this index may lean on: those introduced up to and including it."""
    seen = {concept_id for concept_id, at in taught_at(ep).items() if at <= index}
    return [concept for concept in ep["concepts"] if concept["id"] in seen]


def heard_transcript(ep: dict, heard: list) -> str:
    """The narration of the beats the learner actually heard, in timeline order."""
    timeline = ep["timeline"]
    lines = []
    for index, beat in sorted({(pair[0], pair[1]) for pair in heard}):
        if not 0 <= index < len(timeline) or timeline[index]["kind"] != "segment":
            continue
        beats = timeline[index]["scene"].get("beats") or []
        if 0 <= beat < len(beats):
            lines.append(beats[beat]["say"])
    return "\n".join(lines)


def concept_at(ep: dict, index: int, statuses: dict[str, str]) -> str | None:
    """The concept a learner most likely means when lost at this index."""
    item = ep["timeline"][index]
    if item["kind"] == "segment":
        if item["teaches"]:
            return item["teaches"][-1]
        used = [u for u in item.get("uses") or [] if statuses.get(u, "unseen") != "unseen"]
        if used:
            return used[-1]
    elif item["kind"] in ("check", "short"):
        return item["assesses"][0]
    earlier = [
        concept_id
        for concept_id, at in sorted(taught_at(ep).items(), key=lambda pair: pair[1])
        if at <= index and statuses.get(concept_id, "unseen") != "unseen"
    ]
    return earlier[-1] if earlier else None


def check_order(ep: dict, allow_short: bool = False, require_teachback: bool = True) -> dict:
    """The episode unchanged, or ValueError naming the timeline item and the broken invariant."""
    concepts = {concept["id"]: concept for concept in ep["concepts"]}
    if len(concepts) != len(ep["concepts"]):
        raise ValueError("concept ids must be unique")
    prior = set(ep.get("prior") or [])
    timeline = ep["timeline"]
    introduced: dict[str, int] = {}
    for index, item in enumerate(timeline):
        if item["kind"] != "segment":
            continue
        for concept_id in item["teaches"]:
            if concept_id not in concepts:
                raise ValueError(f"item {index}: teaches unknown concept {concept_id!r}")
            if concept_id in introduced:
                raise ValueError(
                    f"item {index}: I1 concept {concept_id!r} is already introduced by item {introduced[concept_id]}"
                )
            introduced[concept_id] = index
    for concept_id in concepts:
        if concept_id not in introduced:
            raise ValueError(f"I1 concept {concept_id!r} is never introduced by a segment")

    assessed: set[str] = set()
    for index, item in enumerate(timeline):
        kind = item["kind"]
        if kind == "segment":
            for used in item.get("uses") or []:
                if used in concepts:
                    if introduced[used] >= index:
                        raise ValueError(f"item {index}: I2 uses {used!r} before it is taught")
                elif used not in prior:
                    raise ValueError(f"item {index}: I2 uses {used!r}, which is neither a concept nor prior")
            said = say_text(item.get("scene"))
            for concept_id in item["teaches"]:
                if not mentions(said, concepts[concept_id]):
                    raise ValueError(f"item {index}: I6 narration never says {concepts[concept_id]['name']!r}")
        elif kind == "check":
            if not item["assesses"]:
                raise ValueError(f"item {index}: I3 a check assesses at least one concept")
            for concept_id in item["assesses"]:
                if concept_id not in concepts:
                    raise ValueError(f"item {index}: assesses unknown concept {concept_id!r}")
                if introduced[concept_id] > index:
                    raise ValueError(f"item {index}: I3 assesses {concept_id!r} before it is taught")
                assessed.add(concept_id)
            text = " ".join([item["question"], *item["options"]])
            for concept in mentions_later(text, concepts, introduced, index):
                raise ValueError(f"item {index}: I5 names {concept['name']!r}, taught later")
        elif kind == "short" and allow_short:
            if not item["assesses"]:
                raise ValueError(f"item {index}: I3 a short check assesses at least one concept")
            for concept_id in item["assesses"]:
                if concept_id not in concepts:
                    raise ValueError(f"item {index}: assesses unknown concept {concept_id!r}")
                if introduced[concept_id] > index:
                    raise ValueError(f"item {index}: I3 assesses {concept_id!r} before it is taught")
                assessed.add(concept_id)
            text = " ".join([item["prompt"], *(item.get("rubric") or [])])
            for concept in mentions_later(text, concepts, introduced, index):
                raise ValueError(f"item {index}: I5 names {concept['name']!r}, taught later")
        elif kind == "teachback":
            if index != len(timeline) - 1:
                raise ValueError(f"item {index}: I4 the teach-back must be last")
        else:
            raise ValueError(f"item {index}: unknown kind {kind!r}")
    if require_teachback and (not timeline or timeline[-1]["kind"] != "teachback"):
        raise ValueError("I4 the timeline must end with a teach-back")
    for concept_id in concepts:
        if concept_id not in assessed:
            raise ValueError(f"I4 concept {concept_id!r} is never assessed by a check")
    return ep


REEL_KINDS = ["segment", "check", "check"]
REEL_LEGACY_KINDS = ["segment", "check", "check", "teachback"]
REEL_PATTERNS = frozenset({"flow", "compare", "cause", "timeline", "cycle", "steps"})
REEL_MAX_WORDS = 150


def check_reel(ep: dict) -> dict:
    """The reel unchanged, or ValueError naming the broken reel rule."""
    if not ep.get("reel"):
        raise ValueError("a reel must set reel true")
    concepts = ep.get("concepts") or []
    if len(concepts) != 1:
        raise ValueError(f"a reel teaches exactly 1 concept, got {len(concepts)}")
    timeline = ep.get("timeline") or []
    kinds = [item.get("kind") for item in timeline]
    if kinds not in (REEL_KINDS, REEL_LEGACY_KINDS):
        raise ValueError(f"a reel timeline is {', '.join(REEL_KINDS)}, got {kinds}")
    scene = timeline[0].get("scene") or {}
    pattern = scene.get("pattern")
    if pattern not in REEL_PATTERNS:
        raise ValueError(f"a reel scene uses one of {sorted(REEL_PATTERNS)}, got {pattern!r}")
    beats = scene.get("beats") or []
    if not 4 <= len(beats) <= 6:
        raise ValueError(f"a reel scene has 4 to 6 beats, got {len(beats)}")
    words = len(say_text(scene).split())
    if words > REEL_MAX_WORDS:
        raise ValueError(f"a reel narrates at most {REEL_MAX_WORDS} words, got {words}")
    return check_order(ep, require_teachback=False)


def check_chunk_count(ep: dict, depth: str) -> dict:
    count = len(ep.get("chunks") or [])
    low, high = (4, 8) if depth == "in_depth" else (2, 5)
    if not low <= count <= high:
        raise ValueError(f"{depth} depth needs {low} to {high} chunks, got {count}")
    return ep


def check_plan(ep: dict) -> dict:
    """The v3 plan unchanged, or ValueError naming the broken invariant."""
    concept_ids = [concept["id"] for concept in ep.get("concepts") or []]
    if not concept_ids:
        raise ValueError("plan has no concepts")
    if len(set(concept_ids)) != len(concept_ids):
        raise ValueError("concept ids must be unique")
    prior = ep.get("prior")
    if prior is not None and (
        not isinstance(prior, list) or not all(isinstance(item, str) for item in prior)
    ):
        raise ValueError("prior must be a list of strings")
    chunks = ep.get("chunks") or []
    if not chunks:
        raise ValueError("plan has no chunks")
    chunk_ids = [chunk["id"] for chunk in chunks]
    if len(set(chunk_ids)) != len(chunk_ids):
        raise ValueError("chunk ids must be unique")
    taught: dict[str, int] = {}
    order: list[str] = []
    for chunk in chunks:
        teaches = chunk.get("teaches") or []
        if not teaches:
            raise ValueError(f"chunk {chunk['id']!r} teaches no concept")
        if len(teaches) != 1:
            raise ValueError(f"chunk {chunk['id']!r} teaches {len(teaches)} concepts, expected one")
        assesses = chunk.get("assesses")
        if assesses is not None and assesses != teaches:
            raise ValueError(f"chunk {chunk['id']!r} assesses {assesses}, expected {teaches}")
        for concept_id in teaches:
            if concept_id not in concept_ids:
                raise ValueError(f"chunk {chunk['id']!r} teaches unknown concept {concept_id!r}")
            taught[concept_id] = taught.get(concept_id, 0) + 1
            order.append(concept_id)
    for concept_id in concept_ids:
        if concept_id not in taught:
            raise ValueError(f"concept {concept_id!r} is never taught")
    for concept_id in concept_ids:
        if taught[concept_id] > 1:
            raise ValueError(f"concept {concept_id!r} is taught more than once")
    if order != concept_ids:
        raise ValueError("chunk order breaks concept order")
    return ep


def check_prefix(ep: dict) -> dict:
    """The v3 generated timeline prefix unchanged, or ValueError naming the broken invariant."""
    concepts = {concept["id"]: concept for concept in ep["concepts"]}
    chunks = ep.get("chunks") or []
    plan_ids = [chunk["id"] for chunk in chunks]
    chunks_by_id = {chunk["id"]: chunk for chunk in chunks}
    prior = set(ep.get("prior") or [])
    timeline = ep["timeline"]
    introduced = taught_at(ep)
    for concept_id in concepts:
        introduced.setdefault(concept_id, len(timeline))
    groups: list[tuple[str, list[tuple[int, dict]]]] = []
    seen: list[str] = []
    for index, item in enumerate(timeline):
        kind = item["kind"]
        if kind == "teachback":
            if index != len(timeline) - 1:
                raise ValueError(f"item {index}: I4 the teach-back must be last")
            continue
        if kind not in ("segment", "check", "short"):
            raise ValueError(f"item {index}: unknown kind {kind!r}")
        chunk_id = item.get("chunk")
        if chunk_id not in chunks_by_id:
            raise ValueError(f"item {index}: unknown chunk {chunk_id!r}")
        if not groups or groups[-1][0] != chunk_id:
            if chunk_id in seen:
                raise ValueError(f"item {index}: chunk {chunk_id!r} is not contiguous")
            seen.append(chunk_id)
            groups.append((chunk_id, []))
        groups[-1][1].append((index, item))
    positions = [plan_ids.index(chunk_id) for chunk_id in seen]
    if positions != sorted(positions):
        raise ValueError("generated chunks must appear in plan order")
    for chunk_id, entries in groups:
        kinds = [item["kind"] for _, item in entries]
        if kinds not in (["segment", "check"], ["segment", "check", "short"]):
            raise ValueError(f"chunk {chunk_id!r} must have one segment then one check, then an optional short")
    for chunk_id, entries in groups:
        teaches = list(chunks_by_id[chunk_id].get("teaches") or [])
        for index, item in entries:
            if item["kind"] == "segment":
                if set(item["teaches"]) != set(teaches):
                    raise ValueError(
                        f"item {index}: segment teaches {item['teaches']}, chunk {chunk_id!r} teaches {teaches}"
                    )
                said = say_text(item.get("scene"))
                for concept_id in teaches:
                    if concept_id not in concepts:
                        raise ValueError(f"item {index}: unknown concept {concept_id!r}")
                    if not mentions(said, concepts[concept_id]):
                        raise ValueError(
                            f"item {index}: I6 narration never says {concepts[concept_id]['name']!r}"
                        )
                for used in item.get("uses") or []:
                    if used in concepts:
                        if introduced[used] >= index:
                            raise ValueError(f"item {index}: I2 uses {used!r} before it is taught")
                    elif used not in prior:
                        raise ValueError(
                            f"item {index}: I2 uses {used!r}, which is neither a concept nor prior"
                        )
            else:
                assesses = item["assesses"]
                if not assesses:
                    raise ValueError(f"item {index}: I3 a {item['kind']} assesses at least one concept")
                for concept_id in assesses:
                    if concept_id not in concepts:
                        raise ValueError(f"item {index}: assesses unknown concept {concept_id!r}")
                    if concept_id not in teaches:
                        raise ValueError(
                            f"item {index}: I3 {item['kind']} assesses {concept_id!r}, not taught by chunk {chunk_id!r}"
                        )
                if item["kind"] == "check":
                    text = " ".join([item["question"], *item["options"]])
                else:
                    text = " ".join([item["prompt"], *item["rubric"]])
                for concept in mentions_later(text, concepts, introduced, index):
                    raise ValueError(f"item {index}: I5 names {concept['name']!r}, taught later")
    return ep


def _int(payload: dict, key: str, low: int = 0, high: int | None = None) -> int:
    value = payload[key]
    if not isinstance(value, int) or isinstance(value, bool) or value < low or (high is not None and value > high):
        raise ValueError(f"{key} must be an integer in range")
    return value


def _item(ep: dict, s: dict, payload: dict, kind: str | None = None) -> int:
    index = _int(payload, "index", 0, len(ep["timeline"]) - 1)
    if kind is not None and ep["timeline"][index]["kind"] != kind:
        raise ValueError(f"item {index} is not a {kind}")
    if index > s["furthest"]:
        raise ValueError(f"item {index} is past the furthest point reached ({s['furthest']})")
    return index


def _concept(s: dict, payload: dict, key: str = "concept_id") -> str:
    concept_id = payload[key]
    if concept_id not in s["concepts"]:
        raise ValueError(f"unknown concept {concept_id!r}")
    return concept_id


def _mark(s: dict, concept_id: str, status: str) -> None:
    concept = s["concepts"][concept_id]
    if concept["status"] != "mastered":
        concept["status"] = status
    if concept["status"] in ("demonstrated", "mastered"):
        concept["misconception"] = False


def _advance(s: dict, index: int) -> None:
    s["cursor"] = {"index": index, "beat": 0}
    s["furthest"] = max(s["furthest"], index)


def _resume(s: dict) -> None:
    s["detour"] = None
    s["handoff"] = False


def _last_check(ep: dict) -> int:
    return max(
        (index for index, item in enumerate(ep["timeline"]) if item["kind"] == "check"),
        default=-1,
    )


def _maybe_complete(ep: dict, s: dict) -> None:
    if not ep.get("reel") or s["cursor"]["index"] <= _last_check(ep):
        return
    s["complete"] = True
    _resume(s)


def _detour(s: dict, concept_id: str, index: int, beat: int) -> None:
    s["detour"] = {"concept": concept_id, "rung": 1, "return_to": {"index": index, "beat": beat}}
    s["handoff"] = False


def _segment_done(ep, s, payload):
    index = _item(ep, s, payload, "segment")
    s["done"].add(index)
    for concept_id in ep["timeline"][index]["teaches"]:
        if s["concepts"][concept_id]["status"] == "unseen":
            s["concepts"][concept_id]["status"] = "taught"
    _resume(s)
    _advance(s, index + 1)


def _check_answered(ep, s, payload):
    index = _item(ep, s, payload, "check")
    check = ep["timeline"][index]
    unfinished = sorted({s["taught_at"][c] for c in check["assesses"]} - s["done"])
    if unfinished:
        raise ValueError(f"I7 segments {unfinished} must finish before check {index}")
    choice = _int(payload, "choice", 0, 3)
    confidence = payload["confidence"]
    if confidence not in CONFIDENCE:
        raise ValueError(f"confidence must be one of {CONFIDENCE}")
    if choice == check["answer"]:
        for concept_id in check["assesses"]:
            if confidence == "guessing":
                s["concepts"][concept_id]["lucky"] = True
            else:
                _mark(s, concept_id, "demonstrated")
        _resume(s)
        _advance(s, index + 1)
        _maybe_complete(ep, s)
        return
    for concept_id in check["assesses"]:
        _mark(s, concept_id, "shaky")
        if confidence == "certain" and s["concepts"][concept_id]["status"] != "mastered":
            s["concepts"][concept_id]["misconception"] = True
    _advance(s, index)
    _detour(s, check["assesses"][0], index, 0)


def _short_answered(ep, s, payload):
    index = _item(ep, s, payload, "short")
    item = ep["timeline"][index]
    unfinished = sorted({s["taught_at"][c] for c in item["assesses"]} - s["done"])
    if unfinished:
        raise ValueError(f"I7 segments {unfinished} must finish before short {index}")
    correct = payload["correct"]
    if not isinstance(correct, bool):
        raise ValueError("correct must be a boolean")
    if correct:
        for concept_id in item["assesses"]:
            _mark(s, concept_id, "demonstrated")
        _resume(s)
        _advance(s, index + 1)
        return
    for concept_id in item["assesses"]:
        _mark(s, concept_id, "shaky")
    _advance(s, index)
    _detour(s, item["assesses"][0], index, 0)


def _confused(ep, s, payload):
    index = _item(ep, s, payload)
    beat = _int(payload, "beat")
    if payload.get("concept_id") is not None:
        concept_id = _concept(s, payload)
    else:
        statuses = {c: v["status"] for c, v in s["concepts"].items()}
        concept_id = concept_at(ep, index, statuses)
        if concept_id is None:
            raise ValueError(f"no concept is taught by item {index} yet")
    if s["concepts"][concept_id]["status"] not in ("demonstrated", "mastered"):
        s["concepts"][concept_id]["status"] = "shaky"
    s["cursor"] = {"index": index, "beat": beat}
    _detour(s, concept_id, index, beat)


def _reteach_shown(ep, s, payload):
    concept = s["concepts"][_concept(s, payload)]
    concept["rung"] = _int(payload, "rung", 1, 3)
    analogy = payload.get("analogy")
    if isinstance(analogy, str) and analogy and analogy not in concept["analogies"]:
        concept["analogies"].append(analogy)


def _reteach_answered(ep, s, payload):
    concept_id = _concept(s, payload)
    rung = _int(payload, "rung", 1, 3)
    correct = payload["correct"]
    if not isinstance(correct, bool):
        raise ValueError("correct must be a boolean")
    advance = payload.get("advance", False)
    if not isinstance(advance, bool):
        raise ValueError("advance must be a boolean")
    detour = s["detour"]
    if detour is None or detour["concept"] != concept_id:
        raise ValueError(f"no detour is open for {concept_id!r}")
    if correct and advance:
        back = detour["return_to"]["index"]
        item = ep["timeline"][back]
        if item["kind"] in ("check", "short"):
            for missed in item["assesses"]:
                _mark(s, missed, "demonstrated")
            _resume(s)
            _advance(s, back + 1)
            _maybe_complete(ep, s)
        else:
            _mark(s, concept_id, "demonstrated")
            s["cursor"] = dict(detour["return_to"])
            _resume(s)
    elif correct:
        _mark(s, concept_id, "demonstrated")
        s["cursor"] = dict(detour["return_to"])
        _resume(s)
    elif rung < 3:
        detour["rung"] = rung + 1
    else:
        s["handoff"] = True


def _teachback_graded(ep, s, payload):
    gaps = []
    for idea in payload["ideas"]:
        concept_id = _concept(s, idea)
        status = idea["status"]
        if status not in IDEA_STATUSES:
            raise ValueError(f"idea status must be one of {IDEA_STATUSES}")
        if status == "present":
            s["concepts"][concept_id]["status"] = "mastered"
            s["concepts"][concept_id]["misconception"] = False
        else:
            _mark(s, concept_id, "shaky")
            if s["concepts"][concept_id]["status"] != "mastered":
                gaps.append(concept_id)
    gaps.sort(key=lambda concept_id: not s["concepts"][concept_id]["misconception"])
    if all(concept["status"] == "mastered" for concept in s["concepts"].values()):
        s["complete"] = True
        _resume(s)
    elif gaps:
        _detour(s, gaps[0], len(ep["timeline"]) - 1, 0)


def _handoff(ep, s, payload):
    _concept(s, payload)
    s["handoff"] = True


def _skip_shaky(ep, s, payload):
    concept_id = _concept(s, payload)
    _mark(s, concept_id, "shaky")
    detour = s["detour"]
    if detour is not None:
        back = detour["return_to"]["index"]
        if ep["timeline"][back]["kind"] in ("check", "short"):
            _advance(s, back + 1)
            _maybe_complete(ep, s)
        else:
            s["cursor"] = dict(detour["return_to"])
    _resume(s)


def _seek(ep, s, payload):
    index = _item(ep, s, payload)
    s["cursor"] = {"index": index, "beat": _int(payload, "beat")}
    s["handoff"] = False
    s["detour"] = None


HANDLERS = {
    "segment_done": _segment_done,
    "check_answered": _check_answered,
    "short_answered": _short_answered,
    "confused": _confused,
    "reteach_shown": _reteach_shown,
    "reteach_answered": _reteach_answered,
    "teachback_graded": _teachback_graded,
    "handoff": _handoff,
    "skip_shaky": _skip_shaky,
    "seek": _seek,
}


def _phase(ep: dict, s: dict) -> str:
    if s["handoff"]:
        return "handoff"
    if s["detour"] is not None:
        return "detour"
    if s["complete"]:
        return "complete"
    index = s["cursor"]["index"]
    if ep.get("reel") and index > _last_check(ep):
        return "complete"
    if index >= len(ep["timeline"]):
        return "playing"
    return PHASE_OF_KIND[ep["timeline"][index]["kind"]]


def fold(ep: dict, events: list[dict]) -> dict:
    """The session after replaying events over a stored (answer-bearing) episode. ValueError on an illegal event."""
    s = {
        "cursor": {"index": 0, "beat": 0},
        "furthest": 0,
        "concepts": {
            concept["id"]: {
                "status": "unseen",
                "lucky": False,
                "misconception": False,
                "rung": 0,
                "analogies": [],
            }
            for concept in ep["concepts"]
        },
        "detour": None,
        "done": set(),
        "taught_at": taught_at(ep),
        "handoff": False,
        "complete": False,
    }
    for number, event in enumerate(events):
        kind = event.get("type")
        handler = HANDLERS.get(kind)
        if handler is None:
            raise ValueError(f"event {number}: unknown type {kind!r}")
        payload = event.get("payload")
        try:
            if not isinstance(payload, dict):
                raise TypeError
            handler(ep, s, payload)
        except (KeyError, TypeError) as exc:
            raise ValueError(f"event {number} ({kind}): malformed payload") from exc
        except ValueError as exc:
            raise ValueError(f"event {number} ({kind}): {exc}") from None
    return {
        "cursor": s["cursor"],
        "furthest": s["furthest"],
        "phase": _phase(ep, s),
        "concepts": s["concepts"],
        "detour": s["detour"],
    }
