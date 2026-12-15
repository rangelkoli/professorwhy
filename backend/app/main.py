import json
import logging
import os
import random
from html import escape
from typing import Annotated, Literal, Self
from xml.etree import ElementTree

from agent import (
    ask_turn_stream,
    graph_turn,
    lesson_turn,
    lesson_turn_stream,
    logo_turn,
    probe_turn,
    run_agent,
)
from fastapi import BackgroundTasks, Depends, FastAPI, HTTPException, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, StreamingResponse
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
from starlette.background import BackgroundTask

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
    content: Annotated[str, StringConstraints(max_length=20_000)] = ""
    attachments: Annotated[list[Attachment], Field(max_length=5)] = []


class ChatHistory(BaseModel):
    messages: list[Message]


class Topic(BaseModel):
    id: str
    title: str
    body: str = ""
    status: Literal["done", "current", "todo"] = "todo"
    requires: list[str] | None = None


def chained(topics: list[Topic], strict: bool = False) -> list[Topic]:
    ids = [topic.id for topic in topics]
    if strict and len(set(ids)) != len(ids):
        raise ValueError("topic ids must be unique")
    out = []
    for index, topic in enumerate(topics):
        earlier = ids[:index]
        if topic.requires is None:
            requires = [ids[index - 1]] if index else []
        elif strict:
            if any(ref not in earlier for ref in topic.requires):
                raise ValueError("requires must point to an earlier topic")
            if len(set(topic.requires)) != len(topic.requires):
                raise ValueError("requires must not repeat")
            requires = list(topic.requires)
        else:
            allowed = set(earlier)
            requires = list(dict.fromkeys(ref for ref in topic.requires if ref in allowed))
        out.append(topic.model_copy(update={"requires": requires}))
    return out


class Project(BaseModel):
    id: str
    title: str
    goal: str = ""
    topics: list[Topic]
    logo: str | None = None

    @field_validator("topics")
    @classmethod
    def linked(cls, topics: list[Topic]) -> list[Topic]:
        return chained(topics)


class Logo(BaseModel):
    logo: str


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


class MultipleChoice(BaseModel):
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

    def shuffled(self) -> Self:
        correct = self.options[self.answer]
        options = random.sample(self.options, k=len(self.options))
        return self.model_copy(update={"options": options, "answer": options.index(correct)})


class Quiz(MultipleChoice):
    kind: Literal["quiz"]
    strand: Title


class Strand(BaseModel):
    strand: Title
    assessment: Passage


Strands = Annotated[list[Strand], Field(min_length=1, max_length=10)]


class DraftTopic(BaseModel):
    title: Title
    objective: Sentence
    known: bool
    requires: list[int] | None = None

    @field_validator("requires", mode="before")
    @classmethod
    def list_of_ints(cls, value):
        if isinstance(value, list) and all(type(item) is int for item in value):
            return value
        return None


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

    @field_validator("roadmap")
    @classmethod
    def linked(cls, roadmap: list[DraftTopic]) -> list[DraftTopic]:
        for index, topic in enumerate(roadmap):
            if topic.requires is not None and all(0 <= ref < index for ref in topic.requires):
                topic.requires = sorted(set(topic.requires))
            else:
                topic.requires = [index - 1] if index else []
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

    @field_validator("roadmap")
    @classmethod
    def linked(cls, roadmap: list[Topic]) -> list[Topic]:
        return chained(roadmap, strict=True)


MAX_LEAVES, MAX_EDGES = 12, 16

# A NaN or an infinity parses as JSON here but cannot be stored as jsonb.
Num = Annotated[float, Field(allow_inf_nan=False)]
Point = tuple[Num, Num]
Tone = Literal[1, 2, 3, 4, 5, "muted"]


class Along(BaseModel):
    kind: Literal["along"]
    from_: Annotated[Title, Field(alias="from")]
    to: Title
    dur: Num
    loop: bool | None = None


class Swap(BaseModel):
    kind: Literal["swap"]
    with_: Annotated[Title, Field(alias="with")]
    at: Num


class Pulse(BaseModel):
    kind: Literal["pulse"]
    period: Num


Motion = Annotated[Along | Swap | Pulse, Field(discriminator="kind")]


class Timed(BaseModel):
    step: Annotated[int, Field(ge=0)] | None = None


class NodeLeaf(Timed):
    t: Literal["node"]
    id: Title
    label: Title
    at: Point | None = None
    shape: Literal["box", "pill", "circle"] | None = None
    tone: Tone | None = None
    motion: Motion | None = None


class TextLeaf(Timed):
    t: Literal["text"]
    text: Sentence
    at: Point | None = None
    small: bool | None = None


class DotLeaf(Timed):
    t: Literal["dot"]
    id: Title
    at: Point | None = None
    tone: Tone | None = None
    motion: Motion | None = None


class Bar(BaseModel):
    label: Title
    value: Num


class ChartLeaf(Timed):
    t: Literal["chart"]
    w: Num
    h: Num
    at: Point | None = None
    data: list[Bar]


class Shape(Timed):
    t: Literal["shape"]
    tone: Tone | None = None
    fill: bool | None = None
    alpha: Num | None = None
    weight: Num | None = None


class Line(Shape):
    shape: Literal["line"]
    at: Point
    to: Point
    arrow: bool | None = None


class Rect(Shape):
    shape: Literal["rect"]
    at: Point
    w: Num
    h: Num
    rx: Num | None = None


class Circle(Shape):
    shape: Literal["circle"]
    at: Point
    r: Num
    dash: bool | None = None


class Ellipse(Shape):
    shape: Literal["ellipse"]
    at: Point
    rx: Num
    ry: Num


class Polygon(Shape):
    shape: Literal["polygon"]
    points: list[Point]


class Path(Shape):
    shape: Literal["path"]
    d: Passage


ShapeLeaf = Annotated[Line | Rect | Circle | Ellipse | Polygon | Path, Field(discriminator="shape")]
SceneLeaf = Annotated[
    NodeLeaf | TextLeaf | DotLeaf | ChartLeaf | ShapeLeaf, Field(discriminator="t")
]


class Flow(Timed):
    t: Literal["row", "column", "overlay"]
    gap: Num | None = None
    kids: list["SceneChild"]


class Grid(Timed):
    t: Literal["grid"]
    cols: Annotated[int, Field(ge=1)] | None = None
    gap: Num | None = None
    kids: list["SceneChild"]


class Ring(Timed):
    t: Literal["ring"]
    r: Num | None = None
    kids: list["SceneChild"]


class Free(Timed):
    t: Literal["free"]
    w: Num
    h: Num
    kids: list["SceneChild"]


class Tree(Timed):
    t: Literal["tree"]
    node: NodeLeaf
    kids: list["TreeKid"] | None = None
    gap: Num | None = None
    level: Num | None = None


TreeKid = Annotated[Tree | NodeLeaf, Field(discriminator="t")]
SceneContainer = Annotated[Flow | Grid | Ring | Free | Tree, Field(discriminator="t")]
SceneChild = Annotated[SceneContainer | SceneLeaf, Field(discriminator="t")]
Tree.model_rebuild()


class SceneEdge(Timed):
    from_: Annotated[Title, Field(alias="from")]
    to: Title
    label: Title | None = None
    kind: Literal["arrow", "line"] | None = None
    curve: bool | None = None


class Scene(BaseModel):
    title: Title | None = None
    root: SceneContainer
    edges: Annotated[list[SceneEdge], Field(max_length=MAX_EDGES)] | None = None

    @model_validator(mode="after")
    def small_enough_to_read(self) -> Self:
        pending: list[SceneChild] = [self.root]
        leaves = 0
        while pending:
            child = pending.pop()
            if isinstance(child, Tree):
                pending.append(child.node)
                pending.extend(child.kids or [])
            elif isinstance(child, Flow | Grid | Ring | Free):
                pending.extend(child.kids)
            else:
                leaves += 1
        if leaves > MAX_LEAVES:
            raise ValueError(f"at most {MAX_LEAVES} leaves")
        return self


class LessonPart(BaseModel):
    prose: Sentence
    scene: Scene | None = None
    teachBack: Sentence | None = None


LessonCheck = MultipleChoice


class Lesson(BaseModel):
    objective: Sentence
    misconception: Sentence
    parts: Annotated[list[LessonPart], Field(min_length=4, max_length=8)]
    check: Annotated[list[LessonCheck], Field(min_length=2, max_length=3)]
    # Lessons stored before the closing suggestions existed have none, so this stays optional.
    next: Annotated[list[Sentence], Field(min_length=2, max_length=3)] | None = None

    def shuffled(self) -> Self:
        return self.model_copy(update={"check": [check.shuffled() for check in self.check]})

    def stored(self) -> dict:
        """As scene.ts reads it: reserved words under their own names, optional keys left out."""
        return self.model_dump(mode="json", by_alias=True, exclude_none=True)


NodeId = Annotated[str, StringConstraints(pattern=r"^[a-z0-9][a-z0-9-]{0,39}$")]
Label = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]
Relation = Literal["leads to", "requires", "is a", "part of", "example of", "contrasts with"]
MAX_IDEAS, MAX_LINKS = 14, 24


class Idea(BaseModel):
    id: NodeId
    kind: Literal["concept", "claim", "misconception"]
    label: Label
    summary: Sentence
    parts: Annotated[list[Annotated[int, Field(ge=0)]], Field(max_length=8)] = []


class Link(BaseModel):
    from_: Annotated[NodeId, Field(alias="from")]
    to: NodeId
    relation: Relation


class TopicGraph(BaseModel):
    ideas: Annotated[list[Idea], Field(min_length=3, max_length=MAX_IDEAS)]
    links: Annotated[list[Link], Field(max_length=MAX_LINKS)]

    @model_validator(mode="after")
    def consistent(self) -> Self:
        ids = [idea.id for idea in self.ideas]
        if len(set(ids)) != len(ids):
            raise ValueError("idea ids must be unique")
        if sum(idea.kind == "misconception" for idea in self.ideas) > 1:
            raise ValueError("at most one misconception")
        seen = set()
        for link in self.links:
            if link.from_ == link.to:
                raise ValueError("an idea cannot link to itself")
            if link.from_ not in ids or link.to not in ids:
                raise ValueError("link endpoints must be ideas")
            if (link.from_, link.to) in seen:
                raise ValueError("links must not repeat")
            seen.add((link.from_, link.to))
        return self

    def fits(self, parts: int) -> Self:
        if any(index >= parts for idea in self.ideas for index in idea.parts):
            raise ValueError("idea references a missing part")
        return self

    def stored(self) -> dict:
        return self.model_dump(mode="json", by_alias=True)


PRIOR_GRAPHS = 6


def prior_knowledge(course: dict, topic_id: str) -> list[dict]:
    topics = chained([Topic.model_validate(topic) for topic in course["topics"]])
    by_id = {topic.id: topic for topic in topics}
    if topic_id not in by_id:
        return []
    seen = set()
    pending = list(by_id[topic_id].requires or [])
    while pending:
        ref = pending.pop()
        if ref == topic_id or ref in seen or ref not in by_id:
            continue
        seen.add(ref)
        pending.extend(by_id[ref].requires or [])
    closure = [topic for topic in topics if topic.id in seen]
    # ponytail: only the last PRIOR_GRAPHS topics carry a graph; raise the cap when token budgets allow
    first_graph = len(closure) - PRIOR_GRAPHS
    taught = set(course["taught"])
    out = []
    for index, topic in enumerate(closure):
        state = "taught" if topic.id in taught else "known" if topic.status == "done" else "untaught"
        graph = None
        stored = course["graphs"].get(topic.id)
        if index >= first_graph and stored is not None:
            try:
                validated = TopicGraph.model_validate(stored)
            except ValidationError:
                pass
            else:
                graph = {
                    "ideas": [
                        {
                            "id": idea.id,
                            "kind": idea.kind,
                            "label": idea.label,
                            "summary": idea.summary if len(idea.summary) <= 200 else idea.summary[:199].rstrip() + "…",
                        }
                        for idea in validated.ideas
                    ],
                    "links": [
                        {"from": link.from_, "to": link.to, "relation": link.relation}
                        for link in validated.links
                    ],
                }
        out.append(
            {
                "title": topic.title,
                "objective": (topic.body or topic.title)[:300],
                "state": state,
                "graph": graph,
            }
        )
    return out


class LessonRequest(BaseModel):
    project_id: int
    topic_id: Title
    goal: Sentence
    topic: DraftTopic


class AskRequest(BaseModel):
    project_id: int
    topic_id: Title
    question: Question
    part: Sentence | None = None
    context: Passage | None = None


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
        f'<file name="{escape(a.name)}">\n' + a.content.replace("</file>", "<\\/file>") + "\n</file>"
        for a in attachments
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
    project = await db.project(user_id, project_id)
    if project is None:
        raise HTTPException(status_code=404, detail="No such project")
    return Project.model_validate(project)


def log_unusable(what: str, exc: Exception) -> None:
    # A reply paraphrases the goal and the learner's answers, and pydantic's messages can quote it,
    # so the logs carry the error kind and location only.
    if isinstance(exc, ValidationError):
        logger.warning(
            "%s reply failed validation: %s",
            what,
            [(error["type"], error["loc"]) for error in exc.errors()],
        )
    else:
        logger.warning("%s reply failed: %s", what, type(exc).__name__)


LOGO_CAP = 20_000
LOGO_BANNED = ("script", "foreignObject", "image")


def usable_logo(reply: str) -> str | None:
    """The SVG document inside a model reply, or None when the reply does not hold a safe one."""
    start, end = reply.find("<svg"), reply.rfind("</svg>")
    if start < 0 or end < start:
        return None
    svg = reply[start : end + len("</svg>")]
    if len(svg) > LOGO_CAP:
        return None
    try:
        root = ElementTree.fromstring(svg)
    except ElementTree.ParseError:
        return None
    if not root.tag.endswith("svg"):
        return None
    if any(element.tag.endswith(LOGO_BANNED) for element in root.iter()):
        return None
    return svg


@app.post("/api/projects/{project_id}/logo")
async def draw_logo(project_id: int, user_id: str = Depends(chat_owner)) -> Logo:
    """The project's logo, drawn once and then kept. A later call returns the stored one."""
    if await db.topic_ids(user_id, project_id) is None:
        raise HTTPException(status_code=404, detail="No such project")
    project = await db.project(user_id, project_id)
    if project is None:
        raise HTTPException(status_code=404, detail="No such project")
    if project["logo"]:
        return Logo(logo=project["logo"])
    for _ in range(2):
        try:
            svg = usable_logo(await logo_turn(project["title"], project["goal"]))
        except Exception as exc:
            log_unusable("Logo", exc)
            continue
        if svg is None:
            continue
        stored = await db.write_logo(user_id, project_id, svg)
        if stored is None:
            raise HTTPException(status_code=404, detail="No such project")
        return Logo(logo=stored)
    raise HTTPException(status_code=502, detail="Could not draw this logo")


@app.post("/api/probe")
async def probe(req: ProbeRequest, user_id: str = Depends(chat_owner)) -> Reply:
    allowed = allowed_kinds(req.turns, req.skip)
    turns = [turn.model_dump() for turn in req.turns]
    # ponytail: one blind retry; feed the validation errors back to the model if replies keep failing
    for _ in range(2):
        try:
            reply = REPLY.validate_python(await probe_turn(req.goal, turns, allowed, req.skip))
        except Exception as exc:
            log_unusable("Probe", exc)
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


@app.get("/api/projects/{project_id}/lessons/{topic_id}", response_model_exclude_none=True)
async def get_lesson(
    project_id: int, topic_id: str, response: Response, user_id: str = Depends(chat_owner)
) -> Lesson:
    lesson = await db.read_lesson(user_id, project_id, topic_id)
    if lesson is None:
        raise HTTPException(status_code=404, detail="No lesson for this topic")
    response.headers["Cache-Control"] = "no-store"
    return Lesson.model_validate(lesson)


async def ensure_graph(user_id: str, project_id: int, topic_id: str) -> TopicGraph | None:
    """Stored graph, or extract and store one from the saved lesson. None when there is no lesson yet."""
    stored = await db.read_graph(user_id, project_id, topic_id)
    if stored is not None:
        return TopicGraph.model_validate(stored)
    lesson = await db.read_lesson(user_id, project_id, topic_id)
    if lesson is None:
        return None
    lesson = Lesson.model_validate(lesson)
    project = await db.project(user_id, project_id)
    if project is None:
        raise HTTPException(status_code=404, detail="No such project")
    topic = next((item for item in project["topics"] if item.get("id") == topic_id), {})
    title = topic.get("title", "")
    # ponytail: a background task and an open can race and both call the model; write-if-absent
    # keeps the first. A per-topic advisory lock removes the duplicate call when it matters.
    for _ in range(2):
        try:
            graph = TopicGraph.model_validate(
                await graph_turn(title, lesson.stored())
            ).fits(len(lesson.parts))
        except Exception as exc:
            log_unusable("Graph", exc)
            continue
        written = await db.write_graph(user_id, project_id, topic_id, graph.stored())
        if written is None:
            raise HTTPException(status_code=404, detail="No such project")
        return TopicGraph.model_validate(written)
    raise HTTPException(status_code=502, detail="Could not map this lesson")


async def quiet_graph(user_id: str, project_id: int, topic_id: str) -> None:
    try:
        await ensure_graph(user_id, project_id, topic_id)
    except Exception as exc:
        logger.warning("Graph extraction failed: %s", type(exc).__name__)


@app.post("/api/projects/{project_id}/graphs/{topic_id}")
async def get_graph(
    project_id: int, topic_id: str, response: Response, user_id: str = Depends(chat_owner)
) -> TopicGraph:
    topics = await db.topic_ids(user_id, project_id)
    if topics is None:
        raise HTTPException(status_code=404, detail="No such project")
    if topic_id not in topics:
        raise HTTPException(status_code=404, detail="No such topic")
    graph = await ensure_graph(user_id, project_id, topic_id)
    if graph is None:
        raise HTTPException(status_code=404, detail="No lesson for this topic")
    response.headers["Cache-Control"] = "no-store"
    return graph


@app.post("/api/lessons", response_model_exclude_none=True)
async def draft_lesson(
    req: LessonRequest, background_tasks: BackgroundTasks, user_id: str = Depends(chat_owner)
) -> Lesson:
    lesson = await db.read_lesson(user_id, req.project_id, req.topic_id)
    if lesson is not None:
        background_tasks.add_task(quiet_graph, user_id, req.project_id, req.topic_id)
        return Lesson.model_validate(lesson)
    course = await db.course(user_id, req.project_id)
    if course is None:
        raise HTTPException(status_code=404, detail="No such project")
    if req.topic_id not in [topic["id"] for topic in course["topics"]]:
        raise HTTPException(status_code=404, detail="No such topic")
    prior = prior_knowledge(course, req.topic_id)
    for _ in range(2):
        try:
            drafted = Lesson.model_validate(
                await lesson_turn(req.goal, req.topic.model_dump(exclude_none=True), prior)
            )
        except Exception as exc:
            log_unusable("Lesson", exc)
        else:
            # The project can still be deleted while the model drafts.
            lesson = await db.write_lesson(
                user_id, req.project_id, req.topic_id, drafted.shuffled().stored()
            )
            if lesson is None:
                raise HTTPException(status_code=404, detail="No such project")
            background_tasks.add_task(quiet_graph, user_id, req.project_id, req.topic_id)
            return Lesson.model_validate(lesson)
    raise HTTPException(status_code=502, detail="Could not draft this lesson")


def sse(event: str, data: dict) -> str:
    return f"event: {event}\ndata: {json.dumps(data)}\n\n"


@app.post("/api/lessons/stream")
async def stream_lesson(req: LessonRequest, user_id: str = Depends(chat_owner)) -> StreamingResponse:
    """The same lesson draft as `/api/lessons`, written out as it arrives."""
    lesson = await db.read_lesson(user_id, req.project_id, req.topic_id)
    prior = []
    if lesson is None:
        course = await db.course(user_id, req.project_id)
        if course is None:
            raise HTTPException(status_code=404, detail="No such project")
        if req.topic_id not in [topic["id"] for topic in course["topics"]]:
            raise HTTPException(status_code=404, detail="No such topic")
        prior = prior_knowledge(course, req.topic_id)

    async def events():
        try:
            if lesson is not None:
                yield sse("done", Lesson.model_validate(lesson).stored())
                return
            for attempt in range(2):
                if attempt:
                    # The client drops the cards it drew from the unusable draft.
                    yield sse("reset", {})
                pieces = []
                try:
                    async for piece in lesson_turn_stream(
                        req.goal, req.topic.model_dump(exclude_none=True), prior
                    ):
                        pieces.append(piece)
                        yield sse("delta", {"text": piece})
                    drafted = Lesson.model_validate(json.loads("".join(pieces)))
                except Exception as exc:
                    log_unusable("Lesson", exc)
                    continue
                # The project can still be deleted while the model drafts.
                stored = await db.write_lesson(
                    user_id, req.project_id, req.topic_id, drafted.shuffled().stored()
                )
                if stored is None:
                    yield sse("error", {"message": "No such project"})
                    return
                yield sse("done", Lesson.model_validate(stored).stored())
                return
            yield sse("error", {"message": "Could not draft this lesson"})
        except Exception as exc:
            logger.error("Lesson stream failed: %s", type(exc).__name__)
            yield sse("error", {"message": "Could not draft this lesson"})

    return StreamingResponse(
        events(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"},
        background=BackgroundTask(quiet_graph, user_id, req.project_id, req.topic_id),
    )


@app.post("/api/lessons/ask")
async def ask_lesson(req: AskRequest, user_id: str = Depends(chat_owner)) -> StreamingResponse:
    """One question about one part of a lesson, answered as it is written."""
    topics = await db.topic_ids(user_id, req.project_id)
    if topics is None:
        raise HTTPException(status_code=404, detail="No such project")
    if req.topic_id not in topics:
        raise HTTPException(status_code=404, detail="No such topic")
    project = await db.project(user_id, req.project_id)
    if project is None:
        raise HTTPException(status_code=404, detail="No such project")
    topic = next((t for t in project["topics"] if t.get("id") == req.topic_id), {})

    async def events():
        try:
            # ponytail: asks are ephemeral; store them with the lesson when the board keeps a transcript.
            picked = "\n".join(part for part in (req.part, req.context) if part) or None
            async for piece in ask_turn_stream(
                project["goal"] or project["title"], topic.get("title", ""), picked, req.question
            ):
                yield sse("delta", {"text": piece})
            yield sse("done", {})
        except Exception as exc:
            logger.error("Ask stream failed: %s", type(exc).__name__)
            yield sse("error", {"message": "Could not answer that question"})

    return StreamingResponse(
        events(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"},
    )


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
