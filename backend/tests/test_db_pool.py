import asyncio
import os

import psycopg
import pytest

from app import db


def test_pool_recovers_after_server_drops_connections():
    url = os.getenv("TEST_DATABASE_URL")
    if not url:
        pytest.skip("Set TEST_DATABASE_URL to run the Postgres integration test")

    async def run():
        pool = await db.connection_pool(url)
        await pool.wait()
        async with await psycopg.AsyncConnection.connect(url, autocommit=True) as admin:
            await admin.execute(
                "SELECT pg_terminate_backend(pid) FROM pg_stat_activity "
                "WHERE datname = current_database() AND pid <> pg_backend_pid() "
                "AND application_name = ''"
            )
        for _ in range(pool.max_size + 1):
            async with pool.connection() as conn:
                assert (await (await conn.execute("SELECT 1")).fetchone())[0] == 1
        await pool.close()

    asyncio.run(run())
