"""Live lesson board inside a project lesson: grounded context, board saves and streamed turns."""

import asyncio
import json
import logging
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Response
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field, StringConstraints

from agent.graph import _prior_lines
from app import db, episode, live
from app.auth import require_auth, throttle

logger = logging.getLogger(__name__)

router = APIRouter()

HISTORY_LIMIT = 40
MAX_BOARD_BYTES = 2_000_000
MAX_SUMMARY_CHARS = 20_000
MAX_MESSAGE_CHARS = 4_000
MAX_BOARD_TEXT_CHARS = 20_000


def _main():
    from app import main

    return main


async def _user_id(user: dict = Depends(require_auth)) -> str:
    main = _main()
    return await main.chat_owner(user)


class LiveBoardRequest(BaseModel):
    lesson_rev: Annotated[str, StringConstraints(min_length=1, max_length=64)]
    version: Annotated[int, Field(ge=0)]
    board: dict
    summary: Annotated[str, Field(max_length=MAX_SUMMARY_CHARS)] = ""


class LiveTurnRequest(BaseModel):
    lesson_rev: Annotated[str, StringConstraints(min_length=1, max_length=64)]
    action: Literal["start", "ask", "reteach"]
    message: Annotated[str, Field(max_length=MAX_MESSAGE_CHARS)] = ""
    board: Annotated[str, Field(max_length=MAX_BOARD_TEXT_CHARS)] = ""


def history_window(messages: list[dict], limit: int = HISTORY_LIMIT) -> list[dict]:
    """The tail of stored messages, never starting on a tool reply whose assistant call was cut."""
    window = list(messages[-limit:])
    while window and window[0].get("role") == "tool":
        window.pop(0)
    return window


def _current_index(session: dict, action: str) -> int | None:
    detour = session.get("detour")
    if action == "reteach" and detour:
        return (detour.get("return_to") or {}).get("index")
    return (session.get("cursor") or {}).get("index")


def _current_item(lesson: dict, session: dict, action: str) -> tuple[int | None, dict | None]:
    timeline = lesson.get("timeline") or []
    index = _current_index(session, action)
    if isinstance(index, int) and not isinstance(index, bool) and 0 <= index < len(timeline):
        return index, timeline[index]
    return index, None


def build_context(
    *,
    goal: str,
    topic: dict,
    lesson: dict,
    session: dict,
    action: str,
    prior: list[dict] | None = None,
    knowledge: str = "",
    style: str = "",
) -> str:
    """The server-built system context for one live turn. `lesson` is Lesson.public()."""
    concepts = {concept["id"]: concept for concept in lesson.get("concepts") or []}
    lines = [
        "Lesson context (server-built from the authored plan; never shown to the learner):",
        "",
        f"Learner's goal: {goal}",
        f"Topic: {topic.get('title', '')}",
        f"After this lesson: {topic.get('objective', '')}",
    ]
    if topic.get("known"):
        lines.append("This is a review. Keep the worked example brief before practice.")
    lines += [
        "",
        f"Lesson objective: {lesson.get('objective', '')}",
        f"Wrong picture it replaces: {lesson.get('misconception', '')}",
        "",
        "Concepts:",
    ]
    for concept in lesson.get("concepts") or []:
        aliases = concept.get("aliases") or []
        alias_text = f" (also called {', '.join(aliases)})" if aliases else ""
        lines.append(
            f"- {concept['id']} {concept['name']}{alias_text}: {concept.get('plain', '')} "
            f"Must say: {concept.get('must_say', '')} Analogy seed: {concept.get('analogy_seed', '')}"
        )
    lines += ["", "Concept progress so far:"]
    statuses = session.get("concepts") or {}
    for concept_id, concept in concepts.items():
        status = statuses.get(concept_id) or {}
        lines.append(
            f"- {concept['name']} ({concept_id}): status {status.get('status', 'unseen')}, "
            f"misconception {'yes' if status.get('misconception') else 'no'}, rung {status.get('rung', 0)}"
        )
    detour = session.get("detour")
    if detour:
        concept = concepts.get(detour.get("concept")) or {}
        back = detour.get("return_to") or {}
        lines.append(
            f"Open detour: {concept.get('name', detour.get('concept'))} ({detour.get('concept')}), "
            f"rung {detour.get('rung', 1)}, return to item {back.get('index')} beat {back.get('beat', 0)}"
        )
    else:
        lines.append("Open detour: none")
    index, item = _current_item(lesson, session, action)
    lines.append("")
    if item is None:
        lines.append("Current timeline item: none")
    else:
        lines.append(
            f"Current timeline item (index {index}, {item.get('kind')}) is the only part of the timeline you may teach:"
        )
        # The authored static figure reads as a drawing spec and crowds out run_simulation; keep only the narration.
        shown = {key: value for key, value in item.items() if key != "scene"}
        beats = (item.get("scene") or {}).get("beats")
        if beats:
            shown["beats"] = [
                {key: value for key, value in beat.items() if key not in ("reveal", "focus")} for beat in beats
            ]
        lines.append(json.dumps(shown, ensure_ascii=False, indent=2))
    if prior:
        prior_lines = _prior_lines(prior)
        if prior_lines:
            lines.append("")
            lines.extend(prior_lines)
    if knowledge:
        lines += ["", knowledge]
    if style:
        lines += ["", style]
    lines += [
        "",
        "Lesson rules:",
        "- Present only the current segment's concepts. Never teach ahead to later timeline items.",
        "- The simulation's stages cover every beat of the current item in order, plus a last big-picture stage that ties this segment's concepts together.",
        "- When the main visual is a show_ui table instead, its rows cover those beats in order. A Quiz must never repeat, preview or hint at an authored check.",
        "- If the learner asks something off-plan, answer briefly, then return to the current item.",
        "- Never claim the learner has mastered anything; only the authored checks decide mastery.",
        "- Never reveal a check answer, explanation, or rubric.",
        "- End the turn with one brief question.",
        "- Notes live in a panel beside the board, not on it. Put every note, formula, definition and takeaway in add_note, one short line per call, never in draw_text. This replaces the notes column: use the whole page for the diagram, plus the title.",
    ]
    if action == "reteach":
        lines.append(
            "- Reteach the detour concept on the same board with a different example. Do not advance the lesson."
        )
    return "\n".join(lines)


def turn_instruction(action: str, lesson: dict, session: dict) -> str:
    """The server-written user message for start and reteach turns. Sent to the model, never stored."""
    concepts = {concept["id"]: concept for concept in lesson.get("concepts") or []}
    if action == "start":
        _, item = _current_item(lesson, session, action)
        title = (item or {}).get("title")
        target = f"the segment {title!r}" if title else "the current segment"
        return (
            f"Start now. Present {target} on the board, speaking and drawing in sync, "
            "using only this segment's concepts. Never claim mastery, never reveal a check answer, "
            "and end with one brief question."
        )
    if action == "reteach":
        detour = session.get("detour") or {}
        concept_id = detour.get("concept")
        name = (concepts.get(concept_id) or {}).get("name") or concept_id or "the detour concept"
        return (
            f"Reteach {name} now on the same board with a different example. "
            "Do not advance the lesson, never reveal a check answer, and end with one brief question."
        )
    raise ValueError(f"no server instruction for action {action!r}")


@router.get("/api/projects/{project_id}/lessons/{topic_id}/live")
async def get_live(
    project_id: int, topic_id: str, response: Response, user_id: str = Depends(_user_id)
) -> dict:
    main = _main()
    stored, _ = await main.read_episode(user_id, project_id, topic_id)
    rev = main.lesson_rev(stored)
    row = await db.read_live_lesson(user_id, project_id, topic_id, rev)
    response.headers["Cache-Control"] = "no-store"
    if row is None:
        return {"lesson_rev": rev, "messages": [], "board": None, "version": 0}
    return {
        "lesson_rev": rev,
        "messages": row.get("messages") or [],
        "board": row.get("board"),
        "version": int(row.get("version") or 0),
    }


@router.put("/api/projects/{project_id}/lessons/{topic_id}/live/board")
async def put_live_board(
    project_id: int, topic_id: str, req: LiveBoardRequest, user_id: str = Depends(_user_id)
) -> dict:
    main = _main()
    stored, _ = await main.read_episode(user_id, project_id, topic_id)
    rev = main.fresh_rev(stored, req.lesson_rev)
    size = len(json.dumps(req.board, ensure_ascii=False, separators=(",", ":")).encode())
    if size > MAX_BOARD_BYTES:
        raise HTTPException(status_code=413, detail="Board is too large")
    version = await db.save_live_board(
        user_id, project_id, topic_id, rev, req.board, req.summary, req.version
    )
    if version is None:
        raise HTTPException(status_code=409, detail={"message": "Board changed"})
    return {"version": version}


@router.post("/api/projects/{project_id}/lessons/{topic_id}/live/turn", dependencies=[Depends(throttle("live", 40))])
async def post_live_turn(
    project_id: int, topic_id: str, req: LiveTurnRequest, user_id: str = Depends(_user_id)
) -> StreamingResponse:
    main = _main()
    message = req.message.strip()
    if req.action == "ask" and not message:
        raise HTTPException(status_code=422, detail="message is required for ask")
    (stored, lesson), project_row, course, style_text = await asyncio.gather(
        main.read_episode(user_id, project_id, topic_id),
        db.project(user_id, project_id),
        db.course(user_id, project_id),
        main.style_block(user_id, topic_id),
    )
    rev = main.fresh_rev(stored, req.lesson_rev)
    project, topic = main._tutor_topic(project_row, topic_id)
    if project is None or course is None:
        raise HTTPException(status_code=404, detail="No such project")
    if topic is None:
        raise HTTPException(status_code=404, detail="No such topic")
    lesson_input = main.lesson_topic(topic)
    events, row, found = await asyncio.gather(
        db.read_lesson_events(user_id, project_id, topic_id, rev),
        db.read_live_lesson(user_id, project_id, topic_id, rev),
        main.load_knowledge(user_id, f"{lesson_input['title']} {lesson_input['objective']}"),
    )
    session = episode.fold(stored, events)
    if req.action == "reteach" and session.get("detour") is None:
        raise HTTPException(status_code=400, detail="No open detour to reteach")
    goal = project.get("goal") or project.get("title", "")
    prior = main.prior_knowledge(course, topic_id)
    knowledge = main.knowledge_block(found)
    public = lesson.public()
    context = build_context(
        goal=goal,
        topic=lesson_input,
        lesson=public,
        session=session,
        action=req.action,
        prior=prior,
        knowledge=knowledge,
        style=style_text,
    )
    row = await db.read_live_lesson(user_id, project_id, topic_id, rev)
    history = history_window((row or {}).get("messages") or [])
    turn_message = message if req.action == "ask" else turn_instruction(req.action, public, session)
    messages = [*history, {"role": "user", "content": turn_message}]

    async def save_done(event: dict) -> None:
        saved = ([{"role": "user", "content": message}] if req.action == "ask" else []) + list(
            event.get("messages") or []
        )
        if not saved:
            return
        try:
            await db.append_live_messages(user_id, project_id, topic_id, rev, saved)
        except Exception as exc:
            logger.warning("Live lesson save failed: %s", type(exc).__name__)

    return live.stream_response(live.turn_stream(messages, req.board, context, save_done, [live.NOTE_TOOL]))
