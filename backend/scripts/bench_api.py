"""Server-side latency and DB connection checkouts for the read paths the app hits most.

Read-only against DATABASE_URL: auth is overridden to BENCH_USER, and every background job
and model call is stubbed out so nothing is drafted or written.

Usage: BENCH_USER=user_... uv run --env-file .env python scripts/bench_api.py out.json [runs]
"""

import asyncio
import json
import os
import statistics
import sys
import time
from contextlib import asynccontextmanager

import httpx

from app import db, main
from app.auth import require_auth

USER = os.environ["BENCH_USER"]
checkouts = 0
_database = db.database


@asynccontextmanager
async def counted():
    global checkouts
    checkouts += 1
    async with _database() as conn:
        yield conn


async def noop(*_args, **_kwargs):
    return None


def refuse(*_args, **_kwargs):
    raise RuntimeError("bench must not call the model")


db.database = counted
main.quiet_graph = noop
main.prefetch = noop
main.prefetch_topic = noop
for name in ("lesson_turn", "lesson_turn_stream", "graph_turn", "ask_turn_stream", "general_chat_stream"):
    setattr(main, name, refuse)
main.app.dependency_overrides[require_auth] = lambda: {"sub": USER}


async def pick(client):
    projects = (await client.get("/api/projects")).json()["projects"]
    for project in projects:
        for topic in project["topics"]:
            res = await client.get(f"/api/projects/{project['id']}/lessons/{topic['id']}")
            if res.status_code == 200:
                return project, topic
    raise SystemExit("no stored lesson for this user")


async def main_():
    out = sys.argv[1]
    runs = int(sys.argv[2]) if len(sys.argv) > 2 else 15
    transport = httpx.ASGITransport(app=main.app)
    async with httpx.AsyncClient(transport=transport, base_url="http://bench", timeout=60) as client:
        project, topic = await pick(client)
        # A long-lived server has its pool filled; let background connects finish before timing.
        await asyncio.sleep(2)
        p, t = project["id"], topic["id"]
        stream_body = {
            "project_id": int(p),
            "topic_id": t,
            "goal": project.get("goal") or project["title"],
            "topic": {"title": topic["title"], "objective": topic.get("body") or topic["title"], "known": False},
        }
        cases = {
            "GET /api/projects": lambda: client.get("/api/projects"),
            "GET lesson": lambda: client.get(f"/api/projects/{p}/lessons/{t}"),
            "POST /api/lessons/stream (stored)": lambda: client.post("/api/lessons/stream", json=stream_body),
            "GET review-queue": lambda: client.get(f"/api/projects/{p}/review-queue?limit=3"),
            "GET notes": lambda: client.get(f"/api/projects/{p}/notes"),
            "GET note": lambda: client.get(f"/api/projects/{p}/note"),
            "GET /api/chat": lambda: client.get("/api/chat"),
            "GET /api/general-chat": lambda: client.get("/api/general-chat"),
            "GET /api/mastery/nodes": lambda: client.get("/api/mastery/nodes"),
        }
        report = {}
        global checkouts
        for name, call in cases.items():
            # psycopg prepares a statement on each pooled connection after five uses; time the steady state.
            for _ in range(40):
                await call()
            times, sizes, counts = [], [], []
            for _ in range(runs):
                checkouts = 0
                start = time.perf_counter()
                res = await call()
                times.append((time.perf_counter() - start) * 1000)
                sizes.append(len(res.content))
                counts.append(checkouts)
                assert res.status_code < 400, (name, res.status_code, res.text[:200])
            report[name] = {
                "p50_ms": round(statistics.median(times), 1),
                "p90_ms": round(statistics.quantiles(times, n=10)[-1], 1),
                "db_checkouts": max(counts),
                "body_KB": round(statistics.median(sizes) / 1024, 1),
            }
            print(name, report[name], flush=True)
    with open(out, "w") as f:
        json.dump(report, f, indent=2)


asyncio.run(main_())
