"""Follow-up suggestions for the live whiteboard: short next steps after each tutor turn."""

import json
import logging
import os

import httpx
from fastapi import APIRouter, Depends

from app.auth import throttle
from app.live import URL, LiveRequest

logger = logging.getLogger(__name__)

router = APIRouter()

MAX_SUGGESTIONS = 4
MAX_WORDS = 6

PROMPT = """You suggest what a learner could say next to a whiteboard tutor that just answered them.
Reply with JSON only: {"suggestions": ["...", "..."]} holding 3 or 4 short imperative follow-ups, at most 6 words each.
Make them specific to this lesson and what is on the board, e.g. "Change the tilt to 0°", "Show the math", "Quiz me", "Zoom in on the orbit".
Mix one deeper question, one change to the drawing or simulation, and one check of understanding. No numbering, no trailing punctuation."""


def transcript(messages: list[dict], board: str) -> str:
    lines = [
        f"{m['role']}: {m['content']}"
        for m in messages[-8:]
        if m["role"] in ("user", "assistant") and m.get("content")
    ]
    return "Conversation:\n" + "\n".join(lines) + f"\n\nBoard:\n{board or '(empty)'}"


def parse(content: str) -> list[str]:
    """Keeps the model's suggestions that are short non-empty strings, at most MAX_SUGGESTIONS of them."""
    try:
        raw = json.loads(content).get("suggestions")
    except (json.JSONDecodeError, AttributeError):
        return []
    if not isinstance(raw, list):
        return []
    clean = [s.strip().rstrip(".") for s in raw if isinstance(s, str)]
    return [s for s in clean if s and len(s.split()) <= MAX_WORDS][:MAX_SUGGESTIONS]


async def complete(payload: dict, key: str) -> str:
    async with httpx.AsyncClient(timeout=httpx.Timeout(15, connect=5)) as client:
        res = await client.post(URL, json=payload, headers={"Authorization": f"Bearer {key}"})
        res.raise_for_status()
        return res.json()["choices"][0]["message"]["content"]


@router.post("/api/live/followups", dependencies=[Depends(throttle("live", 40))])
async def live_followups(req: LiveRequest) -> dict:
    key = os.getenv("FIREWORKS_API_KEY")
    if not key:
        return {"suggestions": []}
    messages = [m.model_dump(exclude_none=True) for m in req.messages]
    payload = {
        "model": os.getenv("LIVE_FOLLOWUP_MODEL") or "accounts/fireworks/routers/deepseek-v4p1-flash-1214-ultrafast",
        "messages": [{"role": "system", "content": PROMPT}, {"role": "user", "content": transcript(messages, req.board)}],
        "max_tokens": 200,
        "reasoning_effort": "none",
        "response_format": {"type": "json_object"},
    }
    try:
        return {"suggestions": parse(await complete(payload, key))}
    except (httpx.HTTPError, KeyError, IndexError, TypeError, ValueError) as error:
        # Suggestions are optional: the learner just sees no chips.
        logger.warning("live followups failed: %s", error)
        return {"suggestions": []}
