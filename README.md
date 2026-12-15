# professorwhy

Next.js frontend + FastAPI backend + LangGraph agent.

```
frontend/   Next.js 16 (App Router, TS, Tailwind 4) chat UI
backend/    FastAPI: GET /health, POST /api/chat
agent/      LangGraph agent (model <-> tools loop), installed editable into backend
```

## Run

Three terminals, or use the commands below.

```bash
# 1. backend (installs agent too, via uv path source)
cd backend
cp .env.example .env        # add ANTHROPIC_API_KEY
uv sync
uv run uvicorn app.main:app --reload --env-file .env

# 2. frontend
cd frontend
cp .env.example .env.local
npm install
npm run dev                 # http://localhost:3000
```

## Checks

```bash
cd backend && uv run pytest -q            # API tests, no API key needed
uv run python ../agent/src/agent/graph.py # agent wiring self-check
cd frontend && npm run build
```

## Extending the agent

`agent/src/agent/graph.py`: add a `@tool` function to `TOOLS`, edit `SYSTEM_PROMPT`.
Graph is a plain `StateGraph` — add nodes/edges there for multi-step flows,
retrieval, human-in-the-loop, or checkpoints (`langgraph.checkpoint.memory.MemorySaver`).

Backend calls `run_agent(messages)`; swap to `astream_events` there for token streaming
when you need it.
