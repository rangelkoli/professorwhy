import base64
import json
import subprocess
import sys
from pathlib import Path
from types import SimpleNamespace

import pytest

from agent import graph
from app import story_vision


class FakeModel:
    def __init__(self, reply):
        self.reply = reply
        self.bound = None
        self.messages = None
        self.calls = 0

    def bind(self, **kwargs):
        self.bound = kwargs
        return self

    async def ainvoke(self, messages):
        self.calls += 1
        self.messages = messages
        if isinstance(self.reply, Exception):
            raise self.reply
        content = self.reply if isinstance(self.reply, str) else json.dumps(self.reply)
        return SimpleNamespace(content=content)


def use_model(monkeypatch, reply):
    model = FakeModel(reply)
    monkeypatch.setattr(graph, "_llm", lambda *_args, **_kwargs: model)
    return model


def vision_env(monkeypatch, model="accounts/fireworks/models/vision-test"):
    monkeypatch.setenv("REEL_VISION_MODEL", model)
    return model


def write_inputs(tmp_path, beat_count=2, image_count=None, suffix=".jpeg"):
    if image_count is None:
        image_count = beat_count
    story = {
        "title": "Why caches expire",
        "durationInFrames": 960,
        "beats": [
            {
                "from": index * 360,
                "say": f"Beat {index + 1} explains the cached answer.",
                "caption": f"Caption {index + 1}",
                "heading": f"Heading {index + 1}",
                "format": "flow",
                "action": f"Show action {index + 1}",
                "objects": [{"asset": "cache", "label": f"Cache {index + 1}"}],
            }
            for index in range(beat_count)
        ],
    }
    story_path = tmp_path / "story.json"
    story_path.write_text(json.dumps(story), encoding="utf-8")
    previews = []
    for index in range(image_count):
        path = tmp_path / f"beat-{index}{suffix}"
        path.write_bytes(b"\xff\xd8preview-" + str(index).encode())
        previews.append(path)
    return story_path, previews, story


def run_cli(story_path, previews):
    return story_vision.main([str(story_path), *(str(path) for path in previews)])


def test_acceptance_sends_story_and_ordered_jpeg_data_urls_to_bound_vision_model(
    tmp_path, monkeypatch, capsys
):
    story_path, previews, story = write_inputs(tmp_path)
    model_name = vision_env(monkeypatch)
    model = use_model(monkeypatch, {"accepted": True, "issues": []})

    assert run_cli(story_path, previews) == 0
    captured = capsys.readouterr()
    assert captured.out == ""
    assert captured.err == ""
    assert model.calls == 1
    assert model.bound == {"model": model_name}

    system, user = model.messages
    assert system[0] == "system"
    assert "Reply with exactly one JSON object" in system[1]
    assert user[0] == "user"
    content = user[1]
    assert content[0]["type"] == "text"
    assert story["title"] in content[0]["text"]
    assert story["beats"][0]["say"] in content[0]["text"]
    assert story["beats"][1]["say"] in content[0]["text"]

    image_blocks = content[1:]
    assert [block["type"] for block in image_blocks] == ["image_url", "image_url"]
    expected = [
        "data:image/jpeg;base64," + base64.b64encode(path.read_bytes()).decode("ascii")
        for path in previews
    ]
    assert [block["image_url"]["url"] for block in image_blocks] == expected
    assert expected[0] != expected[1]


def test_rejection_exits_2_with_sanitized_concise_actionable_stderr(tmp_path, monkeypatch, capsys):
    story_path, previews, _story = write_inputs(tmp_path)
    vision_env(monkeypatch)
    use_model(
        monkeypatch,
        {
            "accepted": False,
            "issues": [
                {
                    "beat": 2,
                    "problem": (
                        "\x1b[31mTitle overlaps arrow\x1b[0m\n"
                        "at /Users/rangel/private/frame.jpg api_key=sk-secret12345678 "
                        + "word " * 80
                    ),
                    "fix": "Move the title up and shorten it\n" + "x" * 300,
                }
            ],
        },
    )

    assert run_cli(story_path, previews) == 2
    captured = capsys.readouterr()
    assert captured.out == ""
    error = captured.err
    assert error.startswith("story rejected: beat 2:")
    assert "Title overlaps arrow" in error
    assert "Fix: Move the title up and shorten it" in error
    assert "\x1b" not in error
    assert error.count("\n") == 1
    assert "sk-secret" not in error
    assert "/Users/rangel" not in error
    assert "[redacted]" in error
    assert "[path]" in error
    assert len(error.rstrip("\n")) <= story_vision.MAX_REJECTION_CHARS


def test_rejection_keeps_only_a_few_bounded_issues(tmp_path, monkeypatch, capsys):
    story_path, previews, _story = write_inputs(tmp_path)
    vision_env(monkeypatch)
    issues = [
        {"beat": 1, "problem": f"problem-{index} " + "p" * 300, "fix": f"fix-{index} " + "f" * 300}
        for index in range(8)
    ]
    use_model(monkeypatch, {"accepted": False, "issues": issues})

    assert run_cli(story_path, previews) == 2
    error = capsys.readouterr().err
    assert "problem-0" in error
    assert "problem-3" in error
    assert "problem-4" not in error
    assert len(error.rstrip("\n")) <= story_vision.MAX_REJECTION_CHARS


def test_rejection_without_issue_details_still_exits_2_with_actionable_fallback(
    tmp_path, monkeypatch, capsys
):
    story_path, previews, _story = write_inputs(tmp_path)
    vision_env(monkeypatch)
    use_model(monkeypatch, {"accepted": False, "issues": []})

    assert run_cli(story_path, previews) == 2
    assert capsys.readouterr().err == (
        "story rejected: fix the visual defects in the flagged preview frames and rerun.\n"
    )


def test_accepts_fenced_json_and_issue_aliases(tmp_path, monkeypatch, capsys):
    story_path, previews, _story = write_inputs(tmp_path)
    vision_env(monkeypatch)
    use_model(
        monkeypatch,
        '```json\n{"accepted": false, "issues": [{"beat": 1, "issue": "Tiny label", "fix": "Enlarge it"}]}\n```',
    )

    assert run_cli(story_path, previews) == 2
    error = capsys.readouterr().err
    assert "beat 1: Tiny label Fix: Enlarge it" in error


@pytest.mark.parametrize(("beats", "images", "expected"), [(2, 1, "expected 2 preview JPEGs"), (1, 2, "expected 1 preview JPEG")])
def test_one_image_per_beat_is_required(tmp_path, monkeypatch, capsys, beats, images, expected):
    story_path, previews, _story = write_inputs(tmp_path, beat_count=beats, image_count=images)
    vision_env(monkeypatch)

    def unexpected_model(*_args, **_kwargs):
        raise AssertionError("model must not be called when preview count is wrong")

    monkeypatch.setattr(graph, "_llm", unexpected_model)
    assert run_cli(story_path, previews) == 1
    error = capsys.readouterr().err
    assert expected in error
    assert f"got {images}" in error


def test_explicit_vision_model_env_is_required_even_when_text_model_env_exists(
    tmp_path, monkeypatch, capsys
):
    story_path, previews, _story = write_inputs(tmp_path, beat_count=1, image_count=1)
    monkeypatch.delenv("REEL_VISION_MODEL", raising=False)
    monkeypatch.setenv("FIREWORKS_MODEL", "text-only-model")

    def unexpected_model(*_args, **_kwargs):
        raise AssertionError("model must not be initialized without explicit opt-in")

    monkeypatch.setattr(graph, "_llm", unexpected_model)
    assert run_cli(story_path, previews) == 1
    error = capsys.readouterr().err
    assert "REEL_VISION_MODEL" in error
    assert "Traceback" not in error


@pytest.mark.parametrize(
    "bad_story",
    [
        "{",
        "[]",
        '{"beats": []}',
        '{"beats": [{}]}',
        '{"beats": "not a list"}',
    ],
)
def test_bad_story_is_a_clear_failure(tmp_path, monkeypatch, capsys, bad_story):
    story_path = tmp_path / "story.json"
    story_path.write_text(bad_story, encoding="utf-8")
    preview = tmp_path / "beat-0.jpg"
    preview.write_bytes(b"\xff\xd8preview")
    vision_env(monkeypatch)

    def unexpected_model(*_args, **_kwargs):
        raise AssertionError("model must not be called for a bad story")

    monkeypatch.setattr(graph, "_llm", unexpected_model)
    assert run_cli(story_path, [preview]) == 1
    error = capsys.readouterr().err
    assert error.startswith("story_vision: ")
    assert "Traceback" not in error


@pytest.mark.parametrize(
    "bad_path",
    [
        "https://example.com/story.json",
        "file:///tmp/story.json",
        "data:application/json,{}",
    ],
)
def test_remote_story_paths_are_rejected(tmp_path, monkeypatch, capsys, bad_path):
    _story_path, previews, _story = write_inputs(tmp_path, beat_count=1, image_count=1)
    vision_env(monkeypatch)
    assert story_vision.main([bad_path, str(previews[0])]) == 1
    error = capsys.readouterr().err
    assert "story must be a local file path" in error


@pytest.mark.parametrize(
    "bad_path",
    [
        "https://example.com/beat.jpg",
        "file:///tmp/beat.jpg",
        "data:image/jpeg;base64,AAAA",
        "//server/share/beat.jpg",
    ],
)
def test_remote_preview_paths_are_rejected(tmp_path, monkeypatch, capsys, bad_path):
    story_path, _previews, _story = write_inputs(tmp_path, beat_count=1, image_count=1)
    vision_env(monkeypatch)
    assert story_vision.main([str(story_path), bad_path]) == 1
    error = capsys.readouterr().err
    assert "preview 1 must be a local file path" in error


def test_missing_and_non_jpeg_previews_are_clear_failures(tmp_path, monkeypatch, capsys):
    story_path, _previews, _story = write_inputs(tmp_path, beat_count=1, image_count=1)
    vision_env(monkeypatch)

    missing = tmp_path / "missing.jpg"
    assert story_vision.main([str(story_path), str(missing)]) == 1
    assert "preview 1 not found" in capsys.readouterr().err

    png = tmp_path / "beat.png"
    png.write_bytes(b"\x89PNG\r\n\x1a\n")
    assert story_vision.main([str(story_path), str(png)]) == 1
    assert "preview 1 must be a .jpg or .jpeg file" in capsys.readouterr().err


@pytest.mark.parametrize(
    "reply",
    [
        "not json",
        "[]",
        '{"issues": []}',
        '{"accepted": "maybe", "issues": []}',
    ],
)
def test_malformed_model_verdict_is_a_clear_failure(tmp_path, monkeypatch, capsys, reply):
    story_path, previews, _story = write_inputs(tmp_path, beat_count=1, image_count=1)
    vision_env(monkeypatch)
    use_model(monkeypatch, reply)

    assert run_cli(story_path, previews) == 1
    error = capsys.readouterr().err
    assert error.startswith("story_vision: ")
    assert "vision model" in error
    assert "Traceback" not in error


def test_model_failure_is_sanitized_and_does_not_print_a_traceback(tmp_path, monkeypatch, capsys):
    story_path, previews, _story = write_inputs(tmp_path, beat_count=1, image_count=1)
    vision_env(monkeypatch)
    use_model(
        monkeypatch,
        RuntimeError("upstream failed\napi_key=sk-supersecret123456 /Users/rangel/private/file"),
    )

    assert run_cli(story_path, previews) == 1
    error = capsys.readouterr().err
    assert error.startswith("story_vision: vision model request failed:")
    assert "upstream failed" in error
    assert "\n" not in error.rstrip("\n")
    assert "sk-supersecret" not in error
    assert "/Users/rangel" not in error
    assert "Traceback" not in error


def test_module_entrypoint_prints_usage_and_fails_without_network():
    backend = Path(__file__).resolve().parents[1]
    proc = subprocess.run(
        [sys.executable, "-m", "app.story_vision"],
        cwd=backend,
        capture_output=True,
        text=True,
        timeout=30,
        check=False,
    )
    assert proc.returncode == 1
    assert "usage: python -m app.story_vision <story.json path> <ordered preview jpeg paths...>" in proc.stderr
    assert proc.stdout == ""


def test_content_text_skips_reasoning_blocks():
    reply = {
        "content": [
            {"type": "reasoning", "text": "private thoughts"},
            {"type": "thinking", "text": "more thoughts"},
            {"type": "reasoning_content", "text": "hidden"},
            {"type": "text", "text": '{"accepted": true, "issues": []}'},
        ]
    }
    assert story_vision._content_text(reply) == '{"accepted": true, "issues": []}'
