import asyncio
import os
import weakref
from contextlib import asynccontextmanager

from psycopg import AsyncConnection
from psycopg.types.json import Jsonb
from psycopg_pool import AsyncConnectionPool


class DatabaseNotConfigured(Exception):
    pass


# ponytail: one pool per event loop, so uvicorn's single loop reuses sockets and a test client's
# per-request loops each get their own. Reconnects cost ~380ms against a remote Postgres.
_pools: "weakref.WeakKeyDictionary[asyncio.AbstractEventLoop, AsyncConnectionPool]" = weakref.WeakKeyDictionary()
_locks: "weakref.WeakKeyDictionary[asyncio.AbstractEventLoop, asyncio.Lock]" = weakref.WeakKeyDictionary()


def _current_loop():
    return asyncio.get_running_loop()


async def connection_pool(url: str) -> AsyncConnectionPool:
    loop = _current_loop()
    pool = _pools.get(loop)
    if pool is not None and not pool.closed:
        return pool

    lock = _locks.setdefault(loop, asyncio.Lock())
    async with lock:
        pool = _pools.get(loop)
        if pool is not None and not pool.closed:
            return pool
        pool = AsyncConnectionPool(
            url,
            min_size=1,
            max_size=8,
            open=False,
            kwargs={"autocommit": True, "connect_timeout": 10},
        )
        await pool.open(wait=True, timeout=10)
        _pools[loop] = pool
        return pool


@asynccontextmanager
async def database():
    url = os.getenv("DATABASE_URL")
    if not url:
        raise DatabaseNotConfigured("Set DATABASE_URL on the backend")
    async with (await connection_pool(url)).connection() as conn:
        yield conn


async def migrate():
    async with database() as conn, conn.transaction():
        await conn.execute("SELECT pg_advisory_xact_lock(hashtext('professorwhy-schema'))")
        await conn.execute("""
            CREATE TABLE IF NOT EXISTS chat_turns (
                id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
                user_id text NOT NULL,
                prompt text NOT NULL,
                reply text,
                created_at timestamptz NOT NULL DEFAULT now()
            )
            """)
        await conn.execute("""
            ALTER TABLE chat_turns
            ADD COLUMN IF NOT EXISTS attachments jsonb NOT NULL DEFAULT '[]'::jsonb
            """)
        await conn.execute("""
            CREATE INDEX IF NOT EXISTS chat_turns_user_id_id_idx
            ON chat_turns (user_id, id)
            """)
        await conn.execute("""
            CREATE TABLE IF NOT EXISTS projects (
                id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
                user_id text NOT NULL,
                title text NOT NULL,
                goal text NOT NULL DEFAULT '',
                roadmap jsonb NOT NULL,
                created_at timestamptz NOT NULL DEFAULT now()
            )
            """)
        await conn.execute("""
            ALTER TABLE projects
            ADD COLUMN IF NOT EXISTS diagnostic jsonb NOT NULL DEFAULT '[]'::jsonb
            """)
        await conn.execute("""
            CREATE INDEX IF NOT EXISTS projects_user_id_id_idx
            ON projects (user_id, id)
            """)


async def read_history(conn: AsyncConnection, user_id: str) -> list[dict]:
    rows = await conn.execute(
        "SELECT prompt, reply, attachments FROM chat_turns WHERE user_id = %s ORDER BY id",
        (user_id,),
    )
    return messages_from_turns(await rows.fetchall())


async def history(user_id: str) -> list[dict]:
    async with database() as conn:
        return await read_history(conn, user_id)


async def projects(user_id: str) -> list[dict]:
    async with database() as conn:
        rows = await conn.execute(
            "SELECT id, title, roadmap FROM projects WHERE user_id = %s ORDER BY id",
            (user_id,),
        )
        return [
            {"id": str(row[0]), "title": row[1], "topics": row[2]}
            for row in await rows.fetchall()
        ]


async def add_project(
    user_id: str, title: str, goal: str, roadmap: list[dict], diagnostic: list[dict]
) -> int:
    """Always inserts: a user can hold several projects with the same title."""
    async with database() as conn:
        inserted = await conn.execute(
            """
            INSERT INTO projects (user_id, title, goal, roadmap, diagnostic)
            VALUES (%s, %s, %s, %s, %s) RETURNING id
            """,
            (user_id, title, goal, Jsonb(roadmap), Jsonb(diagnostic)),
        )
        project_id, = await inserted.fetchone()
        return project_id


async def project(user_id: str, project_id: int) -> dict:
    async with database() as conn:
        rows = await conn.execute(
            "SELECT id, title, roadmap FROM projects WHERE user_id = %s AND id = %s",
            (user_id, project_id),
        )
        row = await rows.fetchone()
        return {"id": str(row[0]), "title": row[1], "topics": row[2]}


def messages_from_turns(turns) -> list[dict]:
    messages = []
    for prompt, reply, attachments in turns:
        messages.append({"role": "user", "content": prompt, "attachments": attachments})
        if reply is not None:
            messages.append({"role": "assistant", "content": reply, "attachments": []})
    return messages


async def start_turn(user_id: str, prompt: str, attachments: list[dict]) -> tuple[int, list[dict]]:
    async with database() as conn:
        inserted = await conn.execute(
            "INSERT INTO chat_turns (user_id, prompt, attachments) VALUES (%s, %s, %s) RETURNING id",
            (user_id, prompt, Jsonb(attachments)),
        )
        turn_id, = await inserted.fetchone()
        completed = await conn.execute(
            """
            SELECT prompt, reply, attachments FROM chat_turns
            WHERE user_id = %s AND id < %s AND reply IS NOT NULL ORDER BY id
            """,
            (user_id, turn_id),
        )
        messages = messages_from_turns(await completed.fetchall())
    messages.append({"role": "user", "content": prompt, "attachments": attachments})
    return turn_id, messages


async def finish_turn(user_id: str, turn_id: int, reply: str) -> list[dict]:
    async with database() as conn:
        await conn.execute(
            "UPDATE chat_turns SET reply = %s WHERE user_id = %s AND id = %s",
            (reply, user_id, turn_id),
        )
        return await read_history(conn, user_id)


if __name__ == "__main__":
    asyncio.run(migrate())
