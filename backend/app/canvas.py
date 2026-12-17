"""The shared tutor canvas: element validation, edit ops, lesson state, and streamed fence parsing."""

import json
import math

BOARD_W = 900
BOARD_H = 1000
MAX_ELEMENTS = 80
MAX_TEXT = 400
KINDS = {"text", "box", "circle", "arrow", "icon"}
TONES = {"muted", 1, 2, 3, 4, 5}
PHASES = {"teach", "check", "reteach", "mastery", "done"}
FENCE_LANGS = ("canvas", "state", "json")


def empty_doc() -> dict:
    return {"elements": [], "phase": "teach", "objectives": []}


def _num(value, lo: float, hi: float) -> float | None:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    if not math.isfinite(value):
        return None
    return max(lo, min(hi, value))


def _text(value, limit: int = MAX_TEXT) -> str | None:
    if not isinstance(value, str):
        return None
    text = value.strip()
    return text[:limit] if text else None


def _point(value) -> list[float] | None:
    if not isinstance(value, (list, tuple)) or len(value) != 2:
        return None
    x = _num(value[0], 0, BOARD_W)
    y = _num(value[1], 0, BOARD_H)
    if x is None or y is None:
        return None
    return [x, y]


def clean_element(raw: dict) -> dict | None:
    if not isinstance(raw, dict):
        return None
    element_id = _text(raw.get("id"), 64)
    kind = raw.get("kind")
    if not element_id or kind not in KINDS:
        return None
    out: dict = {"id": element_id, "kind": kind}
    tone = raw.get("tone")
    if isinstance(tone, (int, str)) and not isinstance(tone, bool) and tone in TONES:
        out["tone"] = tone
    if kind == "arrow":
        start, end = _point(raw.get("from")), _point(raw.get("to"))
        if start is None or end is None:
            return None
        out["from"], out["to"] = start, end
        label = _text(raw.get("label"), 120)
        if label:
            out["label"] = label
        return out
    x, y = _num(raw.get("x"), 0, BOARD_W), _num(raw.get("y"), 0, BOARD_H)
    if x is None or y is None:
        return None
    out["x"], out["y"] = x, y
    if kind == "text":
        text = _text(raw.get("text"))
        if not text:
            return None
        out["text"] = text
        if raw.get("small"):
            out["small"] = True
    else:
        w, h = _num(raw.get("w"), 8, BOARD_W), _num(raw.get("h"), 8, BOARD_H)
        if w is None or h is None:
            return None
        out["w"], out["h"] = w, h
        label = _text(raw.get("label"), 120)
        if label:
            out["label"] = label
        if kind == "icon":
            name = _text(raw.get("name"), 32)
            if not name:
                return None
            out["name"] = name
        if raw.get("fill"):
            out["fill"] = True
    return out


def apply_ops(doc: dict, ops: list) -> tuple[dict, list[dict]]:
    """Apply valid edit ops to a copy of `doc`. Returns the new doc and the ops that took effect."""
    elements = {e["id"]: e for e in doc.get("elements", []) if isinstance(e, dict) and e.get("id")}
    applied: list[dict] = []
    for op in ops if isinstance(ops, list) else []:
        if not isinstance(op, dict):
            continue
        name = op.get("op")
        if name == "add":
            element = clean_element(op.get("element"))
            # An add never overwrites: existing ids change only through `update`.
            if element is None or element["id"] in elements or len(elements) >= MAX_ELEMENTS:
                continue
            elements[element["id"]] = element
            applied.append({"op": "add", "element": element})
        elif name == "update":
            element_id = _text(op.get("id"), 64)
            patch = op.get("patch")
            if element_id not in elements or not isinstance(patch, dict):
                continue
            merged = clean_element({**elements[element_id], **patch, "id": element_id, "kind": elements[element_id]["kind"]})
            if merged is None:
                continue
            elements[element_id] = merged
            applied.append({"op": "update", "id": element_id, "patch": merged})
        elif name == "remove":
            element_id = _text(op.get("id"), 64)
            if element_id not in elements:
                continue
            del elements[element_id]
            applied.append({"op": "remove", "id": element_id})
        elif name == "clear":
            elements.clear()
            applied.append({"op": "clear"})
    if not applied:
        return doc, []
    return {**doc, "elements": list(elements.values())}, applied


def apply_state(doc: dict, state: dict) -> tuple[dict, bool]:
    """Merge the model's lesson-state fence. Completion requires every objective mastered."""
    if not isinstance(state, dict):
        return doc, False
    out = dict(doc)
    objectives = out.get("objectives") or []
    incoming = state.get("objectives")
    if isinstance(incoming, list) and not objectives:
        cleaned = []
        for index, item in enumerate(incoming[:6]):
            text = _text(item if isinstance(item, str) else item.get("text") if isinstance(item, dict) else None, 240)
            if text:
                cleaned.append({"id": f"o{len(cleaned) + 1}", "text": text, "mastered": False})
        if cleaned:
            objectives = cleaned
    mastered = state.get("mastered")
    if isinstance(mastered, list):
        ids = {str(item) for item in mastered}
        objectives = [{**o, "mastered": True} if o["id"] in ids else o for o in objectives]
    phase = state.get("phase")
    if phase in PHASES:
        all_mastered = bool(objectives) and all(o.get("mastered") for o in objectives)
        if phase == "done" and not all_mastered:
            phase = "mastery"
        out["phase"] = phase
    out["objectives"] = objectives
    complete = out.get("phase") == "done"
    return out, complete


def parse_object(body: str) -> dict | None:
    try:
        parsed = json.loads(body)
    except (ValueError, TypeError):
        return None
    return parsed if isinstance(parsed, dict) else None


def drain_fences(buffer: str, final: bool = False) -> tuple[list[tuple[str, str]], str]:
    """Pull complete stream events out of `buffer`, holding back a partial ```canvas or ```state fence.

    Returns (events, rest). Events are ("delta", text) or ("canvas"|"state", body).
    """
    events: list[tuple[str, str]] = []
    while True:
        index = buffer.find("```")
        if index == -1:
            if final:
                if buffer:
                    events.append(("delta", buffer))
                return events, ""
            keep = 0
            for size in (3, 2, 1):
                if buffer.endswith("`" * size):
                    keep = size
                    break
            if len(buffer) > keep:
                events.append(("delta", buffer[: len(buffer) - keep]))
                buffer = buffer[len(buffer) - keep :]
            return events, buffer
        if index > 0:
            events.append(("delta", buffer[:index]))
            buffer = buffer[index:]
        lang = next((name for name in FENCE_LANGS if buffer.startswith("```" + name)), None)
        if lang is None:
            if not final and any(("```" + name).startswith(buffer) for name in FENCE_LANGS):
                return events, buffer
            events.append(("delta", "```"))
            buffer = buffer[3:]
            continue
        after = buffer[3 + len(lang) : 3 + len(lang) + 1]
        if after and after not in ("\n", "\r", " ", "\t", "{"):
            events.append(("delta", "```"))
            buffer = buffer[3:]
            continue
        close = buffer.find("```", 3 + len(lang))
        if close == -1:
            if final:
                return events, ""
            return events, buffer
        events.append((lang, buffer[3 + len(lang) : close].strip()))
        buffer = buffer[close + 3 :]
