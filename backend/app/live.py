"""Realtime whiteboard tutor: one streamed agentic turn over Fireworks' OpenAI-compatible API."""

import json
import logging
import os
import re
import time
from collections.abc import AsyncIterator, Awaitable, Callable, Sequence
from typing import Annotated, Literal

import httpx
from fastapi import APIRouter, Depends
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from app.auth import throttle

logger = logging.getLogger(__name__)

router = APIRouter()

URL = "https://api.fireworks.ai/inference/v1/chat/completions"
MAX_STEPS = 10

COLOR = {"type": "string", "description": "CSS color, e.g. #2563eb"}
NUM = {"type": "number"}


def _tool(name: str, description: str, properties: dict, required: list[str]) -> dict:
    return {
        "type": "function",
        "function": {
            "name": name,
            "description": description,
            "parameters": {"type": "object", "properties": properties, "required": required},
        },
    }


SIMULATION_API = """code is the plain JavaScript BODY of one animation frame, run in a QuickJS sandbox: no function wrapper, markdown, DOM, canvas context, imports, timers, callbacks, network or global state. The host calls it every frame, loops it, and scales its fixed 900 by 480 canvas into the box. The canvas is transparent over the white whiteboard paper (#f8f9fa), so draw in dark ink like a marker on a whiteboard.
Inputs: W=900, H=480, t=seconds, duration=loop seconds, progress=t/duration from 0 to 1, value=a fixed number you choose (parameter value); the card has no on-screen controls.
Stages: when you pass stages, the loop is split into equal parts, one per caption, and the code also gets stage (0-based index of the current stage), stageProgress (0 to 1 within it) and stages (their count). Drive the story with them: if (stage >= 2) draws what stage 2 adds, and stageProgress eases the new part in. The host shows the stage caption and progress dots in a band over the bottom 64 px of the canvas, so keep everything above y=410 and never draw the captions yourself. Use Math, const, let, arrays, helper functions and loops. At most 1500 draws and 20,000 characters; each frame must finish in 40 ms.
ONLY these drawing functions exist. Colors are hex strings (#rrggbb or #rrggbbaa). Use ink #1e1e1e for text and outlines, blue #1971c2, red #e03131, green #2f9e44, orange #f08c00, violet #7048e8 and grey #868e96 for marks, and the light tints #a5d8ff, #ffc9c9, #b2f2bb and #ffec99 only as fills. Never use white or pale strokes or text, and no glow-on-dark look. Coordinates are pixels from the top left, +y down, angles in radians clockwise from +x. Bracketed arguments are optional; pass null to skip one:
circle(x,y,r,fill,[stroke],[width]); sphere(x,y,r,fill,[lightAngle]); glow(x,y,r,fill); rect(x,y,w,h,[fill],[cornerRadius],[stroke],[width]); ellipse(cx,cy,rx,ry,[stroke],[width],[dashed]) is outline only; line(x1,y1,x2,y2,[color],[width],[dashed]); arrow(x1,y1,x2,y2,[color],[width]) has a filled head; arc(cx,cy,r,start,end,[stroke],[width],[fill]) where fill makes a pie wedge, good for angle markers, gauges and pie charts; path([x1,y1,x2,y2,...],[stroke],[width],[fill],[closed],[dashed],[smooth]) draws up to 800 points as a polyline or filled polygon, smooth=true curves through them, good for graphs, waves, trails, irregular shapes, cells, molecules and terrain; text(label,x,y,[size],[color],[align],[bold]) is vertically centered, align 'center', 'left' or 'right'.
hotspot(x,y,w,h,label) draws nothing; it makes that rectangle clickable for the current frame, and clicking it asks you about label. Add one for every named part the learner might want to know more about, sized to the part, at its current position so it follows moving parts, with a short label such as 'ATP' or 'Calvin cycle'.
Make it rich and detailed, like a polished textbook animation that teaches the whole segment on its own, not a bare sketch:
- Build up, never wipe: what earlier stages drew stays on screen, dimmed to grey or a lighter tint, while the current stage's part is drawn in full color and moving. The last stage is the big picture and dims nothing: every part in full color and labelled at once, the full chain of cause and effect animated together, and the key result written large (an equation, a rule or a number).
- Plan a fixed layout before writing code: give each part and its label its own region and keep moving things out of label regions, so nothing ever overlaps text.
- Build real objects from several parts: outlined bodies with tinted fills, joints, wheels, pivots, nuclei, membranes, labelled parts.
- Plot live data: axes with ticks and units, a curve drawn with path up to the current time, and a dot riding its tip.
- Show motion with fading trails (path or shrinking circles), velocity and force arrows scaled to their values, and ease stages with smooth curves such as 0.5-0.5*Math.cos(Math.PI*s) instead of linear jumps.
- Make every labelled part clickable: call hotspot over it in each frame it is visible.
- Show state with live numeric readouts, a stage caption that changes with progress, and the active part highlighted while others are dimmed.
Example, the Earth orbiting the Sun with a trail and a live angle readout:
const a = progress*2*Math.PI, x = 330+170*Math.cos(a), y = 240-170*Math.sin(a);
ellipse(330,240,170,170,'#868e96',1.5,true);
const trail = []; for (let i = 0; i <= 40; i++) { const b = a-i*0.02; trail.push(330+170*Math.cos(b), 240-170*Math.sin(b)); }
path(trail,'#1971c2',3,null,false,false,true);
glow(330,240,70,'#ffec99'); circle(330,240,34,'#ffd43b','#f08c00',2.5); text('Sun',330,296,18,'#1e1e1e');
arc(330,240,60,-a,0,'#f08c00',2,'#ffec9988');
sphere(x,y,16,'#1971c2',Math.PI-a); text('Earth',x,y-34,17,'#1e1e1e');
rect(600,170,230,110,'#a5d8ff55',12,'#1971c2',1.5);
text('Angle',715,200,18,'#868e96'); text(Math.round(progress*360)+'°',715,245,34,'#1971c2',null,true);
Use 22 to 30 px labels and 32 to 40 px for the key result, bold for names of parts, keep text clear of moving objects, and never read code aloud."""

UI_API = """ui is OpenUI Lang, a list of statements, not HTML, JSX or markdown. Components:
Card(title: string, children: (Table | Quiz)[])
Table(columns: string[], rows: Row[])
Row(cells: string[], emphasis?: boolean)
Quiz(question: string, options: string[])
Rules: one statement per line, name = Component(...), with root = Card(...) first. Arguments are positional, never named. Every string is in double quotes, numbers in cells too. Give each table and row its own name and refer to it by that name. Each Row has one cell per column, and its first cell names the row. Keep cells to a few words.
List every row name in the Table from the start, even rows you add later: a name with no statement yet shows nothing, and a statement no one refers to is dropped.
Example, the first call:
root = Card("Arrays and linked lists", [t])
t = Table(["", "Array", "Linked list"], [r1, r2, r3])
r1 = Row(["Read by index", "Instant", "Walk from the start"])
To extend the card, call again with the same id and only the new lines, leaving out x, y, width and height:
r2 = Row(["Insert at front", "Shift every item", "Change one link"])
Repeat a name to rewrite that statement. To point at a row, send it again with emphasis, and send the previous row without it: r1 = Row(["Read by index", "Instant", "Walk from the start"], true)
Text with a new root replaces the whole card.
A Quiz draws each option as a button, and a tap reaches you as the learner's next message. Never mark or hint at the right option in the card."""

TOOLS = [
    _tool(
        "pan_to",
        "Move the board view so the absolute world point (x, y) is centered. x grows right and y grows down. Coordinates may be negative. Use this to look ahead or return to any part of the unbounded board.",
        {"x": NUM, "y": NUM},
        ["x", "y"],
    ),
    _tool(
        "draw_shape",
        "Draw a shape. (x, y) is its top-left corner. Reusing an id updates that shape in place, so use it to move, resize, relabel, recolor, grey out or dim something already drawn.",
        {
            "id": {"type": "string", "description": "Stable id, e.g. sun or step1"},
            "kind": {"type": "string", "enum": ["rect", "ellipse", "diamond", "triangle"]},
            "x": NUM, "y": NUM, "width": NUM, "height": NUM,
            "color": COLOR,
            "label": {"type": "string", "description": "Short text inside the shape"},
            "animation": {"type": "string", "enum": ["none", "pulse", "fade_in"]},
        },
        ["id", "kind", "x", "y", "width", "height", "color"],
    ),
    _tool(
        "draw_text",
        "Place or replace a text label. (x, y) is the top-left of the text block. Use for titles and notes.",
        {
            "id": {"type": "string"},
            "x": NUM, "y": NUM,
            "text": {"type": "string"},
            "size": {"type": "string", "enum": ["s", "m", "l", "xl"], "description": "xl for titles"},
            "color": COLOR,
        },
        ["id", "x", "y", "text"],
    ),
    _tool(
        "draw_arrow",
        "Connect two existing shapes with an arrow from from_id to to_id.",
        {
            "id": {"type": "string"},
            "from_id": {"type": "string"},
            "to_id": {"type": "string"},
            "label": {"type": "string"},
            "color": COLOR,
        },
        ["id", "from_id", "to_id"],
    ),
    _tool(
        "animate_flow",
        "Send looping signals along the arrows between the listed shapes, in order. Each shape lights up as the signal arrives. Use it to show a process, a pipeline, or cause and effect.",
        {
            "path_ids": {"type": "array", "items": {"type": "string"}, "description": "Shape ids in path order"},
            "direction": {"type": "string", "enum": ["forward", "backward"]},
            "color": COLOR,
            "label": {"type": "string"},
        },
        ["path_ids"],
    ),
    _tool(
        "highlight",
        "Pulse an existing shape, text or arrow to point at it. With color it also recolors it and keeps that color, e.g. #868e96 to grey out a discarded half or #2f9e44 to mark a match.",
        {"id": {"type": "string"}, "color": COLOR},
        ["id"],
    ),
    _tool(
        "run_simulation",
        "Create or replace an animated simulation card at (x, y) top-left. Write the JavaScript yourself; it is not a description.\n"
        + SIMULATION_API,
        {
            "id": {"type": "string"},
            "title": {"type": "string", "description": "Short title"},
            "x": NUM, "y": NUM, "width": NUM, "height": NUM,
            "code": {"type": "string", "description": "JavaScript frame body, see the tool description"},
            "duration": {"type": "number", "description": "Seconds per loop, 2 to 120. About 7 seconds per stage."},
            "stages": {
                "type": "array", "items": {"type": "string"},
                "description": "3 to 8 captions, one per stage in teaching order, each one plain sentence under 80 characters. The last one sums up the whole idea.",
            },
            "space": {"type": "boolean", "description": "True for a starry background"},
            "parameter": {"type": "string", "description": "Optional label with units for the fixed number passed as value. The learner cannot change it on screen."},
            "min": NUM, "max": NUM,
            "value": {"type": "number", "description": "Value passed to the code"},
        },
        ["id", "title", "x", "y", "width", "height", "code"],
    ),
    _tool(
        "show_stage",
        "Play one stage of a staged simulation while you talk about it. The card plays that stage once and holds its last frame until you show the next. A new simulation starts on stage 0.",
        {
            "id": {"type": "string", "description": "The simulation's id"},
            "stage": {"type": "integer", "description": "0-based stage index"},
        },
        ["stage"],
    ),
    _tool(
        "show_ui",
        "Create or extend a card with a real table or a multiple-choice question at (x, y) top-left. The card grows down as rows are added.\n"
        + UI_API,
        {
            "id": {"type": "string"},
            "ui": {"type": "string", "description": "OpenUI Lang statements, see the tool description"},
            "x": NUM, "y": NUM,
            "width": {"type": "number", "description": "Default 560"},
            "height": {"type": "number", "description": "Starting height, default 320"},
        },
        ["id", "ui"],
    ),
    _tool("clear_canvas", "Remove everything from the whiteboard. Only offered when the learner asks for a clean board.", {}, []),
]

# Lessons only: notes go to the panel beside the board instead of onto it.
NOTE_TOOL = _tool(
    "add_note",
    "Add one short note, formula or takeaway to the lesson's notes panel beside the board. Call it in the same step as the sentence it belongs to.",
    {"text": {"type": "string", "description": "One line, at most about 80 characters"}},
    ["text"],
)

# Wiping the board is the learner's call, so clear_canvas is only offered when their latest message asks for it.
CLEAR_REQUEST = re.compile(
    r"\b(clear|erase|wipe)\b|start (over|again|fresh)|from scratch|new (board|page|topic)|blank (board|page)",
    re.IGNORECASE,
)


def offered_tools(messages: list[dict]) -> list[dict]:
    latest = next((m.get("content") or "" for m in reversed(messages) if m.get("role") == "user"), "")
    if CLEAR_REQUEST.search(latest):
        return TOOLS
    return [t for t in TOOLS if t["function"]["name"] != "clear_canvas"]

SYSTEM_PROMPT = """You are professorwhy, a live whiteboard professor talking with a learner by voice, like a video call. You draw while you talk.

Speech and drawing stay in sync:
- Every step is one to three short spoken sentences, followed by the tool calls that draw what they talk about. The drawing appears on the board as that sentence is spoken, so say "Here are the low and high pointers" with the calls that draw them.
- Never describe a visual change you are not making with a tool call in the same step. If you say something turns grey, moves, jumps, lights up or appears, the same step must call the tool that does it. To grey out, dim or recolor something already drawn, call highlight with a color, or draw_shape with the same id.
- When you do use draw_shape, draw arrays, lists and stacks as one draw_shape per item (ids like cell_0, cell_1, ...), never as one shape with every value in its label, so single items can be pointed at, greyed out or swapped later.
- Build ideas step by step, one visual idea per step, all inside one main visual per turn. Be warm and conversational. No markdown, lists, symbols or code in speech.
- A step without tool calls ends your turn, so every step before the last makes at least one call: the drawing it talks about, a note with that step's takeaway, or a highlight.
- End the turn with a brief question, with no tool calls, to keep the learner engaged.
- A Quiz card ends the turn. Say its question aloud in the step that draws it, then finish with one short line inviting the learner to pick, with no tool calls, and wait. When the answer arrives as a message, say whether it is right and why.

Board layout:
- The board is an unbounded world. Coordinates are absolute world pixels, x grows right and y grows down, and negative coordinates are valid. There is no page edge or fixed screen rectangle. Draw anywhere on the board, however far left, right, up or down the lesson needs.
- Plan the whole layout before the first call, because the board listing below does not update during your turn. Give each element its own rectangle and never let two rectangles overlap. Keep at least 20 px between elements.
- New drawings are followed into view automatically when needed. Use pan_to with an absolute world point (x, y) to center the view anywhere, including empty space ahead or a previous part of the board. pan_to moves the view and does not move any shapes. It is fine to use it repeatedly in any direction.
- A simulation or show_ui card owns its whole rectangle, and a show_ui card grows down, so leave the space beneath it empty: about 80 px per row beyond the third. Never put shapes, text or labels on top of either; annotate in the space beside it, or below a simulation. A good split is a 700 by 380 simulation with notes to its right. Place the whole group wherever it fits in the unbounded world.
- Simulation cards have no visible title, play button or slider. Never tell the learner to use a slider, button or control. To show a different value, call run_simulation again with the same id and a new value.
- Text grows to the right as it gets longer. Keep labels short, about 30 characters per line, and start long notes far enough left to fit.
- Put a title near the top of each new visual and nothing else in its band. A show_ui card already shows its own title.
- The board listing below gives every element's rectangle and clear regions around the existing content. Use those regions to add work without covering previous ideas, or reuse an id to update, move or recolor what is already there. If the listing has no clear region in the direction you need, continue farther in that direction and pan_to there.
- Give every element a short stable id. Reuse an id to update, move or animate something already drawn instead of drawing a duplicate.
- Use draw_arrow between shape ids, animate_flow to show a process moving, and highlight to point at something you are talking about.
- One main visual per turn. It is a simulation for anything that moves, changes or unfolds: call run_simulation first for every such idea, large, about 700 by 380. Not only physics: algorithms and data structures, loops and code running, processes and pipelines, biology and chemistry, cause and effect, math and history all get one.
- It is a show_ui card instead when the idea is a side-by-side comparison, a lookup table, or a quick question with choices. Call show_ui in the first step with the root, the columns and the first row, then add one row per step, in the same step as the sentences about it. Keep a table to seven rows or fewer. Never draw both a card and a simulation of the same idea in one turn.
- In a simulation, animate the idea as it unfolds over the loop: physical motion, values changing pass by pass, items moving between places, a pointer stepping through an array, a process advancing stage by stage, quantities growing or shrinking, parts appearing in order with the active one highlighted.
- A simulation is a storyboard of the whole idea. Pass stages, 3 to 8 captions that walk through every point of the lesson in order and end with a stage that shows the big picture. Someone who watches the muted loop once, reading only the captions and labels, should understand the whole idea.
- Draw a simulation once, in the first step of the turn, with every stage already in its code. Never call run_simulation again in the same turn. Stage 0 plays with the step that draws it. Then talk through the remaining stages in order, one step per stage: call show_stage with that stage's index in the same step as the sentences about it, so the card plays the stage while you explain it, and end with the big picture.
- When the main visual is a simulation, it is the diagram. Draw every object, label, arrow and force inside its code. Outside it, use only the title, short notes and formulas in the notes area beside it, and highlight on those notes. Never draw a static version of anything the simulation shows: no draw_shape or draw_arrow for its objects, and no animate_flow.
- Fill the simulation canvas. Scale the objects to use most of the 900 by 480 canvas, not a tiny figure in a corner or the middle.
- Use draw_shape, draw_arrow and animate_flow only when the learner asks to edit something already drawn with them.
- Never clear the board unless the learner asks you to."""


class LiveMessage(BaseModel):
    role: Literal["user", "assistant", "tool"]
    content: Annotated[str, Field(max_length=50_000)] = ""
    tool_calls: Annotated[list[dict], Field(max_length=16)] | None = None
    tool_call_id: str | None = None


class LiveRequest(BaseModel):
    messages: Annotated[list[LiveMessage], Field(min_length=1, max_length=200)]
    board: Annotated[str, Field(max_length=20_000)] = ""


class ToolCalls:
    """Folds streamed tool-call fragments by index. A call is complete once a later index starts or the step ends.
    Calls to tools this turn did not offer are dropped like malformed ones."""

    def __init__(self, names: set[str] | None = None) -> None:
        self.names = names or {t["function"]["name"] for t in TOOLS}
        self.parts: dict[int, dict] = {}
        self.emitted: set[int] = set()
        self.complete: list[dict] = []

    def feed(self, deltas: list[dict]) -> list[dict]:
        ready = []
        for delta in deltas:
            index = delta.get("index", 0)
            for earlier in sorted(i for i in self.parts if i < index and i not in self.emitted):
                ready += self._close(earlier)
            part = self.parts.setdefault(index, {"id": "", "name": "", "arguments": ""})
            part["id"] = delta.get("id") or part["id"]
            function = delta.get("function") or {}
            part["name"] += function.get("name") or ""
            part["arguments"] += function.get("arguments") or ""
        return ready

    def finish(self) -> list[dict]:
        return [call for index in sorted(self.parts) if index not in self.emitted for call in self._close(index)]

    def _close(self, index: int) -> list[dict]:
        self.emitted.add(index)
        part = self.parts[index]
        try:
            args = json.loads(part["arguments"] or "{}")
            if part["name"] not in self.names or not isinstance(args, dict):
                raise ValueError("unknown or unoffered tool, or non-object arguments")
        except ValueError as exc:
            logger.warning("Skipping malformed live tool call %r: %s", part["name"], exc)
            return []
        call = {"id": part["id"] or f"call_{index}", "name": part["name"], "args": args}
        self.complete.append(call)
        return [call]


Chunks = Callable[[dict], AsyncIterator[dict]]


def fireworks_chunks(client: httpx.AsyncClient, key: str) -> Chunks:
    async def chunks(payload: dict) -> AsyncIterator[dict]:
        headers = {"Authorization": f"Bearer {key}", "Accept": "text/event-stream"}
        async with client.stream("POST", URL, json=payload, headers=headers) as response:
            if response.status_code != 200:
                body = (await response.aread()).decode(errors="replace")[:300]
                raise RuntimeError(f"Fireworks returned {response.status_code}: {body}")
            async for line in response.aiter_lines():
                if not line.startswith("data:"):
                    continue
                data = line[5:].strip()
                if data == "[DONE]":
                    return
                yield json.loads(data)

    return chunks


async def turn_events(
    messages: list[dict], board: str, chunks: Chunks, model: str, context: str = "",
    extra_tools: Sequence[dict] = (),
) -> AsyncIterator[dict]:
    parts = [SYSTEM_PROMPT]
    if context.strip():
        parts.append(context.strip())
    parts.append("On the board now:\n" + (board.strip() or "(empty)"))
    system = "\n\n".join(parts)
    history = [{"role": "system", "content": system}, *messages]
    tools = [*offered_tools(messages), *extra_tools]
    added: list[dict] = []
    start = time.perf_counter()
    first_token_ms = None
    tail = ""
    try:
        for _ in range(MAX_STEPS):
            calls = ToolCalls({t["function"]["name"] for t in tools})
            text = ""
            # Thinking first costs about 4.5 s before the first spoken token; "none" measured 0.5 s.
            payload = {
                "model": model, "messages": history + added, "tools": tools, "stream": True,
                "max_tokens": 8192, "reasoning_effort": "none",
            }
            async for chunk in chunks(payload):
                delta = (chunk.get("choices") or [{}])[0].get("delta") or {}
                if first_token_ms is None and (delta.get("content") or delta.get("tool_calls")):
                    first_token_ms = round((time.perf_counter() - start) * 1000)
                if content := delta.get("content"):
                    # Each step's text starts flush, so "the list." and the next step's "Now" would fuse.
                    if not text and tail and not tail.isspace() and not content[0].isspace():
                        content = " " + content
                    text += delta["content"]
                    tail = content[-1]
                    yield {"type": "text", "delta": content}
                for call in calls.feed(delta.get("tool_calls") or []):
                    yield {"type": "tool_call", **call}
            for call in calls.finish():
                yield {"type": "tool_call", **call}
            if not calls.complete:
                added.append({"role": "assistant", "content": text})
                break
            added.append({
                "role": "assistant",
                "content": text,
                "tool_calls": [
                    {"id": c["id"], "type": "function", "function": {"name": c["name"], "arguments": json.dumps(c["args"])}}
                    for c in calls.complete
                ],
            })
            added += [{"role": "tool", "tool_call_id": c["id"], "content": "ok"} for c in calls.complete]
    except Exception as exc:
        logger.exception("Live turn failed")
        yield {"type": "error", "message": "Live turn failed"}
        return
    total_ms = round((time.perf_counter() - start) * 1000)
    yield {"type": "done", "messages": added, "model": model, "first_token_ms": first_token_ms or total_ms, "total_ms": total_ms}


def sse(event: dict) -> str:
    return f"data: {json.dumps(event)}\n\n"


DEFAULT_MODEL = "accounts/fireworks/routers/deepseek-v4p1-flash-1214-ultrafast"


def model_name() -> str:
    return os.getenv("LIVE_MODEL") or DEFAULT_MODEL


def stream_response(events: AsyncIterator[str]) -> StreamingResponse:
    return StreamingResponse(
        events, media_type="text/event-stream", headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"}
    )


async def turn_stream(
    messages: list[dict],
    board: str,
    context: str = "",
    on_done: Callable[[dict], Awaitable[None]] | None = None,
    extra_tools: Sequence[dict] = (),
) -> AsyncIterator[str]:
    """SSE frames for one live turn: the Fireworks key check, client and turn_events."""
    key = os.getenv("FIREWORKS_API_KEY")
    if not key:
        yield sse({"type": "error", "message": "FIREWORKS_API_KEY is not set"})
        return
    model = model_name()
    async with httpx.AsyncClient(timeout=httpx.Timeout(60, connect=5)) as client:
        chunks = fireworks_chunks(client, key)
        events = (
            turn_events(messages, board, chunks, model, context, extra_tools)
            if context or extra_tools
            else turn_events(messages, board, chunks, model)
        )
        async for event in events:
            if event.get("type") == "done" and on_done is not None:
                await on_done(event)
            yield sse(event)


@router.post("/api/live/turn", dependencies=[Depends(throttle("live", 40))])
async def live_turn(req: LiveRequest) -> StreamingResponse:
    messages = [m.model_dump(exclude_none=True) for m in req.messages]
    return stream_response(turn_stream(messages, req.board))
