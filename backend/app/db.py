import asyncio
import os
from contextlib import asynccontextmanager

from psycopg import AsyncConnection


class DatabaseNotConfigured(Exception):
    pass


@asynccontextmanager
async def database():
    url = os.getenv("DATABASE_URL")
    if not url:
        raise DatabaseNotConfigured("Set DATABASE_URL on the backend")
    async with await AsyncConnection.connect(url, connect_timeout=10) as conn:
        yield conn


async def migrate():
    async with database() as conn:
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
            CREATE INDEX IF NOT EXISTS chat_turns_user_id_id_idx
            ON chat_turns (user_id, id)
            """)


async def read_history(conn: AsyncConnection, user_id: str) -> list[dict[str, str]]:
    rows = await conn.execute(
        "SELECT prompt, reply FROM chat_turns WHERE user_id = %s ORDER BY id",
        (user_id,),
    )
    return messages_from_turns(await rows.fetchall())


async def history(user_id: str) -> list[dict[str, str]]:
    async with database() as conn:
        return await read_history(conn, user_id)


def messages_from_turns(turns) -> list[dict[str, str]]:
    messages = []
    for prompt, reply in turns:
        messages.append({"role": "user", "content": prompt})
        if reply is not None:
            messages.append({"role": "assistant", "content": reply})
    return messages


async def start_turn(user_id: str, prompt: str) -> tuple[int, list[dict[str, str]]]:
    async with database() as conn:
        inserted = await conn.execute(
            "INSERT INTO chat_turns (user_id, prompt) VALUES (%s, %s) RETURNING id",
            (user_id, prompt),
        )
        turn_id, = await inserted.fetchone()
        completed = await conn.execute(
            """
            SELECT prompt, reply FROM chat_turns
            WHERE user_id = %s AND id < %s AND reply IS NOT NULL ORDER BY id
            """,
            (user_id, turn_id),
        )
        messages = messages_from_turns(await completed.fetchall())
    messages.append({"role": "user", "content": prompt})
    return turn_id, messages


async def finish_turn(user_id: str, turn_id: int, reply: str) -> list[dict[str, str]]:
    async with database() as conn:
        await conn.execute(
            "UPDATE chat_turns SET reply = %s WHERE user_id = %s AND id = %s",
            (reply, user_id, turn_id),
        )
        return await read_history(conn, user_id)


if __name__ == "__main__":
    asyncio.run(migrate())
