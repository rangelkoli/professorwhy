import json
import os
import unittest
from copy import deepcopy
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock, patch

from agent.authored import ANIMATION_REPLY_TOKENS, _escalation_llm, animation_turn, script_turn, validate_script


def script_fixture():
    lines = [
        "The shop changes the price while your browser still has yesterday's page.",
        "The browser begins by checking its own saved copy instead of asking.",
        "The saved copy is quick because it does not need the network.",
        "But that copy still shows the price from before the shop changed it.",
        "An expiry tells the browser when the saved price needs another look.",
        "After that point the browser asks the shop for a fresh answer.",
        "Now the new price appears and the browser can save that copy.",
        "Expiry trades a quick answer now for a fresh answer when needed.",
    ]
    plans = [
        "A shopkeeper flips a price tag while a browser holds an old tag.",
        "The browser opens its desk drawer to find the old tag.",
        "Hands move on a clock until the drawer tag expires.",
        "A new tag travels from the shop back into the drawer.",
    ]
    return {
        "title": "Why cached prices expire",
        "beats": [
            {"say": line, "scene": index // 2, "visual": plans[index // 2]}
            for index, line in enumerate(lines)
        ],
    }


CODE = """import React from 'react';
import {useCurrentFrame} from 'remotion';
import {Canvas, Label} from './kit';
import type {SceneProps} from './timing';
const Scene1: React.FC<SceneProps> = ({scene}) => {
  const frame = useCurrentFrame();
  const visible = frame >= scene.sentences[0].startFrame;
  return <Canvas>{visible && <Label x={540} y={800} text="Price tag" />}</Canvas>;
};
const Scene2: React.FC<SceneProps> = () => <Canvas><Label x={540} y={800} text="Drawer" /></Canvas>;
const Scene3: React.FC<SceneProps> = () => <Canvas><Label x={540} y={800} text="Clock" /></Canvas>;
const Scene4: React.FC<SceneProps> = () => <Canvas><Label x={540} y={800} text="New price" /></Canvas>;
export const scenes = [Scene1, Scene2, Scene3, Scene4];"""


def video_fixture():
    script = script_fixture()
    return {
        **script,
        "fps": 30,
        "durationInFrames": 720,
        "beats": [
            {**beat, "from": i * 90, "audio": f"voice/line-{i}.wav"}
            for i, beat in enumerate(script["beats"])
        ],
    }


class ScriptValidationTest(unittest.TestCase):
    def test_accepts_script(self):
        script = script_fixture()
        self.assertEqual(validate_script(script), script)

    def test_rejects_bad_beat_shapes(self):
        for field, value in (
            ("say", ""), ("say", "First. Second."), ("say", "Question? Answer."), ("say", "One sentence. Another sentence."), ("say", "Unterminated"),
            ("say", "word " * 22 + "word."), ("scene", True), ("scene", 1.0),
            ("scene", -1), ("scene", 2), ("visual", None), ("visual", "Different plan"),
            ("from", 5),
        ):
            script = script_fixture()
            script["beats"][1][field] = value
            with self.subTest(field=field, value=value), self.assertRaises(ValueError):
                validate_script(script)

    def test_rejects_beat_scene_and_word_counts(self):
        good = script_fixture()
        for beats, message in (
            (good["beats"][:7], "8 to 16 beats"),
            (good["beats"] + [good["beats"][-1]] * 9, "8 to 16 beats"),
            ([good["beats"][0]] * 4 + good["beats"], "1 to 3 beats"),
            ([{**beat, "scene": 2, "visual": "Shop tag"} if beat["scene"] == 3 else beat
              for beat in good["beats"]], "4 to 7 scenes"),
            ([{**beat, "scene": i} for i, beat in enumerate(good["beats"])], "4 to 7 scenes"),
            ([{**beat, "say": "Too brief."} for beat in good["beats"]], "90 to 155 spoken words"),
            ([{**beat, "say": "word " * 19 + "word."} for beat in good["beats"]], "90 to 155 spoken words"),
        ):
            with self.subTest(message=message), self.assertRaisesRegex(ValueError, message):
                validate_script({**good, "beats": beats})


class AuthoredTurnTest(unittest.IsolatedAsyncioTestCase):
    async def test_script_pass_sends_illustration_lesson_and_feedback(self):
        script = script_fixture()
        feedback = "Make the old price visible."
        topic = {"title": "Cache expiry", "illustration": {"label": "Tag", "paths": [{"d": "M 0 0 L 20 20 Z"}]}}
        lesson = {"text": "The cache stores a café's menu."}
        model = Mock()
        invoke = model.bind.return_value.ainvoke = AsyncMock(return_value=SimpleNamespace(content=json.dumps(script)))
        with patch("agent.graph._llm", return_value=model):
            self.assertEqual(await script_turn("Learn caches", topic, lesson, feedback), script)
            invalid = deepcopy(script)
            invalid["beats"][2]["scene"] = 3
            invoke.return_value = SimpleNamespace(content=json.dumps(invalid))
            with self.assertRaisesRegex(ValueError, "contiguous"):
                await script_turn("Learn caches", topic, lesson)
        model.bind.assert_called_with(response_format={"type": "json_object"})
        system, human = invoke.await_args_list[0].args[0]
        self.assertIn("illustration", system[1])
        self.assertEqual(json.loads(human[1]), {"goal": "Learn caches", "topic": topic, "lesson": lesson, "feedback": feedback})

    async def test_animation_pass_returns_raw_tsx_and_sends_repair_context(self):
        video = {**video_fixture(), "code": "previous source"}
        model = Mock()
        model.ainvoke = AsyncMock(return_value=SimpleNamespace(content=[
            {"type": "reasoning", "text": "scratchpad"}, {"type": "text", "text": f"```tsx\n{CODE}\n```"},
        ]))
        with patch("agent.authored._escalation_llm", return_value=model):
            self.assertEqual(await animation_turn(video, "Fix invalid stroke"), CODE)
        model.bind.assert_not_called()
        system, human = model.ainvoke.await_args.args[0]
        self.assertIn("scene.sentences[i].startFrame", system[1])
        self.assertEqual(json.loads(human[1]), {"video": video, "feedback": "Fix invalid stroke"})

    async def test_animation_repairs_use_the_escalation_model(self):
        first, repair = Mock(), Mock()
        for model in (first, repair):
            model.ainvoke = AsyncMock(return_value=SimpleNamespace(content=CODE))
        with patch("agent.graph._llm", return_value=first), patch("agent.authored._escalation_llm", return_value=repair):
            for feedback, used in (("", first), ("Render failed", repair)):
                with self.subTest(feedback=feedback):
                    first.ainvoke.reset_mock()
                    repair.ainvoke.reset_mock()
                    await animation_turn(video_fixture(), feedback)
                    used.ainvoke.assert_awaited_once()
                    (repair if used is first else first).ainvoke.assert_not_awaited()
        with patch.dict(os.environ, {"OPENAI_API_KEY": "sk-test", "REEL_ESCALATION_MODEL": ""}):
            payload = _escalation_llm()._get_request_payload([("user", "hi")])
        self.assertEqual(payload["model"], "accounts/fireworks/routers/kimi-k3p1-pro-ultrafast")
        with patch.dict(os.environ, {"OPENAI_API_KEY": "sk-test", "REEL_ESCALATION_MODEL": "gpt-6.3-astra"}):
            payload = _escalation_llm()._get_request_payload([("user", "hi")])
        self.assertEqual(payload["model"], "gpt-6.3-astra")
        self.assertEqual(payload["max_completion_tokens"], ANIMATION_REPLY_TOKENS)
        self.assertEqual(payload["reasoning_effort"], "medium")
        self.assertNotIn("max_tokens", payload)

    async def test_animation_rejects_wrong_shape_and_truncation(self):
        model = Mock()
        model.ainvoke = AsyncMock()
        with patch("agent.graph._llm", return_value=model):
            for content in ("", json.dumps({"code": CODE}), CODE.replace("Scene3, Scene4", "Scene4, Scene3"), CODE + "\nAll done!"):
                with self.subTest(content=content), self.assertRaisesRegex(ValueError, "TSX module"):
                    model.ainvoke.return_value = SimpleNamespace(content=content)
                    await animation_turn(video_fixture())
            model.ainvoke.return_value = SimpleNamespace(content=CODE, response_metadata={"finish_reason": "length"})
            with self.assertRaisesRegex(ValueError, "token limit"):
                await animation_turn(video_fixture())

    async def test_animation_rejects_long_timing_without_model_call(self):
        with patch("agent.graph._llm") as model:
            for video in (
                {**video_fixture(), "durationInFrames": 2701},
                {**video_fixture(), "fps": 24},
                {**video_fixture(), "beats": []},
            ):
                with self.subTest(video=video), self.assertRaisesRegex(ValueError, "30 fps"):
                    await animation_turn(video)
        model.assert_not_called()
