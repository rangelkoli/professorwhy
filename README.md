# professorwhy

Next.js frontend + FastAPI backend + LangGraph agent.

```
frontend/   Next.js 16 (App Router, TS, Tailwind 4) chat UI
backend/    FastAPI: GET /health, GET/POST /api/chat
agent/      LangGraph agent (model <-> tools loop), installed editable into backend
```

## Run

Create a Neon Postgres database and copy its connection string into `backend/.env` as `DATABASE_URL`. Keep this secret out of the frontend and git. Configure the Clerk keys in both apps and the Fireworks key on the backend.

```bash
# 1. backend (installs agent too, via uv path source)
cd backend
cp .env.example .env        # then fill in DATABASE_URL, FIREWORKS_API_KEY, CLERK_SECRET_KEY
uv sync
uv run --env-file .env python -m app.db  # initialize schema; safe to rerun
uv run uvicorn app.main:app --reload --env-file .env

# 2. frontend
cd frontend
cp .env.example .env.local
npm install
npm run dev                 # http://localhost:3000
```

## Chat storage

Each Clerk user has one saved chat history. The API saves each submitted prompt before calling the agent and saves the reply before returning it. If the agent fails, the prompt remains in history without a reply. Only completed earlier turns are used as agent context. Unsent drafts stay in the browser; Clerk continues to handle identity, and intermediate agent state is not stored.

## Checks

```bash
cd backend && uv run pytest -q            # API tests, no API key needed
uv run python ../agent/src/agent/graph.py # agent wiring self-check
cd frontend && npm run build
node --test src/lib/probe.test.mjs       # probe scoring self-check
```

Set `TEST_DATABASE_URL` to a disposable Postgres database to include the persistence and account-isolation integration test. The test runs the schema setup and removes its own test rows.

## Extending the agent

`agent/src/agent/graph.py`: add a `@tool` function to `TOOLS`, edit `SYSTEM_PROMPT`.
Graph is a plain `StateGraph` — add nodes/edges there for multi-step flows,
retrieval, human-in-the-loop, or checkpoints (`langgraph.checkpoint.memory.MemorySaver`).

Backend calls `run_agent(messages)`; swap to `astream_events` there for token streaming
when you need it.
