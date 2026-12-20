import json
import unittest
from copy import deepcopy
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock, patch

from agent.storyboard import STORYBOARD_PROMPT, storyboard_turn, validate_storyboard


def _custom(d="M -150,-150 C -150 0 150 0 150 150 L -.5 0 Z", fill="#6d4bd8"):
    return {"asset": "custom", "label": "Signal", "paths": [{"d": d, "fill": fill}]}


def _storyboard():
    beat = {
        "say": "The store changes its price, but the cache still holds the old price.",
        "caption": "The store changes its price.\nThe cache stays stale.",
        "heading": "One stale price",
        "format": "comparison",
        "action": "changeState",
        "objects": [{"asset": "store", "label": "Store price", "state": "$4"}, _custom()],
    }
    return {"title": "Why prices go stale", "beats": [deepcopy(beat) for _ in range(6)]}


class StoryboardValidationTest(unittest.TestCase):
    def test_accepts_plain_data_at_both_ends_of_the_size_ranges(self):
        story = _storyboard()
        story["beats"][0]["objects"] = [{"asset": "cache", "label": "Cached price"}]
        self.assertEqual(validate_storyboard(story), story)
        story["beats"] += deepcopy(story["beats"]) + [deepcopy(story["beats"][0])]
        beat = story["beats"][1]
        beat["say"] = " ".join(["word"] * 16)
        beat["caption"] = "x" * 30 + "\n" + "y" * 31
        beat["heading"] = "h" * 24
        beat["objects"].append({"asset": "price", "label": "p" * 16, "state": "1" * 8})
        self.assertEqual(validate_storyboard(story), story)

    def test_rejects_bad_beat_shapes(self):
        for key, value in (
            ("say", "word " * 17), ("say", "   "), ("caption", "a\nb\nc"),
            ("caption", "x" * 63), ("heading", "x" * 25), ("format", "BeforeAfter"),
            ("action", ["pop"]), ("action", "fly"), ("from", 120),
            ("objects", []), ("objects", [_custom()] * 4),
        ):
            with self.subTest(key=key, value=value):
                story = _storyboard()
                story["beats"][0][key] = value
                with self.assertRaisesRegex(ValueError, r"beats\[0\]"):
                    validate_storyboard(story)

    def test_rejects_bad_root_shapes(self):
        story = _storyboard()
        for reply in (None, [], {}, {**story, "fps": 24}, {**story, "title": False}):
            with self.subTest(reply_type=type(reply)):
                with self.assertRaises(ValueError):
                    validate_storyboard(reply)
        for count in (5, 14):
            with self.subTest(count=count), self.assertRaisesRegex(ValueError, "beats"):
                validate_storyboard({**story, "beats": [story["beats"][0]] * count})

    def test_rejects_bad_object_shapes(self):
        for obj in (
            {"asset": "unknown", "label": "Unknown"},
            {"asset": "cache", "label": "l" * 17},
            {"asset": "cache", "label": "Price", "state": "s" * 9},
            {"asset": "price", "label": "Price", "state": 4},
            {"asset": "custom", "label": "No paths"},
            {**_custom(), "paths": []},
            {**_custom(), "paths": _custom()["paths"] * 9},
            {**_custom(), "asset": "clock"},
            {**_custom(), "paths": [{"d": "M 0 0 L 5 5 Z", "fill": "none", "stroke": "red"}]},
        ):
            with self.subTest(obj=obj):
                story = _storyboard()
                story["beats"][0]["objects"][0] = obj
                with self.assertRaisesRegex(ValueError, r"objects\[0\]"):
                    validate_storyboard(story)

    def test_bounds_custom_svg_geometry_and_complexity(self):
        for d in (
            'M 0 0 L 40 40 Z"',
            "M 0 0 L 0 151",
            "M 0 0 C 0 0 150.001 0 0 0",
            "M 0 0 C 0 -150.001 100 0 0 0",
            "M 0 0 V -151",
            "M 0 0 L 1e2 10",
            "M 0 0 H NaN",
            "M 0 0 l 10 10",
            "M 0 0 A 100 100 0 1 1 10 10",
            "L 0 0 M 10 10",
            "M 0 0 L 10",
            "M 0 0 L 10 10 20 20",
            "M 0 0 L 10,,10",
            "M 0 0 Z",
            "M 0 0" + " L 2 2" * 32,
            "M" + " " * 512 + "0 0 L 10 10",
        ):
            with self.subTest(d=d):
                story = _storyboard()
                story["beats"][0]["objects"] = [_custom(d=d)]
                with self.assertRaisesRegex(ValueError, r"paths\[0\]\.d"):
                    validate_storyboard(story)

    def test_limits_fill_to_the_palette(self):
        for fill in ("url(#x)", "red", "#ff0000", "var(--x)", "#abc", None):
            with self.subTest(fill=fill):
                story = _storyboard()
                story["beats"][0]["objects"] = [_custom(fill=fill)]
                with self.assertRaisesRegex(ValueError, r"paths\[0\]\.fill"):
                    validate_storyboard(story)


class StoryboardTurnTest(unittest.IsolatedAsyncioTestCase):
    async def test_prompt_example_sends_a_valid_custom_transition_in_one_turn(self):
        example_line = next(line for line in STORYBOARD_PROMPT.splitlines() if line.startswith('{"title":'))
        example = json.loads(example_line)
        self.assertEqual(len(example["beats"]), 2)
        before, after = example["beats"]
        self.assertEqual(after["action"], "changeState")
        old, = before["objects"]
        new, = after["objects"]
        self.assertEqual(old["asset"], "custom")
        self.assertEqual((new["asset"], new["label"]), (old["asset"], old["label"]))
        self.assertEqual(old["paths"][0], new["paths"][0])
        self.assertNotEqual(old["paths"][1]["d"], new["paths"][1]["d"])

        story = {**example, "beats": [before, after] + _storyboard()["beats"][:4]}
        model = Mock()
        invoke = model.bind.return_value.ainvoke = AsyncMock(
            return_value=SimpleNamespace(content=json.dumps(story))
        )
        topic = {"title": "Light switches", "objective": "Explain why a gap stops current"}
        with patch("agent.graph._llm", return_value=model):
            self.assertEqual(await storyboard_turn("Learn circuits", topic, {}), story)
        invoke.assert_awaited_once()
        system, _ = invoke.call_args.args[0]
        self.assertIn(example_line, system[1])

    async def test_sends_lesson_and_feedback_and_validates_the_reply(self):
        story = _storyboard()
        content = [{"type": "text", "text": json.dumps(story)}]
        model = Mock()
        model.bind.return_value.ainvoke = AsyncMock(return_value=SimpleNamespace(content=content))
        topic = {"title": "Cache expiry", "objective": "Explain stale prices"}
        with patch("agent.graph._llm", return_value=model):
            result = await storyboard_turn("Learn caching", topic, {"example": "café"}, "Shorten beat 1")
            self.assertEqual(result, story)
            model.bind.assert_called_once_with(response_format={"type": "json_object"})
            system, user = model.bind.return_value.ainvoke.call_args.args[0]
            self.assertEqual(system[0], "system")
            self.assertEqual(user[0], "user")
            for detail in ("Learn caching", topic["title"], topic["objective"], "café", "Shorten beat 1"):
                self.assertIn(detail, user[1])
            for reply in ('{"beats": []}', "not JSON"):
                with self.subTest(reply=reply), self.assertRaises(ValueError):
                    model.bind.return_value.ainvoke.return_value = SimpleNamespace(content=reply)
                    await storyboard_turn("Learn caching", topic, {})

    async def test_injects_saved_project_illustration_and_replaces_project_asset(self):
        illustration = {
            "label": "Hourglass crate",
            "paths": [{"d": "M -60 -45 L 60 -45 L 0 65 Z", "fill": "#3165df"}],
        }
        story = _storyboard()
        story["beats"][0]["objects"] = [{"asset": "project", "label": "Hourglass crate"}]
        model = Mock()
        model.bind.return_value.ainvoke = AsyncMock(return_value=SimpleNamespace(content=json.dumps(story)))
        topic = {"title": "Cache expiry", "objective": "Explain stale prices", "illustration": illustration}
        with patch("agent.graph._llm", return_value=model):
            result = await storyboard_turn("Learn caching", topic, {})
        _, user = model.bind.return_value.ainvoke.call_args.args[0]
        self.assertIn("project", user[1])
        self.assertIn("Hourglass crate", user[1])
        self.assertEqual(
            result["beats"][0]["objects"],
            [{"asset": "custom", "label": "Hourglass crate", "paths": illustration["paths"]}],
        )

    async def test_rejects_storyboard_that_omits_saved_project_illustration(self):
        illustration = {
            "label": "Hourglass crate",
            "paths": [{"d": "M -60 -45 L 60 -45 L 0 65 Z", "fill": "#3165df"}],
        }
        model = Mock()
        model.bind.return_value.ainvoke = AsyncMock(return_value=SimpleNamespace(content=json.dumps(_storyboard())))
        topic = {"title": "Cache expiry", "objective": "Explain stale prices", "illustration": illustration}
        with patch("agent.graph._llm", return_value=model):
            with self.assertRaisesRegex(ValueError, "project illustration"):
                await storyboard_turn("Learn caching", topic, {})

    async def test_strips_reasoning_blocks_and_fences_and_flags_length_limit(self):
        story = _storyboard()
        model = Mock()
        content = [
            {"type": "reasoning", "text": "private scratchpad"},
            {"type": "text", "text": "```json\n" + json.dumps(story) + "\n```"},
        ]
        model.bind.return_value.ainvoke = AsyncMock(return_value=SimpleNamespace(content=content))
        topic = {"title": "Cache expiry", "objective": "Explain stale prices"}
        with patch("agent.graph._llm", return_value=model):
            self.assertEqual(await storyboard_turn("Learn caching", topic, {}), story)
            model.bind.return_value.ainvoke.return_value = SimpleNamespace(
                content="{", response_metadata={"finish_reason": "length"}
            )
            with self.assertRaisesRegex(ValueError, "token limit"):
                await storyboard_turn("Learn caching", topic, {})
