"""One-shot backfill that adds animated scenes to stored lessons without touching their prose."""

import argparse
import asyncio
import copy
import logging
from typing import Any

import agent
from pydantic import BaseModel, ValidationError

from app import db
from app.main import Lesson, Scene, require_animated

logger = logging.getLogger("backfill_scenes")


def _dicts(value: Any):
    if isinstance(value, BaseModel):
        value = value.model_dump()
    if isinstance(value, dict):
        yield value
        for child in value.values():
            yield from _dicts(child)
    elif isinstance(value, list):
        for child in value:
            yield from _dicts(child)


def scene_animated(scene: Scene | dict | None) -> bool:
    if scene is None:
        return False
    data = scene.model_dump() if isinstance(scene, BaseModel) else scene
    if not isinstance(data, dict):
        return False
    title = data.get("title")
    if not isinstance(title, str) or not title.strip():
        return False
    beats = data.get("beats")
    if isinstance(beats, list) and beats:
        return True
    nodes = list(_dicts(data))
    has_motion = any(node.get("motion") for node in nodes)
    steps = {
        node["step"]
        for node in nodes
        if isinstance(node.get("step"), int) and not isinstance(node.get("step"), bool)
    }
    return has_motion or len(steps) >= 2


def missing_scenes(lesson: Lesson) -> list[int]:
    """Flat indices of teaching parts whose scene is missing or not animated."""
    return [
        index
        for index, part in enumerate(lesson.flat_parts())
        if part.teachBack is None and not scene_animated(part.scene)
    ]


def _check_animated(lesson: Lesson) -> None:
    require_animated(lesson)


def _stored_parts(stored: dict) -> list[dict]:
    if stored.get("timeline") is not None:
        return [item for item in stored["timeline"] if isinstance(item, dict) and item.get("kind") == "segment"]
    if stored.get("sublessons"):
        return [part for sublesson in stored["sublessons"] for part in sublesson["parts"]]
    return stored["parts"]


def _log_failure(what: str, exc: Exception) -> None:
    if isinstance(exc, ValidationError):
        logger.warning(
            "%s failed validation: %s",
            what,
            [(error["type"], error["loc"]) for error in exc.errors()],
        )
    elif isinstance(exc, ValueError):
        logger.warning("%s failed: %s", what, exc)
    else:
        logger.warning("%s failed: %s", what, type(exc).__name__)


def _parse_scenes(reply: Any, wanted: list[int]) -> dict[int, dict]:
    if not isinstance(reply, dict) or not isinstance(reply.get("scenes"), list):
        raise ValueError("reply has no scenes list")
    found: dict[int, dict] = {}
    for item in reply["scenes"]:
        if not isinstance(item, dict):
            continue
        index = item.get("index")
        if not isinstance(index, int) or isinstance(index, bool) or index not in wanted:
            continue
        if index in found:
            continue
        try:
            scene = Scene.model_validate(item.get("scene"))
        except ValidationError as exc:
            _log_failure(f"scene {index}", exc)
            continue
        if not scene_animated(scene):
            continue
        found[index] = scene.model_dump(mode="json", by_alias=True, exclude_none=True)
    if not found:
        raise ValueError("reply has no usable scenes")
    return found


async def _scenes_for(goal: str, topic_title: str, parts: list[dict]) -> dict[int, dict] | None:
    found: dict[int, dict] = {}
    remaining = parts
    for attempt in range(2):
        try:
            reply = await agent.scenes_turn(goal, topic_title, remaining)
            found.update(_parse_scenes(reply, [part["index"] for part in remaining]))
        except Exception as exc:
            _log_failure(f"scenes_turn attempt {attempt + 1}", exc)
        remaining = [part for part in parts if part["index"] not in found]
        if not remaining:
            break
    return found or None


async def run(dry_run: bool = False) -> None:
    projects: dict[int, dict | None] = {}
    for user_id, project_id, topic_id, raw in await db.all_lessons():
        label = f"lesson {project_id}/{topic_id}"
        try:
            lesson = Lesson.model_validate(raw)
        except Exception as exc:
            _log_failure(label, exc)
            continue
        wanted = missing_scenes(lesson)
        if not wanted:
            continue
        if project_id not in projects:
            projects[project_id] = await db.project(user_id, project_id)
        project = projects[project_id]
        if project is None:
            logger.warning("%s: project not found", label)
            continue
        topic = next((t for t in project["topics"] if t.get("id") == topic_id), None)
        topic_title = topic["title"] if topic else topic_id
        goal = project["goal"] or project["title"]
        if dry_run:
            print(f"{label}: would add scenes to parts {wanted}")
            continue
        flat = lesson.flat_parts()
        parts = [{"index": index, "prose": flat[index].prose} for index in wanted]
        scenes = await _scenes_for(goal, topic_title, parts)
        if scenes is None:
            logger.warning("%s: no valid scenes after retry, left unchanged", label)
            continue
        merged = copy.deepcopy(raw)
        stored_parts = _stored_parts(merged)
        for index, scene in scenes.items():
            stored_parts[index]["scene"] = scene
        try:
            updated = Lesson.model_validate(merged)
            _check_animated(updated)
        except ValueError as exc:
            # A partial reply still saves the scenes that passed, so a rerun resumes from there.
            try:
                updated = Lesson.model_validate(merged)
            except Exception as inner:
                _log_failure(f"{label} merged", inner)
                continue
            logger.warning("%s: partial backfill (%s)", label, exc)
        except Exception as exc:
            _log_failure(f"{label} merged", exc)
            continue
        current = await db.read_lesson(user_id, project_id, topic_id)
        if current != raw:
            logger.warning("%s: lesson changed during backfill, skipped", label)
            continue
        stored = await db.write_lesson(
            user_id, project_id, topic_id, updated.stored(), overwrite=True
        )
        if stored is None:
            logger.warning("%s: write found no project", label)
        else:
            print(f"{label}: added scenes to parts {sorted(scenes)}")


def main() -> None:
    parser = argparse.ArgumentParser(description="Add animated scenes to stored lessons.")
    parser.add_argument("--dry-run", action="store_true", help="print what would change without writing")
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
    asyncio.run(run(dry_run=args.dry_run))


if __name__ == "__main__":
    main()
