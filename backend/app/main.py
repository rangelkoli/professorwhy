import logging
import os
from typing import Annotated, Literal

from agent import run_agent
from fastapi import Depends, FastAPI, HTTPException, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from psycopg import Error as PostgresError
from pydantic import BaseModel, Field, StringConstraints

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


class Attachment(BaseModel):
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
    content: Annotated[str, StringConstraints(max_length=100_000)]


class Message(BaseModel):
    role: Literal["user", "assistant"]
    content: str
    attachments: list[Attachment] = []


class ChatRequest(BaseModel):
    content: str = ""
    attachments: Annotated[list[Attachment], Field(max_length=5)] = []


class ChatHistory(BaseModel):
    messages: list[Message]


class Topic(BaseModel):
    id: str
    title: str
    body: str = ""
    status: Literal["done", "current", "todo"] = "todo"


class Project(BaseModel):
    id: str
    title: str
    topics: list[Topic]


class ProjectList(BaseModel):
    projects: list[Project]


class ProjectCreate(BaseModel):
    title: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
    goal: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)] = ""
    roadmap: Annotated[list[Topic], Field(min_length=1, max_length=50)]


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
    return ChatHistory.model_validate({"messages": await db.history(user_id)})


def with_attachments(messages: list[dict], prompt: str, attachments: list[Attachment]) -> list[dict]:
    """Agent input: plain role/content turns, with file text folded into the last one."""
    files = "\n\n".join(
        f'<file name="{a.name}">\n{a.content}\n</file>' for a in attachments
    )
    content = f"{prompt}\n\n{files}".strip()
    return [
        *[{"role": m["role"], "content": m["content"]} for m in messages[:-1]],
        {"role": "user", "content": content},
    ]


@app.get("/api/projects")
async def get_projects(response: Response, user_id: str = Depends(chat_owner)) -> ProjectList:
    response.headers["Cache-Control"] = "no-store"
    return ProjectList.model_validate({"projects": await db.projects(user_id)})


@app.post("/api/projects")
async def create_project(req: ProjectCreate, user_id: str = Depends(chat_owner)) -> Project:
    project_id = await db.add_project(
        user_id, req.title, req.goal, [t.model_dump() for t in req.roadmap]
    )
    return Project.model_validate(await db.project(user_id, project_id))


@app.post("/api/chat")
async def chat(req: ChatRequest, response: Response, user_id: str = Depends(chat_owner)) -> ChatHistory:
    prompt = req.content.strip()
    if not prompt and not req.attachments:
        raise HTTPException(status_code=422, detail="Add a message or a file")
    turn_id, messages = await db.start_turn(
        user_id, prompt, [a.model_dump() for a in req.attachments]
    )
    try:
        reply = await run_agent(with_attachments(messages, prompt, req.attachments))
    except Exception:
        logger.exception("Agent failed to generate a reply")
        raise HTTPException(status_code=502, detail="Your message was saved, but no reply was generated")
    response.headers["Cache-Control"] = "no-store"
    return ChatHistory.model_validate(
        {"messages": await db.finish_turn(user_id, turn_id, reply)}
    )
