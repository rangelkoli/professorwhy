import json
import unittest
from copy import deepcopy
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock, patch

from agent.graph import IN_DEPTH_REPLY_TOKENS
from agent.project_art import PROJECT_ART_PROMPT, project_art_turn, validate_project_art
from agent.storyboard import FILLS


def _path(d="M -80 -60 L 80 -60 L 80 60 L -80 60 Z", fill="#3165df"):
    return {"d": d, "fill": fill}


def _asset(label="Signal box", paths=None):
    return {
        "label": label,
        "paths": deepcopy(paths)
        if paths is not None
        else [_path(), _path("M -40 -20 L 40 -20 L 40 25 L -40 25 Z", "#fff8e7")],
    }


def _topics():
    return [
        {"id": "cache", "title": "Cache expiry", "body": "Why stale entries disappear"},
        {"id": "retry", "title": "Retries", "body": "Backoff and retry limits"},
    ]


def _reply():
    return {
        "cover": _asset("Learning kit"),
        "topics": {
            "cache": _asset("Storage box"),
            "retry": _asset(
                "Retry loop",
                [
                    _path("M -70 40 C -70 -60 70 -60 70 40", "#e95339"),
                    _path("M 50 20 L 90 50 L 40 55 Z", "#172c46"),
                ],
            ),
        },
    }


class ProjectArtValidationTest(unittest.TestCase):
    def test_accepts_valid_art_at_path_and_label_limits_and_allows_cover_reuse(self):
        topics = _topics()
        art = _reply()
        self.assertEqual(validate_project_art(art, topics), art)

        reused = deepcopy(art)
        reused["cover"] = deepcopy(reused["topics"]["cache"])
        self.assertEqual(validate_project_art(reused, topics), reused)

        full = _reply()
        full["cover"]["label"] = "l" * 16
        full["cover"]["paths"] = [_path()] * 8
        full["topics"]["cache"]["paths"] = [
            _path("M -150,-150 C -150 0 150 0 150 150 L -.5 0 Z", fill="#6d4bd8"),
            _path("M 0 0 L 10 10"),
        ]
        self.assertEqual(validate_project_art(full, topics), full)

    def test_accepts_topic_id_alias_and_every_storyboard_palette_fill(self):
        topics = [{"topicId": "cache", "title": "Cache expiry"}]
        for fill in FILLS:
            with self.subTest(fill=fill):
                art = _reply()
                art["topics"] = {"cache": _asset("Storage box")}
                art["topics"]["cache"]["paths"][0]["fill"] = fill
                self.assertEqual(validate_project_art(art, topics), art)

    def test_rejects_bad_root_shapes_and_topic_key_sets(self):
        topics = _topics()
        art = _reply()
        for reply in (
            None,
            [],
            {},
            {**art, "fps": 24},
            {**art, "cover": None},
            {**art, "topics": []},
            {**art, "topics": {"cache": art["topics"]["cache"]}},
            {**art, "topics": {**art["topics"], "other": _asset()}},
        ):
            with self.subTest(reply=reply):
                with self.assertRaises(ValueError):
                    validate_project_art(reply, topics)

    def test_rejects_bad_topic_inputs(self):
        art = _reply()
        for topics in (
            None,
            [],
            "cache",
            [None],
            [{}],
            [{"id": ""}],
            [{"id": 4}],
            [{"id": "cache"}, {"id": "cache"}],
        ):
            with self.subTest(topics=topics):
                with self.assertRaises(ValueError):
                    validate_project_art(art, topics)

    def test_rejects_bad_asset_shapes(self):
        topics = _topics()
        bad_assets = (
            None,
            [],
            {"label": "Signal box"},
            {"paths": _asset()["paths"]},
            {"label": "Signal box", "paths": _asset()["paths"], "stroke": "#000000"},
            {"label": "", "paths": _asset()["paths"]},
            {"label": "l" * 17, "paths": _asset()["paths"]},
            {"label": 5, "paths": _asset()["paths"]},
            {"label": "Signal box", "paths": []},
            {"label": "Signal box", "paths": [_path()]},
            {"label": "Signal box", "paths": [_path()] * 9},
            {"label": "Signal box", "paths": "not a list"},
        )
        for asset in bad_assets:
            with self.subTest(asset=asset):
                art = _reply()
                art["cover"] = asset
                with self.assertRaisesRegex(ValueError, "cover"):
                    validate_project_art(art, topics)

    def test_rejects_unsafe_and_out_of_bounds_paths(self):
        topics = _topics()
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
                art = _reply()
                art["topics"]["cache"]["paths"][0] = _path(d=d)
                with self.assertRaisesRegex(ValueError, r"paths\[0\]\.d"):
                    validate_project_art(art, topics)

    def test_rejects_bad_path_records_and_fills(self):
        topics = _topics()
        bad_paths = (
            {"d": "M 0 0 L 10 10 Z", "fill": "#3165df", "stroke": "red"},
            {"d": "M 0 0 L 10 10 Z"},
            {"fill": "#3165df"},
            {"d": "M 0 0 L 10 10 Z", "fill": "url(#x)"},
            {"d": "M 0 0 L 10 10 Z", "fill": "red"},
            {"d": "M 0 0 L 10 10 Z", "fill": "#ff0000"},
            {"d": "M 0 0 L 10 10 Z", "fill": "var(--x)"},
            {"d": "M 0 0 L 10 10 Z", "fill": "#abc"},
            {"d": "M 0 0 L 10 10 Z", "fill": None},
        )
        for path in bad_paths:
            with self.subTest(path=path):
                art = _reply()
                art["topics"]["cache"]["paths"][0] = path
                with self.assertRaisesRegex(ValueError, r"paths\[0\]"):
                    validate_project_art(art, topics)


class ProjectArtTurnTest(unittest.IsolatedAsyncioTestCase):
    async def test_sends_project_topics_and_feedback_and_validates_the_reply(self):
        topics = _topics()
        art = _reply()
        content = [{"type": "text", "text": json.dumps(art)}]
        model = Mock()
        model.bind.return_value.ainvoke = AsyncMock(return_value=SimpleNamespace(content=content))
        with patch("agent.graph._llm", return_value=model) as llm:
            result = await project_art_turn(
                "Learn caching",
                "Explain cache expiry and retries",
                topics,
                "Make the storage box clearer",
            )
        self.assertEqual(result, art)
        llm.assert_called_once_with(IN_DEPTH_REPLY_TOKENS)
        model.bind.assert_called_once_with(response_format={"type": "json_object"})
        system, user = model.bind.return_value.ainvoke.call_args.args[0]
        self.assertEqual(system[0], "system")
        self.assertEqual(system[1], PROJECT_ART_PROMPT)
        self.assertEqual(user[0], "user")
        for detail in (
            "Learn caching",
            "Explain cache expiry and retries",
            "cache",
            "Cache expiry",
            "retry",
            "Retries",
            "Make the storage box clearer",
        ):
            self.assertIn(detail, user[1])
        for phrase in (
            "distinct",
            "2 to 8",
            "16 characters",
            "storyboard",
            "#fff8e7",
            "#172c46",
            "answer",
            "no unknown keys",
        ):
            self.assertIn(phrase.lower(), system[1].lower())

    async def test_omits_feedback_when_empty_and_rejects_bad_replies(self):
        topics = _topics()
        art = _reply()
        model = Mock()
        model.bind.return_value.ainvoke = AsyncMock(
            return_value=SimpleNamespace(content=json.dumps(art))
        )
        with patch("agent.graph._llm", return_value=model):
            await project_art_turn("Learn caching", "Explain caching", topics)
        user = model.bind.return_value.ainvoke.call_args.args[0][1][1]
        self.assertNotIn("Previous attempt failed", user)

        for reply in ("not JSON", '{"cover": {}}', json.dumps({**art, "topics": {}})):
            with self.subTest(reply=reply):
                model.bind.return_value.ainvoke.return_value = SimpleNamespace(content=reply)
                with patch("agent.graph._llm", return_value=model):
                    with self.assertRaises(ValueError):
                        await project_art_turn("Learn caching", "Explain caching", topics)

    async def test_rejects_bad_topics_before_calling_the_model(self):
        model = Mock()
        with patch("agent.graph._llm", return_value=model) as llm:
            with self.assertRaises(ValueError):
                await project_art_turn("Learn caching", "Explain caching", [{"id": ""}])
        llm.assert_not_called()
