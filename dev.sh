#!/usr/bin/env bash
# Run backend (which imports the LangGraph agent) + frontend together.
# Ctrl-C stops both.
set -euo pipefail
cd "$(dirname "$0")"

trap 'trap - INT TERM EXIT; kill 0' INT TERM EXIT

[ -d backend/.venv ] || (cd backend && uv sync)
[ -d frontend/node_modules ] || (cd frontend && npm install)
[ -f backend/.env ] || cp backend/.env.example backend/.env
[ -f frontend/.env.local ] || cp frontend/.env.example frontend/.env.local

(cd backend && uv run uvicorn app.main:app --reload --port 8000 --env-file .env) &
(cd frontend && npm run dev) &

wait
