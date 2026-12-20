"""Run from backend with python -m scripts.evaluate_storyboards OUTPUT_DIR [--live]."""

import argparse
import asyncio
import json
import subprocess
from pathlib import Path

from dotenv import load_dotenv



async def main():
    from agent.storyboard import ACTIONS, ASSETS, FORMATS, storyboard_turn, validate_storyboard
    from app import reel_video

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    parser.add_argument("--engine", choices=("storyboard", "explainer"), default="storyboard")
    source = parser.add_mutually_exclusive_group()
    source.add_argument("--input", type=Path, help="Directory of previously generated plans")
    source.add_argument("--live", action="store_true", help="Use the configured model for each lesson")
    args = parser.parse_args()
    if args.input:
        examples = {p.stem: json.loads(p.read_text()) for p in sorted(args.input.glob("*.json"))}
        if not examples:
            parser.error("No JSON plans found")
    else:
        from scripts.story_examples import EXAMPLES
        examples = EXAMPLES
    root = args.output.resolve()
    root.mkdir(parents=True, exist_ok=True)
    (root / "public").mkdir(exist_ok=True)
    gate = asyncio.Semaphore(3)

    async def direct(slug, sample):
        validate_storyboard(sample)
        if not args.live:
            return sample
        topic = {"title": sample["title"], "objective": sample["beats"][-1]["say"]}
        lesson = {"explanation": [beat["say"] for beat in sample["beats"]]}
        async with gate:
            feedback = ""
            for attempt in range(2):
                try:
                    return await storyboard_turn(topic["title"], topic, lesson, feedback=feedback)
                except ValueError as exc:
                    if attempt:
                        raise ValueError(f"{slug}: {exc}") from exc
                    feedback = str(exc)

    stories = await asyncio.gather(*(direct(k, v) for k, v in examples.items()))
    beats = []
    index = {}
    for slug, story in zip(examples, stories, strict=True):
        index[slug] = []
        for beat in story["beats"]:
            start = 72 * len(beats)
            beats.append({**beat, "from": start})
            index[slug].append(f"smoke-{start + 46}.jpeg")
    if not args.live and not args.input:
        assert set(ACTIONS) == {b["action"] for b in beats}
        assert set(FORMATS) == {b["format"] for b in beats}
        assert set(ASSETS) - {"custom"} == {o["asset"] for b in beats for o in b["objects"]}
    filename, fps, _ = reel_video.DATA_ENGINES[args.engine]
    entry = root / filename
    entry.write_text(json.dumps({"title": "Evaluation", "engine": args.engine, "fps": fps, "beats": beats, "durationInFrames": len(beats)*72}))
    (root / "index.json").write_text(json.dumps(index, indent=2))
    subprocess.run(["node", str(reel_video._renderer_script()), str(entry), str(root / "unused.mp4"),
                    reel_video._browser_executable() or "", "--preview-only"], check=True)
    assert all((root / name).stat().st_size for names in index.values() for name in names)
    print(f"{len(stories)} topics, {len(beats)} beat previews in {root}")


if __name__ == "__main__":
    load_dotenv()
    asyncio.run(main())
