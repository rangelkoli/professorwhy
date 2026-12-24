# professorwhy

An AI tutor that teaches any topic as a narrated whiteboard lesson. It checks what you understand as you go and schedules reviews so you remember it.

You state a goal, for example "understand how DNS resolves a name". professorwhy asks a few questions to find out what you already know. It then plans a course roadmap and teaches each topic as a short video-style lesson. The lesson is drawn live on a whiteboard and narrated aloud. When you get stuck, the lesson branches into a simpler explanation of that one idea and then picks up where it left off. Finished topics enter a spaced-review queue scheduled by FSRS-6.

![Landing page](docs/screenshots/landing/desktop-hero.webp)

## What a learner can do

| Surface | What happens |
| --- | --- |
| **New project** | A placement probe asks clarifying and quiz questions, then plans a roadmap of topics. The roadmap can be expanded into finer lessons. |
| **Lessons** | Each topic plays as a chunked episode of narrated whiteboard scenes. Every chunk ends with a check. A wrong answer, a "lost me", or a doubt opens a detour that reteaches the concept more simply. Each lesson ends with a teach-back that a separate grader scores. |
| **Doubts** | You can ask about any part of a lesson without leaving it. Answers are grounded in the lesson text. |
| **Live whiteboard** | A voice tutor talks and draws on a shared board in real time. It streams tool calls that place shapes, arrows, flows, highlights, and sandboxed JavaScript simulations. |
| **Review** | Completed topics become FSRS cards. A revision feed, flashcards, and a study schedule surface what is due. |
| **Chat and memory** | General chat with web search. Each exchange is mined for durable knowledge, which feeds a knowledge sheet and a mastery map. |
| **Notes** | A block editor per project with AI study notes and inline completion. |

<p>
  <img src="docs/screenshots/interactive-tutor/live-canvas.png" width="49%" alt="Live whiteboard tutor" />
  <img src="docs/screenshots/lesson-doubt-asker/lesson-doubt-thread.png" width="49%" alt="Asking a doubt inside a lesson" />
</p>

## Architecture

Three packages share one repo. The **frontend** is a Next.js app that renders every surface and plays lessons in the browser. The **backend** is a FastAPI service that owns auth checks, persistence, lesson state, and voice. The **agent** is a Python package of LangGraph flows and prompt functions. The backend installs it as an editable dependency and calls it in process. It is not a separate service.

```mermaid
flowchart TB
    subgraph Browser["Browser · Next.js 16 frontend"]
        direction LR
        UI["App pages<br/>dashboard · projects · chat · notes · review"]
        Player["Lesson player<br/>SVG board scenes + narration"]
        Live["Live whiteboard<br/>tldraw canvas"]
        QJS["QuickJS WASM sandbox<br/>simulation code"]
        Live --> QJS
    end

    Clerk[("Clerk<br/>identity")]

    subgraph Backend["FastAPI backend · backend/app"]
        direction TB
        Auth["auth.py<br/>verify Clerk session JWT"]
        subgraph Routes[" "]
            direction LR
            API["main.py<br/>projects · lessons · reviews<br/>chats · notes · knowledge"]
            LiveR["live.py · live_lesson.py<br/>live_followups.py<br/>streamed whiteboard turns"]
            Voice["tts.py · stt.py<br/>voice"]
        end
        Domain["episode.py · review.py · style.py<br/>canvas.py · simulations.py<br/>pure domain rules"]
        Art["illustrations.py<br/>batched project art"]
        DB["db.py<br/>schema + queries"]
        Auth --> Routes
        API --> Domain
        API --> Art
        API --> DB
        LiveR --> DB
        Art --> DB
    end

    subgraph Agent["agent package · in-process · agent/src/agent"]
        direction LR
        Graph["graph.py<br/>LangGraph model ⇄ tools loop<br/>probe · plan · chunk · detour<br/>ask · grade · notes · extract"]
        Search["search.py<br/>web_search · fetch_url"]
        PArt["project_art.py<br/>SVG validation"]
        Graph --> Search
    end

    subgraph External["External services"]
        direction LR
        OA["OpenAI API<br/>model inference"]
        PPLX["Perplexity<br/>search + page context"]
        TTS["TTS<br/>Cartesia · Gemini · Deepgram · Kokoro"]
        STT["STT<br/>Deepgram · Gemini · whisper"]
        PG[("Neon Postgres")]
    end

    Browser -- "sign in" --> Clerk
    Browser -- "HTTPS + SSE, bearer session token" --> Auth
    API --> Graph
    Art --> PArt
    Graph --> OA
    LiveR -- "httpx streaming tool calls" --> OA
    Search --> PPLX
    Voice --> TTS
    Voice --> STT
    DB --> PG
```

### How a request flows

1. The browser signs in with Clerk and sends its session token as a bearer header to FastAPI. `require_auth` verifies it, and every query is scoped by the Clerk user id.
2. Route handlers in `main.py` validate input with Pydantic models, read and write Postgres through `db.py`, and call into the agent for model work.
3. Agent functions build a prompt, call an OpenAI model through `ChatOpenAI`, and parse a single JSON object from the reply. General chat runs a real LangGraph loop (`model ⇄ tools`) with `web_search`, `fetch_url`, and `word_count`.
4. Long outputs stream back as server-sent events. This covers lesson generation, live whiteboard turns, chat replies, and audio.
5. Pure modules hold the rules that must not depend on a model. `episode.py` folds lesson events into a session and enforces that checks only ask about concepts already taught. `review.py` runs FSRS. `style.py` infers teaching style. `canvas.py` validates board edits. `simulations.py` validates declarative demos.

### Lesson lifecycle

Lessons are generated in chunks so the first one plays after a single model call. Later chunks are generated on demand and prefetched one ahead. A bad chunk retries that chunk only. Lessons are stored in `projects.lessons[topic_id]`, and earlier timeline positions never shift when a later chunk arrives.

```mermaid
sequenceDiagram
    autonumber
    participant L as Learner
    participant FE as Lesson player
    participant API as FastAPI
    participant AG as agent
    participant OA as OpenAI
    participant DB as Postgres

    L->>FE: Open topic
    FE->>API: GET /lessons/{topic}
    API->>DB: Stored lesson?
    alt Not generated yet
        API->>AG: plan_turn(goal, topic, prior)
        AG->>OA: Plan + chunk 1
        OA-->>AG: concepts, chunk outline, first segment + check
        AG-->>API: Validated chunk
        API->>DB: Save lesson (teaching_version 3)
    end
    API-->>FE: Timeline so far
    FE->>API: POST /chunks/{next}/warm (prefetch one ahead)
    FE->>API: POST /tts/stream per beat
    FE-->>L: Narrated whiteboard scene
    L->>FE: Answer check
    FE->>API: POST /lessons/{topic}/events
    API->>API: episode.fold(events)
    alt Wrong answer or "lost me"
        FE->>API: POST /lessons/{topic}/detour
        API->>AG: detour_turn(concept, level, reason)
        AG->>OA: Simpler reteach scene
        API-->>FE: Detour, then return to next chunk
    end
    L->>FE: Teach-back at the end
    FE->>API: POST /lessons/teachback
    API->>AG: grade_teachback(objective, rubric, text)
    API->>DB: Mastery evidence + FSRS review card
```

### Live whiteboard turn

The live tutor bypasses LangGraph and talks to the OpenAI streaming chat API directly with `httpx`. This keeps first-token latency low. Each step is one spoken sentence plus the tool calls that draw it. The frontend applies drawing calls to a tldraw canvas as they arrive. It runs `run_simulation` code inside a QuickJS WASM sandbox with memory, stack, and time limits.

```mermaid
sequenceDiagram
    participant FE as Live board
    participant API as /api/live/turn
    participant OA as OpenAI (LIVE_MODEL)
    FE->>API: messages + board listing
    loop up to 6 steps
        API->>OA: stream chat with tools
        OA-->>API: sentence + tool calls
        API-->>FE: SSE text and tool events
        FE->>FE: speak sentence, draw_shape / draw_arrow / animate_flow / highlight / run_simulation / pan_to
    end
    API-->>FE: done (first_token_ms, total_ms)
    FE->>API: POST /api/live/followups
```

### Data model

`db.py` creates the schema idempotently. Run it on every deploy.

| Table | Holds |
| --- | --- |
| `projects` | Goal, roadmap, lessons JSON, concept graphs, reviews, schedule, notes, logo, illustrations |
| `lesson_events`, `lesson_reteaches` | Per-lesson evidence events and generated detours, keyed by lesson revision |
| `check_attempts`, `teach_back_attempts`, `ask_events` | Learner answers, teach-back grades, and doubt threads |
| `mastery_nodes`, `knowledge_entries`, `memories` | What the learner knows, extracted from lessons and chats |
| `teaching_style` | Per-user Beta counts for pace, detail, examples, practice, and visuals |
| `chat_threads`, `general_chat_turns`, `chat_turns` | Chat history per thread |
| `tutor_turns`, `tutor_canvases`, `live_lesson_sessions` | Live tutor conversation and saved boards |
| `app_migrations` | One-shot migration markers |

## Repository layout

```
frontend/   Next.js 16 App Router, React 19, Tailwind 4, Clerk, tldraw, React Flow, BlockNote, KaTeX
  src/app/          (marketing) landing page and (app) dashboard routes
  src/components/   lesson player, live board, roadmap, mastery map, notes, review UI
    ui/             shadcn/ui primitives
    openui/         OpenUI library for the home and project screens, built on ui/
  src/lib/          API clients and pure logic, each with a node:test file beside it
backend/    FastAPI app, Postgres access, voice, domain rules
  app/              routes and modules listed in the diagram
  tests/            pytest suite, runs without API keys
agent/      LangGraph agent and prompt functions, installed editable into backend
docs/       design specs, plans, perf notes, screenshots, demo clips
dev.sh      run backend and frontend together
stop.sh     free ports 8000 and 3000
```

## Run locally

Prerequisites: [uv](https://docs.astral.sh/uv/), Node 20+, a [Neon](https://neon.tech) Postgres database, a Clerk application, and an OpenAI API key.

```bash
cp backend/.env.example backend/.env           # fill in the keys below
cp frontend/.env.example frontend/.env.local
(cd backend && uv sync && uv run --env-file .env python -m app.db)   # create schema, safe to rerun
./dev.sh                                        # backend :8000, frontend :3000, Ctrl-C stops both
```

`dev.sh` installs dependencies and copies the example env files on first run. To run the services separately:

```bash
cd backend && uv run uvicorn app.main:app --reload --port 8000 --env-file .env
cd frontend && npm run dev
```

Seed starter projects for a signed-in user with `uv run --env-file .env python -m app.seed <clerk_user_id>`.

### Configuration

Backend (`backend/.env`):

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | Neon connection string. Backend only, never ship it to the frontend. |
| `CLERK_SECRET_KEY` | Verifies session tokens. |
| `OPENAI_API_KEY` | Model inference. |
| `OPENAI_MODEL` | Agent model. Defaults to `gpt-6.1-terra`. |
| `LIVE_MODEL` | Live whiteboard model. Defaults to `gpt-6-sol`. It must accept tools with `reasoning_effort: "none"` on Chat Completions, which `gpt-6.1-terra` does not document. |
| `LIVE_FOLLOWUP_MODEL` | Follow-up chips on the live whiteboard. Defaults to `gpt-6-luna`. |
| `FRONTEND_ORIGIN` | CORS origin, and the only `azp` the backend accepts on session tokens. Must match the browser origin exactly, with no trailing slash. |
| `API_DOCS` | Set to `1` to serve `/docs` and `/openapi.json`. Off by default. |
| `PERPLEXITY_API_KEY` | Web search and page fetch for the agent. |
| `TTS_PROVIDER` | `kokoro` for local development; `cartesia` (default), `gemini`, or `deepgram` in production. |
| `STT_PROVIDER` | `deepgram`, `gemini`, or `whisper`. Picks the first provider with a key when unset. |
| `CARTESIA_API_KEY`, `GEMINI_API_KEY`, `DEEPGRAM_API_KEY` | Keys for the chosen voice providers. |

Frontend (`frontend/.env.local`): `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY`, `NEXT_PUBLIC_CLERK_SIGN_IN_URL`, `NEXT_PUBLIC_CLERK_SIGN_UP_URL`.

Local Kokoro TTS downloads its ONNX model on first use. Local whisper STT needs `ffmpeg` and `whisper-cli` on the path.

## Checks

```bash
cd backend && uv run pytest -q                          # 812 passed, 23 skipped
uv run python -m pytest -q ../agent/tests               # agent tests
uv run python ../agent/src/agent/graph.py               # agent wiring self-check
uv run python ../agent/src/agent/search.py              # search parsing self-check
cd frontend && node --test 'src/**/*.test.mjs'          # 325 passed
npm run build
```

No API keys are needed for the test suites. Set `TEST_DATABASE_URL` to a disposable Postgres database to include the persistence and account-isolation integration tests. Those tests set up the schema and remove their own rows.

## Deploy

Pushing to `master` runs `.github/workflows/deploy.yml`. It runs the backend tests, downloads the Kokoro model files into `backend/models`, and deploys the backend to FastAPI Cloud. `keep-alive.yml` pings `/health` every five minutes so the backend stays warm.

## Extending the agent

Add a `@tool` function in `agent/src/agent/graph.py` and append it to `TOOLS`. Edit `SYSTEM_PROMPT` or the task prompts beside it. The graph is a plain `StateGraph`. Add nodes and edges there for multi-step flows, retrieval, or checkpoints. New agent entry points are exported from `agent/__init__.py` and called from a backend route.

## Buildathon notes

Built during the Fireworks Ultra-fast Buildathon, Dec 14 to 20 2026, in the Indie track.

- **Fireworks Nexus.** Built with the Claude Code coding agent connected through Fireworks Nexus (`nexus claude`) on Nexus Auto for the duration of the build week. Nexus drove the scaffold, the Next.js chat UI and dashboard, the React Flow whiteboard, the LangGraph agent, and the adaptive probe.
- **Runtime inference is separate.** During the buildathon the app called the Fireworks inference API directly for its own model calls. It now calls the OpenAI API from the same two places (`agent/src/agent/graph.py` and `backend/app/live.py`). That is product behavior, not the Nexus usage above.
- **Assets.** The layered hero painting in `frontend/public/alpine/` and `frontend/public/sun.webp` is AI-generated for this project. No third-party images, fonts, or datasets are used.
- **AI assistance.** AI coding assistants were used throughout, as disclosed above. All results in this README are measured by running the checks it lists.
