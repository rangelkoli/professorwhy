"""Prototype: one fast decision call fills a fixed Remotion template, then renders a reel."""

import asyncio
import json
import os
import subprocess
import sys
import time
from pathlib import Path

from dotenv import load_dotenv

load_dotenv(Path(__file__).resolve().parents[1] / ".env")

import agent
from app import tts

ROOT = Path(__file__).resolve().parents[2]
RENDERER = ROOT / "renderer" / "render-template.mjs"
CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
TEMPLATES = {"flow", "compare", "cause"}
PALETTES = ["paper", "dark", "blueprint", "sunset", "mint"]
BACKGROUNDS = ["dots", "grid", "rings", "plain"]
LAYOUTS = ["center", "left"]
MOTIONS = ["pop", "slide", "fade"]
ACCENTS = ["violet", "blue", "green", "amber", "red"]
ICONS = {
    "database", "browser", "server", "clock", "lock", "key",
    "cache", "cloud", "user", "file", "network", "gear",
}


def validate(d: dict) -> dict:
    if not isinstance(d, dict):
        raise ValueError("decision must be an object")
    template = d.get("template")
    if template not in TEMPLATES:
        raise ValueError(f"template must be one of {sorted(TEMPLATES)}")
    title, concept = d.get("title"), d.get("concept")
    if not isinstance(title, str) or not 1 <= len(title) <= 80:
        raise ValueError("title must be 1 to 80 characters")
    if not isinstance(concept, str) or not 1 <= len(concept) <= 40:
        raise ValueError("concept must be 1 to 40 characters")
    duration = d.get("durationInFrames")
    if not isinstance(duration, int) or not 900 <= duration <= 1440:
        raise ValueError("durationInFrames must be 900 to 1440")
    if d.get("fps", 24) != 24:
        raise ValueError("fps must be 24")
    nodes = d.get("nodes")
    if not isinstance(nodes, list) or not 2 <= len(nodes) <= 6:
        raise ValueError("nodes must list 2 to 6 items")
    ids: set[str] = set()
    clean_nodes = []
    for i, node in enumerate(nodes):
        if not isinstance(node, dict) or not isinstance(node.get("id"), str) or not node["id"]:
            raise ValueError(f"node {i} needs an id")
        if node["id"] in ids:
            raise ValueError(f"duplicate node id {node['id']!r}")
        ids.add(node["id"])
        if not isinstance(node.get("label"), str) or not node["label"].strip():
            raise ValueError(f"node {i} needs a label")
        if node.get("icon") is not None and node["icon"] not in ICONS:
            raise ValueError(f"node {i} has unknown icon {node['icon']!r}")
        clean_nodes.append(
            {
                "id": node["id"],
                "label": node["label"][:24],
                "note": node.get("note"),
                "tone": node.get("tone") if node.get("tone") in (1, 2, 3, 4, 5) else 1,
                "icon": node.get("icon"),
                "column": node.get("column") if node.get("column") in (0, 1) else None,
                "role": node.get("role") if node.get("role") in ("trigger", "mechanism", "effect") else None,
            }
        )
    if template == "cause":
        roles = [node.get("role") for node in clean_nodes]
        if roles.count("trigger") != 1 or roles.count("effect") != 1 or not 1 <= roles.count("mechanism") <= 3:
            raise ValueError("cause needs one trigger, 1 to 3 mechanisms and one effect")
    links = []
    for i, link in enumerate(d.get("links") or []):
        if not isinstance(link, dict) or link.get("from") not in ids or link.get("to") not in ids:
            raise ValueError(f"link {i} must connect two node ids")
        links.append({"from": link["from"], "to": link["to"]})
    beats = d.get("beats")
    if not isinstance(beats, list) or not 3 <= len(beats) <= 7:
        raise ValueError("beats must list 3 to 7 items")
    clean_beats = []
    last = -1
    revealed: set[str] = set()
    for i, beat in enumerate(beats):
        if not isinstance(beat, dict):
            raise ValueError(f"beat {i} must be an object")
        say = beat.get("say")
        if not isinstance(say, str) or not 1 <= len(say) <= 200:
            raise ValueError(f"beat {i} needs a say line")
        start = beat.get("from")
        if not isinstance(start, int) or isinstance(start, bool):
            raise ValueError(f"beat {i} needs an integer from")
        if i == 0 and start != 0:
            raise ValueError("first beat must start at frame 0")
        if start <= last or start >= duration or (i > 0 and start - last < 60):
            raise ValueError(f"beat {i} from {start} must increase by at least 60 and fit the video")
        last = start
        reveal = [item for item in (beat.get("reveal") or []) if item in ids]
        revealed.update(reveal)
        focus = beat.get("focus") if beat.get("focus") in ids else None
        caption = beat.get("caption") if isinstance(beat.get("caption"), str) and beat.get("caption").strip() else say
        clean_beats.append(
            {"say": say, "caption": caption[:160], "from": start, "reveal": reveal, "focus": focus}
        )
    missing = ids - revealed
    if missing:
        raise ValueError(f"nodes never revealed: {sorted(missing)}")
    raw_style = d.get("style") if isinstance(d.get("style"), dict) else {}
    style = {
        "palette": raw_style.get("palette") if raw_style.get("palette") in PALETTES else "paper",
        "background": raw_style.get("background") if raw_style.get("background") in BACKGROUNDS else "dots",
        "layout": raw_style.get("layout") if raw_style.get("layout") in LAYOUTS else "center",
        "motion": raw_style.get("motion") if raw_style.get("motion") in MOTIONS else "pop",
        "accent": raw_style.get("accent") if raw_style.get("accent") in ACCENTS else "violet",
    }
    return {
        "template": template,
        "title": title[:60],
        "concept": concept[:40],
        "columns": d.get("columns") if template == "compare" else None,
        "style": style,
        "nodes": clean_nodes,
        "links": links,
        "beats": clean_beats,
        "durationInFrames": duration,
        "fps": 24,
    }


def rotate(value: str, options: list[str]) -> str:
    return options[(options.index(value) + 1) % len(options)]


def make_unique(decision: dict, previous: dict | None) -> dict:
    """Guarantee the new reel differs from the previous one in at least palette and one other style field."""
    if not previous:
        return decision
    style = dict(decision["style"])
    prev_style = previous.get("style", {})
    if style["palette"] == prev_style.get("palette"):
        style["palette"] = rotate(style["palette"], PALETTES)
    if style["background"] == prev_style.get("background"):
        style["background"] = rotate(style["background"], BACKGROUNDS)
    if style["accent"] == prev_style.get("accent"):
        style["accent"] = rotate(style["accent"], ACCENTS)
    if style["motion"] == prev_style.get("motion"):
        style["motion"] = rotate(style["motion"], MOTIONS)
    if decision["template"] == previous.get("template") and style["layout"] == prev_style.get("layout"):
        style["layout"] = rotate(style["layout"], LAYOUTS)
    return {**decision, "style": style}


async def synthesize(beats: list[dict], public: Path) -> None:
    public.mkdir(parents=True, exist_ok=True)
    sem = asyncio.Semaphore(3)

    async def one(i: int, beat: dict) -> None:
        async with sem:
            data = await asyncio.to_thread(tts.synthesize, beat["say"])
        ext = "wav" if data[:4] == b"RIFF" else "mp3"
        name = f"voice-{i}.{ext}"
        (public / name).write_bytes(data)
        beat["audio"] = name

    await asyncio.gather(*(one(i, beat) for i, beat in enumerate(beats)))


async def render_one(topic: dict, goal: str, out_dir: Path, previous: dict | None) -> dict:
    started = time.monotonic()
    decision = validate(await agent.decision_turn(goal, topic, avoid=previous))
    decision = make_unique(decision, previous)
    decided = time.monotonic()
    out_dir.mkdir(parents=True, exist_ok=True)
    await synthesize(decision["beats"], out_dir / "public")
    voiced = time.monotonic()
    props = out_dir / "props.json"
    props.write_text(json.dumps(decision, ensure_ascii=False), encoding="utf-8")
    output = out_dir / "template-reel.mp4"
    cmd = ["node", str(RENDERER), str(props), str(output)]
    if Path(CHROME).exists():
        cmd.append(CHROME)
    proc = await asyncio.create_subprocess_exec(
        *cmd,
        cwd=str(ROOT / "frontend"),
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE,
    )
    stdout, stderr = await proc.communicate()
    if proc.returncode != 0:
        print(stderr.decode("utf-8", "replace")[-1200:])
        raise SystemExit(1)
    timing = json.loads(stdout.decode().strip().splitlines()[-1])
    ended = time.monotonic()
    print(
        json.dumps(
            {
                "template": decision["template"],
                "style": decision["style"],
                "decisionMs": round((decided - started) * 1000),
                "ttsMs": round((voiced - decided) * 1000),
                **timing,
                "totalMs": round((ended - started) * 1000),
                "output": str(output),
            },
            indent=2,
        )
    )
    return decision


async def main() -> None:
    base = Path(sys.argv[1]) if len(sys.argv) > 1 else Path.cwd() / ".decision-demo"
    topics = [
        ({"title": "Why caches expire", "objective": "Explain what a TTL does to a cached answer.", "known": False}, "Understand why caches expire"),
        ({"title": "Idempotent retries", "objective": "Explain why a retry key makes retries safe.", "known": False}, "Understand idempotent retries"),
    ]
    previous = None
    for index, (topic, goal) in enumerate(topics, 1):
        previous = await render_one(topic, goal, base / f"reel-{index}", previous)

if __name__ == "__main__":
    asyncio.run(main())
