"""Run from backend with python -m scripts.reel_timing OUTPUT_DIR."""

import argparse
import asyncio
import json
import os
import tempfile
from pathlib import Path
from time import perf_counter
from unittest.mock import AsyncMock, patch

from dotenv import load_dotenv


async def run():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    parser.add_argument("--title", default="Why popcorn pops")
    parser.add_argument("--objective", help="What the viewer should learn, defaults to the topic title")
    args = parser.parse_args()
    args.objective = args.objective or args.title
    args.output.mkdir(parents=True, exist_ok=True)
    root = Path(tempfile.mkdtemp(dir=args.output.resolve(), prefix="run-"))
    print(root, flush=True)
    load_dotenv()
    os.environ["REEL_CACHE_DIR"] = str(root)
    os.environ.pop("REEL_WORKER_URL", None)
    from app import main, reel_video, tts

    topic = {"id": "sample", "title": args.title, "body": args.objective}
    project = {"goal": args.objective, "topics": [topic]}
    key = ("benchmark", 1, topic["id"])
    stages = []
    progress = reel_video.write_progress

    def mark(name):
        elapsed = perf_counter() - start
        previous = stages[-1]["elapsed"] if stages else 0
        stages.append({"stage": name, "elapsed": elapsed, "seconds": elapsed - previous})
        print(f"{name}: {elapsed - previous:.2f}s ({elapsed:.2f}s total)", flush=True)

    def record(user, project_id, topic_id, phase, value):
        progress(user, project_id, topic_id, phase, value)
        if phase == "voice":
            mark("visual plan")
        elif phase == "rendering" and value == 0.1 and stages[-1]["stage"] == "visual plan":
            mark("narration and captions")
        elif phase == "ready":
            mark("render and checks")

    feedback = main._retry_feedback

    def retry(exc):
        mark(f"failed attempt ({type(exc).__name__})")
        print(feedback(exc), flush=True)
        return feedback(exc)

    start = perf_counter()
    for attempt in range(2):
        try:
            lesson = main.usable_reel(await main.agent.reel_turn(args.objective, main.lesson_topic(topic)))
            break
        except Exception as exc:
            mark(f"failed lesson ({type(exc).__name__})")
            if attempt:
                raise
    mark("lesson")
    with (
        patch.object(main, "_retry_feedback", retry),
        patch.object(main.db, "read_lesson", AsyncMock(return_value=lesson.new_draft())),
        patch.object(main.db, "project", AsyncMock(return_value=project)),
        patch.object(main.illustrations, "for_video", AsyncMock(return_value=None)),
        patch.object(tts, "CACHE_DIR", root / "voice"),
        patch.object(reel_video, "write_progress", record),
    ):
        await main.ensure_reel_video(*key, priority=0)
    total = perf_counter() - start
    meta = reel_video.read_meta(*key)
    report = {
        "title": args.title, "engine": meta.get("engine", "legacy"),
        "total_seconds": total, "stages": stages,
        "video_seconds": meta["durationInFrames"] / reel_video.FPS,
        "video": str(reel_video.video_path(*key)),
    }
    (root / "timing.json").write_text(json.dumps(report, indent=2))
    print(json.dumps(report))


if __name__ == "__main__":
    asyncio.run(run())
