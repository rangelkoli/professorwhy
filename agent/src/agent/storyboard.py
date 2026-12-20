import json
import re


FORMATS = "analogy simulation journey beforeAfter comparison inside derivation timeline".split()
ACTIONS = (
    "pop draw travel transform countdown highlight split zoom simulate changeState "
    "orbit pulse reveal swap rise trace"
).split()
ASSETS = (
    "milk store cache clock price server database laptop phone cloud key lock book apple cart "
    "wallet coin house car person globe sun moon planet rocket atom cell plant leaf water heart "
    "brain magnet battery bulb gear chart graph scale folder envelope shield network calculator custom"
).split()
FILLS = "#fff8e7 #172c46 #3165df #e95339 #8fe3bd #ffcb48 #fafaf7 #ffffff #1f1f23 #6d4bd8 #2f7fb8 #2f8f5b #c98a2e #c0392b none".split()

_MAX_PATHS = 8
_MAX_PATH_LENGTH = 512
_MAX_COMMANDS = 32
_COORD_LIMIT = 150
_PATH_ARITY = {"M": 2, "L": 2, "H": 1, "V": 1, "C": 6, "Q": 4, "Z": 0}
_PATH_COMMAND = re.compile(r"([MLHVCQZ])")
_PATH_SEPARATOR = re.compile(r" *, *| +")
_COORD = re.compile(r"-?(?:[0-9]{1,3}(?:\.[0-9]{1,3})?|\.[0-9]{1,3})")

STORYBOARD_PROMPT = f"""You direct a short vertical animated lesson. Return only one JSON object, no markdown, code or timing. The backend times the beats to narration.

Shape (two consecutive beats excerpted from a switch lesson; invent different artwork for a different topic):
{{"title":"How a switch works","beats":[{{"say":"The switch connects the contacts so current can flow.","caption":"The blade connects both contacts","heading":"Closed switch","format":"simulation","action":"draw","objects":[{{"asset":"custom","label":"Switch","paths":[{{"d":"M -130 -15 H -96 V 15 H -130 Z M 96 -15 H 130 V 15 H 96 Z","fill":"#172c46"}},{{"d":"M -112 -7 H 112 V 7 H -112 Z","fill":"#ffcb48"}}]}}]}},{{"say":"Lift the blade and the gap stops current.","caption":"The gap stops current","heading":"Open switch","format":"simulation","action":"changeState","objects":[{{"asset":"custom","label":"Switch","paths":[{{"d":"M -130 -15 H -96 V 15 H -130 Z M 96 -15 H 130 V 15 H 96 Z","fill":"#172c46"}},{{"d":"M -112 -7 L 82 -107 L 89 -94 L -112 7 Z","fill":"#ffcb48"}}]}}]}}]}}

Make 6 to 13 beats. Each beat has say (at most 16 words), caption (at most 62 characters and two lines, use a JSON newline if needed), heading (at most 24 characters), format, action, and 1 to 3 objects. Each object has asset, label (at most 16 characters), and optional state (at most 8 characters). Keep captions meaningful with the sound off. Omit all other fields except paths on custom objects.
Write exactly one spoken sentence per say field. Give that sentence one visible cue that matches what the listener hears. Split two visual changes into separate beats rather than describing them in a single clip.
Formats: {', '.join(FORMATS)}.
Actions: {', '.join(ACTIONS)}.
Assets: {', '.join(ASSETS)}.

Open on the actual subject and a surprising question or visible change. Describe hazards as observations, never instructions to try them. Pick one subject the viewer can follow through setup, trigger, visible change, and result. Show those steps in order and end with the takeaway. If the artwork could illustrate an unrelated lesson without changing anything but its labels, redraw the subject around the mechanism. Use a stock asset when it depicts the exact object or shows a supported state change. Skip stock icons that only stand for an abstract idea or fill empty space. For store/cache prices, change the store first and keep the old cached state visible until the cache fetches the new value.

Choose the format for the relationship. Use analogy for an everyday parallel, simulation for a changing system, journey for a route, beforeAfter for a change, comparison for alternatives, inside for parts of a whole, derivation for working a problem, and timeline for ordered events. Keep the main format across consecutive beats that develop the same scene. Keep facts faithful to the lesson and mark where an analogy stops applying.

Keep the same asset and label when the same subject returns. Keep its artwork unchanged until the narration calls for a visible change. Then update only the relevant paths or supported state. Action cues apply to the whole beat. Use draw or reveal to introduce a diagram, travel for a route, and changeState or transform to cue an actual difference in the art. An action alone cannot open a valve, move one piece inside a diagram, or redraw a custom path.

Prefer the warm paper palette #fff8e7 #172c46 #3165df #e95339 #8fe3bd #ffcb48. Only use state for store, cache, calculator or price values, or milk (fresh or expired). For other objects, put essential numbers in the label or caption. Use beforeAfter for two objects only. For journeys, list objects in travel order. Use countdown for a single timer with a duration in its label.

Use globe for Earth and planet for a ringed planet. Use milk with state fresh unless the milk has expired. Draw an unfamiliar shape large enough to read, spanning roughly 200 to 260 units. For precise diagrams, draw related parts together as one custom object. Separate objects occupy separate slots. Never rely on decorative clock hands to show an exact time or arrange separate objects to imply physical contact.

When stock art cannot show the mechanism, draw the specific subject as a custom object. Use a few filled shapes centered on (0, 0). Give the part that changes a contrasting fill, and leave out detail the viewer cannot read on a phone. A custom object must have paths: an array of 1 to {_MAX_PATHS} objects with exactly d and fill. All endpoints and control points must be within -{_COORD_LIMIT} to {_COORD_LIMIT} on both axes. Use absolute M, L, H, V, C, Q, Z only. Start with M, write every command explicitly, and separate coordinates with spaces or commas. Use plain numbers with at most three decimal places. Use at most {_MAX_COMMANDS} commands and {_MAX_PATH_LENGTH} characters per path. Allowed fills: {', '.join(FILLS)}. No paths on stock objects.
"""


def _record(value, at: str, required: set[str], optional: tuple[str, ...] = ()) -> dict:
    if (
        type(value) is not dict
        or not required <= value.keys()
        or value.keys() - required - set(optional)
    ):
        raise ValueError(f"{at} has missing or unexpected fields")
    return value


def _items(value, at: str, low: int, high: int) -> list:
    if type(value) is not list or not low <= len(value) <= high:
        raise ValueError(f"{at} must be an array with {low} to {high} items")
    return value


def _string(value, at: str, limit: int | None = None) -> str:
    if type(value) is not str or not value.strip() or (limit is not None and len(value) > limit):
        constraint = f" of at most {limit} characters" if limit is not None else ""
        raise ValueError(f"{at} must be a nonempty string{constraint}")
    return value


def _validate_path(value, at: str) -> None:
    path = _record(value, at, {"d", "fill"})
    if _string(path["fill"], f"{at}.fill", 7).lower() not in FILLS:
        raise ValueError(f"{at}.fill is outside the palette")
    d = _string(path["d"], f"{at}.d", _MAX_PATH_LENGTH)
    prefix, *parts = _PATH_COMMAND.split(d)
    if prefix.strip(" ") or not parts or parts[0] != "M" or len(parts) > 2 * _MAX_COMMANDS:
        raise ValueError(f"{at}.d must start with M and use at most {_MAX_COMMANDS} commands")
    previous = ""
    drawn = False
    for cmd, args in zip(parts[::2], parts[1::2]):
        args = args.strip(" ")
        points = _PATH_SEPARATOR.split(args) if args else []
        if len(points) != _PATH_ARITY[cmd] or (previous == "Z" and cmd != "M"):
            raise ValueError(f"{at}.d has invalid arguments or placement for {cmd}")
        if any(not _COORD.fullmatch(p) or abs(float(p)) > _COORD_LIMIT for p in points):
            raise ValueError(f"{at}.d needs plain coordinates between -{_COORD_LIMIT} and {_COORD_LIMIT}")
        drawn |= cmd not in ("M", "Z")
        previous = cmd
    if not drawn:
        raise ValueError(f"{at}.d must draw geometry")


def validate_storyboard(reply: object) -> dict:
    storyboard = _record(reply, "storyboard", {"title", "beats"})
    _string(storyboard["title"], "title", 100)
    for i, value in enumerate(_items(storyboard["beats"], "beats", 6, 13)):
        at = f"beats[{i}]"
        beat = _record(value, at, {"say", "caption", "heading", "format", "action", "objects"})
        if len(_string(beat["say"], f"{at}.say", 180).split()) > 16:
            raise ValueError(f"{at}.say must have at most 16 words")
        caption = _string(beat["caption"], f"{at}.caption", 62)
        if len(caption.splitlines()) > 2 or caption.count("\n") > 1:
            raise ValueError(f"{at}.caption must have at most two lines")
        _string(beat["heading"], f"{at}.heading", 24)
        for field, allowed in (("format", FORMATS), ("action", ACTIONS)):
            if _string(beat[field], f"{at}.{field}") not in allowed:
                raise ValueError(f"{at}.{field} is not supported")
        for j, item in enumerate(_items(beat["objects"], f"{at}.objects", 1, 3)):
            obj_at = f"{at}.objects[{j}]"
            obj = _record(item, obj_at, {"asset", "label"}, ("state", "paths"))
            asset = _string(obj["asset"], f"{obj_at}.asset")
            if asset not in ASSETS:
                raise ValueError(f"{obj_at}.asset is not supported")
            _string(obj["label"], f"{obj_at}.label", 16)
            if "state" in obj:
                _string(obj["state"], f"{obj_at}.state", 8)
            if asset == "custom":
                paths = _items(obj.get("paths"), f"{obj_at}.paths", 1, _MAX_PATHS)
                for k, path in enumerate(paths):
                    _validate_path(path, f"{obj_at}.paths[{k}]")
            elif "paths" in obj:
                raise ValueError(f"{obj_at}.paths is allowed only for custom assets")
    return storyboard


async def storyboard_turn(goal: str, topic: dict, lesson: dict, feedback: str = "") -> dict:
    from .graph import IN_DEPTH_REPLY_TOKENS, _llm, _reply_json

    said = (
        f"Learner's goal: {goal}\nTopic: {topic['title']}\nAfter this reel: {topic['objective']}\n"
        "Lesson JSON:\n" + json.dumps(lesson, ensure_ascii=False)
    )
    illustration = topic.get("illustration")
    if illustration:
        said += (
            "\nThis project has one additional asset called project. It depicts "
            + json.dumps(illustration["label"])
            + '. Use {"asset":"project","label":' + json.dumps(illustration["label"])
            + "} as a main object in at least one beat where it helps explain this topic. "
            "Use this exact reference without paths. The renderer supplies its artwork. "
            "If it does not depict the mechanism, use it to set the scene and draw the mechanism separately."
        )
    if feedback:
        said += "\n\nPrevious attempt failed. Fix it and reply again: " + feedback
    llm = _llm(IN_DEPTH_REPLY_TOKENS).bind(response_format={"type": "json_object"})
    reply = await llm.ainvoke([("system", STORYBOARD_PROMPT), ("user", said)])
    plan = _reply_json(reply)
    if illustration and isinstance(plan, dict) and isinstance(plan.get("beats"), list):
        used = False
        for beat in plan["beats"]:
            if not isinstance(beat, dict) or not isinstance(beat.get("objects"), list):
                continue
            for index, obj in enumerate(beat["objects"]):
                if isinstance(obj, dict) and obj.get("asset") == "project":
                    beat["objects"][index] = {"asset": "custom", **illustration}
                    used = True
        if not used:
            raise ValueError("Include the saved project illustration with asset project in one beat")
    return validate_storyboard(plan)
