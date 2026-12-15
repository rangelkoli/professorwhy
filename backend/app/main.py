import logging
import os
from typing import Annotated, Literal

from agent import run_agent
from fastapi import Depends, FastAPI, HTTPException, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from psycopg import Error as PostgresError
from pydantic import BaseModel, StringConstraints

from app import db
from app.auth import require_auth

logger = logging.getLogger(__name__)
app = FastAPI(title="professorwhy API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=[os.getenv("FRONTEND_ORIGIN", "http://localhost:3000")],
    allow_methods=["*"],
    allow_headers=["*"],
)


class Message(BaseModel):
    role: Literal["user", "assistant"]
    content: str


class ChatRequest(BaseModel):
    content: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1)]


class ChatHistory(BaseModel):
    messages: list[Message]


async def chat_owner(user: dict = Depends(require_auth)) -> str:
    user_id = user.get("sub")
    if not isinstance(user_id, str) or not user_id:
        raise HTTPException(status_code=401, detail="Not authenticated")
    return user_id


@app.exception_handler(PostgresError)
@app.exception_handler(db.DatabaseNotConfigured)
async def database_unavailable(request: Request, exc: Exception):
    logger.error("Chat database unavailable: %s", type(exc).__name__)
    return JSONResponse(status_code=503, content={"detail": "Chat storage is unavailable"})


@app.get("/health")
def health() -> dict:
    return {"ok": True}


@app.get("/api/chat")
async def get_chat(response: Response, user_id: str = Depends(chat_owner)) -> ChatHistory:
    response.headers["Cache-Control"] = "no-store"
    return ChatHistory(messages=await db.history(user_id))


@app.post("/api/chat")
async def chat(req: ChatRequest, response: Response, user_id: str = Depends(chat_owner)) -> ChatHistory:
    turn_id, messages = await db.start_turn(user_id, req.content)
    try:
        reply = await run_agent(messages)
    except Exception:
        logger.exception("Agent failed to generate a reply")
        raise HTTPException(status_code=502, detail="Your message was saved, but no reply was generated")
    response.headers["Cache-Control"] = "no-store"
    return ChatHistory(messages=await db.finish_turn(user_id, turn_id, reply))
