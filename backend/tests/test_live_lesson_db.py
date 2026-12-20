import asyncio
import os
from contextlib import asynccontextmanager
from uuid import uuid4

import psycopg
import pytest
from psycopg import sql

from app import db


@asynccontextmanager
async def live_project(monkeypatch):
    url = os.getenv("TEST_DATABASE_URL")
    if not url:
        pytest.skip("Set TEST_DATABASE_URL to run the Postgres integration test")

    schema_name = f"live_lesson_test_{uuid4().hex}"
    schema = sql.Identifier(schema_name)
    test_url = psycopg.conninfo.make_conninfo(url, options=f"-c search_path={schema_name}")
    monkeypatch.setenv("DATABASE_URL", test_url)
    async with await psycopg.AsyncConnection.connect(url, autocommit=True) as admin:
        await admin.execute(sql.SQL("CREATE SCHEMA {}").format(schema))
        try:
            await db.migrate()
            yield await db.add_project("learner", "Test project", "Learn", [], {})
        finally:
            if (pool := db._pools.get(asyncio.get_running_loop())) is not None:
                await pool.close()
            await admin.execute(sql.SQL("DROP SCHEMA {} CASCADE").format(schema))


def test_live_board_saves_only_at_current_version(monkeypatch):
    async def run():
        async with live_project(monkeypatch) as project_id:
            key = ("learner", project_id, "topic-1", "rev-1")
            assert await db.read_live_lesson(*key) is None
            assert await db.save_live_board(*key, {"shapes": []}, "Wrong version", 1) is None
            assert await db.read_live_lesson(*key) is None

            board = {"shapes": [{"id": "shape:one"}]}
            assert await db.save_live_board(*key, board, "One shape", 0) == 1
            assert await db.save_live_board(*key, {}, "Stale", 0) is None
            assert await db.read_live_lesson(*key) == {
                "messages": [], "board": board, "board_summary": "One shape", "version": 1,
            }

    asyncio.run(run())


@pytest.mark.parametrize("version", [0, 1])
def test_concurrent_live_board_saves_have_one_winner(monkeypatch, version):
    async def run():
        async with live_project(monkeypatch) as project_id:
            key = ("learner", project_id, "topic-1", "rev-1")
            if version:
                assert await db.save_live_board(*key, {}, "Initial", 0) == 1
            first, second = await asyncio.gather(
                db.save_live_board(*key, {"writer": 1}, "First", version),
                db.save_live_board(*key, {"writer": 2}, "Second", version),
            )
            assert (first, second) in ((version + 1, None), (None, version + 1))
            state = await db.read_live_lesson(*key)
            assert state["version"] == version + 1
            assert state["board"] == {"writer": 1 if first is not None else 2}

    asyncio.run(run())


def test_append_live_messages_preserves_order_and_board_version(monkeypatch):
    async def run():
        async with live_project(monkeypatch) as project_id:
            key = ("learner", project_id, "topic-1", "rev-1")
            first = {"role": "user", "content": "Why?"}
            replies = [
                {"role": "assistant", "content": "Here is an example."},
                {"role": "user", "content": "Show me another."},
            ]
            await db.append_live_messages(*key, [first])
            assert await db.read_live_lesson(*key) == {
                "messages": [first], "board": None, "board_summary": "", "version": 0,
            }

            board = {"shapes": [{"id": "shape:example"}]}
            assert await db.save_live_board(*key, board, "Example", 0) == 1
            await db.append_live_messages(*key, replies)
            assert await db.read_live_lesson(*key) == {
                "messages": [first, *replies], "board": board, "board_summary": "Example", "version": 1,
            }
            assert await db.read_live_lesson(*key[:-1], "rev-2") is None

    asyncio.run(run())
