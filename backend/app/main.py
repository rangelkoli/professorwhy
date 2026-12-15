import logging
import os
import random
from typing import Annotated, Literal

from agent import probe_turn, run_agent
from fastapi import Depends, FastAPI, HTTPException, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from psycopg import Error as PostgresError
from pydantic import (
    AfterValidator,
    BaseModel,
    Field,
    StringConstraints,
    TypeAdapter,
    ValidationError,
    field_validator,
    model_validator,
)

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


QUIZ_CAP, QUIZ_FLOOR = 8, 3


Title = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
Option = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=300)]
Sentence = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)]
Question = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=1000)]
Passage = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=2000)]


class Clarify(BaseModel):
    kind: Literal["clarify"]
    question: Question
    options: Annotated[list[Option], Field(min_length=2, max_length=4)]


class Quiz(BaseModel):
    kind: Literal["quiz"]
    strand: Title
    question: Question
    options: Annotated[list[Option], Field(min_length=4, max_length=4)]
    explanation: Passage
    answer: Annotated[int, Field(ge=0, le=3)]

    @field_validator("options")
    @classmethod
    def distinct(cls, options: list[str]) -> list[str]:
        if len(set(options)) != len(options):
            raise ValueError("options must be distinct")
        return options

    def shuffled(self) -> "Quiz":
        correct = self.options[self.answer]
        options = random.sample(self.options, k=len(self.options))
        return self.model_copy(update={"options": options, "answer": options.index(correct)})


class Strand(BaseModel):
    strand: Title
    assessment: Passage


Strands = Annotated[list[Strand], Field(min_length=1, max_length=10)]


class DraftTopic(BaseModel):
    title: Title
    objective: Sentence
    known: bool


class Conclusion(BaseModel):
    kind: Literal["conclusion"]
    title: Title
    summary: Passage
    strands: Strands
    roadmap: Annotated[list[DraftTopic], Field(min_length=4, max_length=7)]

    @field_validator("roadmap")
    @classmethod
    def leaves_something_to_learn(cls, roadmap: list[DraftTopic]) -> list[DraftTopic]:
        if all(topic.known for topic in roadmap):
            raise ValueError("at least one topic must not be known")
        return roadmap

    def untested(self) -> "Conclusion":
        roadmap = [topic.model_copy(update={"known": False}) for topic in self.roadmap]
        return self.model_copy(update={"roadmap": roadmap})


Reply = Annotated[Clarify | Quiz | Conclusion, Field(discriminator="kind")]
REPLY = TypeAdapter(Reply)


class ClarifyTurn(Clarify):
    reply: Sentence


class QuizTurn(Quiz):
    chosen: Annotated[int, Field(ge=0, le=3)] | None
    confidence: Literal[25, 50, 75, 95] | None
    reasoning: Annotated[str, StringConstraints(max_length=1000)] = ""

    @model_validator(mode="after")
    def confident_only_in_a_pick(self) -> "QuizTurn":
        if (self.chosen is None) != (self.confidence is None):
            raise ValueError("chosen and confidence must both be set or both be null")
        return self


Turn = Annotated[ClarifyTurn | QuizTurn, Field(discriminator="kind")]


def graded(turns: list[Turn]) -> int:
    return sum(turn.kind == "quiz" for turn in turns)


def transcript(turns: list[Turn]) -> list[Turn]:
    if any(turn.kind == "clarify" for turn in turns[1:]):
        raise ValueError("only the first turn may be a clarifying question")
    if graded(turns) > QUIZ_CAP:
        raise ValueError(f"at most {QUIZ_CAP} quiz turns")
    return turns


Transcript = Annotated[list[Turn], Field(max_length=QUIZ_CAP + 1), AfterValidator(transcript)]


def allowed_kinds(turns: list[Turn], skip: bool) -> list[str]:
    """The reply kinds the model may give next: its instruction and the check on its reply."""
    answered = graded(turns)
    if skip or answered >= QUIZ_CAP:
        return ["conclusion"]
    return [
        *(["clarify"] if not turns else []),
        "quiz",
        *(["conclusion"] if answered >= QUIZ_FLOOR else []),
    ]


class ProbeRequest(BaseModel):
    goal: Sentence
    turns: Transcript
    skip: bool = False

    @model_validator(mode="after")
    def skips_before_any_answer(self) -> "ProbeRequest":
        if self.skip and graded(self.turns):
            raise ValueError("skip is only for a learner who answered no quiz question")
        return self


class Diagnostic(BaseModel):
    summary: Passage
    strands: Strands
    turns: Transcript


class ProjectCreate(BaseModel):
    title: Title
    goal: Sentence = ""
    roadmap: Annotated[list[Topic], Field(min_length=1, max_length=50)]
    diagnostic: Diagnostic | None = None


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
        user_id,
        req.title,
        req.goal,
        [t.model_dump() for t in req.roadmap],
        req.diagnostic.model_dump() if req.diagnostic else {},
    )
    return Project.model_validate(await db.project(user_id, project_id))


@app.post("/api/probe")
async def probe(req: ProbeRequest, user_id: str = Depends(chat_owner)) -> Reply:
    allowed = allowed_kinds(req.turns, req.skip)
    turns = [turn.model_dump() for turn in req.turns]
    # ponytail: one blind retry; feed the validation errors back to the model if replies keep failing
    for _ in range(2):
        # A reply paraphrases the goal and the learner's answers, and pydantic's messages can quote it,
        # so the logs carry the error kind and location only.
        try:
            reply = REPLY.validate_python(await probe_turn(req.goal, turns, allowed, req.skip))
        except ValidationError as exc:
            logger.warning(
                "Probe reply failed validation: %s",
                [(error["type"], error["loc"]) for error in exc.errors()],
            )
        except Exception as exc:
            logger.warning("Probe reply failed: %s", type(exc).__name__)
        else:
            if reply.kind not in allowed:
                logger.warning("Probe reply was out of turn: %s", reply.kind)
                continue
            if isinstance(reply, Quiz):
                return reply.shuffled()
            if isinstance(reply, Conclusion) and req.skip:
                return reply.untested()
            return reply
    raise HTTPException(status_code=502, detail="Could not draft a diagnostic")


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
