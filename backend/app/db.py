import asyncio
import json
import os
import weakref
from contextlib import asynccontextmanager
from datetime import datetime, timezone

from psycopg import AsyncConnection
from psycopg.conninfo import conninfo_to_dict, make_conninfo
from psycopg.types.json import Jsonb
from psycopg_pool import AsyncConnectionPool

from app import review


class DatabaseNotConfigured(Exception):
    pass


# ponytail: one pool per event loop, so uvicorn's single loop reuses sockets and a test client's
# per-request loops each get their own. Reconnects cost ~380ms against a remote Postgres.
_pools: "weakref.WeakKeyDictionary[asyncio.AbstractEventLoop, AsyncConnectionPool]" = weakref.WeakKeyDictionary()
_locks: "weakref.WeakKeyDictionary[asyncio.AbstractEventLoop, asyncio.Lock]" = weakref.WeakKeyDictionary()


def _current_loop():
    return asyncio.get_running_loop()


_CA_BUNDLES = (
    "/etc/ssl/certs/ca-certificates.crt",
    "/etc/ssl/cert.pem",
    "/etc/pki/tls/certs/ca-bundle.crt",
)


def _connection_url(url: str) -> str:
    """Give libpq a real CA bundle when the URL asks for cert verification.

    Neon's connection string sets sslrootcert=/etc/ssl/cert.pem, which does not exist in
    many Linux containers. Use an existing bundle, or fall back to TLS without cert
    verification when none is present.
    """
    params = conninfo_to_dict(url)
    rootcert = params.get("sslrootcert")
    if params.get("sslmode") in ("verify-ca", "verify-full") and (
        not rootcert or not os.path.exists(str(rootcert))
    ):
        bundle = next((path for path in _CA_BUNDLES if os.path.exists(path)), None)
        if bundle:
            params["sslrootcert"] = bundle
        else:
            params.pop("sslrootcert", None)
            params["sslmode"] = "require"
    return make_conninfo(**{key: str(value) for key, value in params.items()})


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
            _connection_url(url),
            min_size=4,
            max_size=8,
            timeout=10,
            open=False,
            kwargs={"autocommit": True, "connect_timeout": 10},
        )
        # ponytail: the first checkout waits for a connection; the rest of the warm set fills in behind it
        await pool.open(wait=False)
        _pools[loop] = pool
        return pool


@asynccontextmanager
async def database():
    url = os.getenv("DATABASE_URL")
    if not url:
        raise DatabaseNotConfigured("Set DATABASE_URL on the backend")
    async with (await connection_pool(url)).connection() as conn:
        yield conn


def _collapse(text) -> str:
    return " ".join((text or "").split())


def _clip(text, limit: int) -> str:
    return (text or "")[:limit]


def _merge_requires(existing, extra, self_ref=None) -> list:
    out = []
    for ref in list(existing or []) + list(extra or []):
        if ref == self_ref or ref in out:
            continue
        out.append(ref)
    return out


async def _dedupe_mastery_nodes(conn: AsyncConnection) -> None:
    rows = await conn.execute(
        "SELECT id, user_id, requires, lower(btrim(title)) FROM mastery_nodes ORDER BY id"
    )
    groups: dict[tuple, list] = {}
    for node_id, user_id, requires, key in await rows.fetchall():
        groups.setdefault((user_id, key), []).append((node_id, list(requires or [])))
    for entries in groups.values():
        if len(entries) < 2:
            continue
        keeper_id, keeper_requires = entries[0]
        merged = list(keeper_requires)
        for node_id, requires in entries[1:]:
            merged = _merge_requires(merged, requires, f"chat:{keeper_id}")
            await conn.execute("DELETE FROM mastery_nodes WHERE id = %s", (node_id,))
        if merged != keeper_requires:
            await conn.execute(
                "UPDATE mastery_nodes SET requires = %s WHERE id = %s",
                (Jsonb(merged), keeper_id),
            )


async def _backfill_threads(conn: AsyncConnection) -> None:
    rows = await conn.execute(
        "SELECT DISTINCT user_id FROM general_chat_turns WHERE thread_id IS NULL"
    )
    for (user_id,) in await rows.fetchall():
        first = await conn.execute(
            """
            SELECT prompt FROM general_chat_turns
            WHERE user_id = %s AND thread_id IS NULL ORDER BY id LIMIT 1
            """,
            (user_id,),
        )
        (prompt,) = await first.fetchone()
        bounds = await conn.execute(
            """
            SELECT min(created_at), max(created_at) FROM general_chat_turns
            WHERE user_id = %s AND thread_id IS NULL
            """,
            (user_id,),
        )
        min_at, max_at = await bounds.fetchone()
        title = _collapse(prompt)[:60] or "Previous chat"
        inserted = await conn.execute(
            """
            INSERT INTO chat_threads (user_id, title, created_at, updated_at)
            VALUES (%s, %s, %s, %s) RETURNING id
            """,
            (user_id, title, min_at, max_at),
        )
        thread_id, = await inserted.fetchone()
        await conn.execute(
            """
            UPDATE general_chat_turns SET thread_id = %s
            WHERE user_id = %s AND thread_id IS NULL
            """,
            (thread_id, user_id),
        )


async def _require_thread_id(conn: AsyncConnection) -> None:
    rows = await conn.execute(
        """
        SELECT attnotnull FROM pg_attribute
        WHERE attrelid = 'general_chat_turns'::regclass AND attname = 'thread_id'
        """
    )
    row = await rows.fetchone()
    if row is not None and not row[0]:
        await conn.execute("ALTER TABLE general_chat_turns ALTER COLUMN thread_id SET NOT NULL")


async def _applied(conn: AsyncConnection, name: str) -> bool:
    rows = await conn.execute("SELECT 1 FROM app_migrations WHERE name = %s", (name,))
    return await rows.fetchone() is not None


async def _unify_graph(conn: AsyncConnection) -> None:
    original: dict[int, list] = {}
    rows = await conn.execute("SELECT id, requires FROM mastery_nodes ORDER BY id")
    for node_id, requires in await rows.fetchall():
        original[node_id] = list(requires or [])
    nodes = {node_id: list(requires) for node_id, requires in original.items()}
    projects = await conn.execute("SELECT id, user_id, title, roadmap FROM projects ORDER BY id")
    ref_map: dict[str, str] = {}
    migrated: list[tuple] = []
    for project_id, user_id, project_title, roadmap in await projects.fetchall():
        for topic in roadmap or []:
            if topic.get("status") != "done":
                continue
            title = _collapse(topic.get("title"))
            topic_id = topic.get("id")
            if not title or topic_id is None:
                continue
            found = await conn.execute(
                """
                SELECT id FROM mastery_nodes
                WHERE user_id = %s AND lower(btrim(title)) = lower(btrim(%s))
                ORDER BY id LIMIT 1
                """,
                (user_id, title),
            )
            row = await found.fetchone()
            if row is not None:
                node_id = row[0]
            else:
                inserted = await conn.execute(
                    """
                    INSERT INTO mastery_nodes
                        (user_id, title, summary, requires, source_type, source_id, source_label, kind)
                    VALUES (%s, %s, %s, %s, 'project', %s, %s, 'topic')
                    RETURNING id
                    """,
                    (
                        user_id,
                        title,
                        _clip(topic.get("body"), 300),
                        Jsonb([]),
                        f"{project_id}:{topic_id}",
                        project_title,
                    ),
                )
                node_id, = await inserted.fetchone()
                nodes[node_id] = []
            ref_map[f"{project_id}:{topic_id}"] = f"chat:{node_id}"
            migrated.append((project_id, node_id, topic.get("requires") or []))
    for project_id, node_id, requires in migrated:
        extras = [
            ref_map[f"{project_id}:{req}"]
            for req in requires
            if f"{project_id}:{req}" in ref_map
        ]
        nodes[node_id] = _merge_requires(nodes[node_id], extras, f"chat:{node_id}")
    for node_id, requires in nodes.items():
        self_ref = f"chat:{node_id}"
        remapped = []
        for ref in requires:
            if ref == self_ref:
                continue
            if ref in ref_map:
                ref = ref_map[ref]
            elif not str(ref).startswith("chat:"):
                continue
            if ref != self_ref and ref not in remapped:
                remapped.append(ref)
        nodes[node_id] = remapped
    for node_id, requires in nodes.items():
        if requires != original.get(node_id):
            await conn.execute(
                "UPDATE mastery_nodes SET requires = %s WHERE id = %s",
                (Jsonb(requires), node_id),
            )
    await conn.execute(
        "UPDATE mastery_nodes SET source_label = 'Legacy mastery node' WHERE source_label = ''"
    )


async def _run_data_migrations(conn: AsyncConnection) -> None:
    if not await _applied(conn, "legacy-memories-v1"):
        await conn.execute(
            """
            INSERT INTO knowledge_entries
                (user_id, kind, text, summary, source_type, source_id, source_label, created_at, updated_at)
            SELECT user_id, 'fact', fact, '', 'legacy', '', 'Legacy memory', created_at, created_at
            FROM memories ORDER BY id
            ON CONFLICT DO NOTHING
            """
        )
        await conn.execute(
            "INSERT INTO app_migrations (name) VALUES (%s)", ("legacy-memories-v1",)
        )
    if not await _applied(conn, "unify-graph-v1"):
        await _unify_graph(conn)
        await conn.execute(
            "INSERT INTO app_migrations (name) VALUES (%s)", ("unify-graph-v1",)
        )


async def migrate():
    async with database() as conn, conn.transaction():
        schema = ["SELECT pg_advisory_xact_lock(hashtext('professorwhy-schema'))"]
        schema.append("""
            CREATE TABLE IF NOT EXISTS chat_turns (
                id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
                user_id text NOT NULL,
                prompt text NOT NULL,
                reply text,
                created_at timestamptz NOT NULL DEFAULT now()
            )
            """)
        schema.append("""
            ALTER TABLE chat_turns
            ADD COLUMN IF NOT EXISTS attachments jsonb NOT NULL DEFAULT '[]'::jsonb
            """)
        schema.append("""
            CREATE INDEX IF NOT EXISTS chat_turns_user_id_id_idx
            ON chat_turns (user_id, id)
            """)
        schema.append("""
            CREATE TABLE IF NOT EXISTS projects (
                id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
                user_id text NOT NULL,
                title text NOT NULL,
                goal text NOT NULL DEFAULT '',
                roadmap jsonb NOT NULL,
                created_at timestamptz NOT NULL DEFAULT now()
            )
            """)
        schema.append("""
            ALTER TABLE projects
            ADD COLUMN IF NOT EXISTS diagnostic jsonb NOT NULL DEFAULT '{}'::jsonb
            """)
        schema.append("""
            ALTER TABLE projects
            ADD COLUMN IF NOT EXISTS lessons jsonb NOT NULL DEFAULT '{}'::jsonb
            """)
        schema.append("""
            ALTER TABLE projects
            ADD COLUMN IF NOT EXISTS graphs jsonb NOT NULL DEFAULT '{}'::jsonb
            """)
        schema.append("""
            ALTER TABLE projects
            ADD COLUMN IF NOT EXISTS notes jsonb NOT NULL DEFAULT '{}'::jsonb
            """)
        schema.append("""
            ALTER TABLE projects
            ADD COLUMN IF NOT EXISTS note jsonb NOT NULL DEFAULT '[]'::jsonb
            """)
        schema.append("""
            ALTER TABLE projects
            ADD COLUMN IF NOT EXISTS logo text
            """)
        schema.append("""
            ALTER TABLE projects
            ADD COLUMN IF NOT EXISTS depth text NOT NULL DEFAULT 'standard'
            """)
        schema.append("""
            ALTER TABLE projects
            ADD COLUMN IF NOT EXISTS reviews jsonb NOT NULL DEFAULT '{}'::jsonb
            """)
        schema.append("""
            CREATE INDEX IF NOT EXISTS projects_user_id_id_idx
            ON projects (user_id, id)
            """)
        schema.append("""
            CREATE TABLE IF NOT EXISTS general_chat_turns (
                id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
                user_id text NOT NULL,
                prompt text NOT NULL,
                reply text,
                attachments jsonb NOT NULL DEFAULT '[]'::jsonb,
                created_at timestamptz NOT NULL DEFAULT now()
            )
            """)
        schema.append("""
            CREATE INDEX IF NOT EXISTS general_chat_turns_user_id_id_idx
            ON general_chat_turns (user_id, id)
            """)
        schema.append("""
            CREATE TABLE IF NOT EXISTS memories (
                id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
                user_id text NOT NULL,
                fact text NOT NULL,
                created_at timestamptz NOT NULL DEFAULT now()
            )
            """)
        schema.append("""
            CREATE INDEX IF NOT EXISTS memories_user_id_idx
            ON memories (user_id)
            """)
        schema.append("""
            CREATE TABLE IF NOT EXISTS chat_threads (
                id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
                user_id text NOT NULL,
                title text NOT NULL DEFAULT 'New chat',
                created_at timestamptz NOT NULL DEFAULT now(),
                updated_at timestamptz NOT NULL DEFAULT now()
            )
            """)
        schema.append("""
            CREATE INDEX IF NOT EXISTS chat_threads_user_updated_idx
            ON chat_threads (user_id, updated_at DESC, id DESC)
            """)
        schema.append("""
            ALTER TABLE general_chat_turns
            ADD COLUMN IF NOT EXISTS thread_id bigint REFERENCES chat_threads(id) ON DELETE CASCADE
            """)
        schema.append("""
            CREATE INDEX IF NOT EXISTS general_chat_turns_user_thread_id_idx
            ON general_chat_turns (user_id, thread_id, id)
            """)
        schema.append("""
            CREATE TABLE IF NOT EXISTS knowledge_entries (
                id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
                user_id text NOT NULL,
                kind text NOT NULL CHECK (kind IN ('fact', 'concept', 'note', 'topic')),
                text text NOT NULL,
                summary text NOT NULL DEFAULT '',
                source_type text NOT NULL DEFAULT 'legacy',
                source_id text NOT NULL DEFAULT '',
                source_label text NOT NULL DEFAULT '',
                created_at timestamptz NOT NULL DEFAULT now(),
                updated_at timestamptz NOT NULL DEFAULT now()
            )
            """)
        schema.append("""
            CREATE INDEX IF NOT EXISTS knowledge_entries_user_id_idx
            ON knowledge_entries (user_id)
            """)
        schema.append("""
            CREATE UNIQUE INDEX IF NOT EXISTS knowledge_entries_user_text_idx
            ON knowledge_entries (user_id, lower(btrim(text)))
            """)
        schema.append("""
            CREATE INDEX IF NOT EXISTS knowledge_entries_search_idx
            ON knowledge_entries
            USING GIN (to_tsvector('english', text || ' ' || summary))
            """)
        schema.append("""
            CREATE TABLE IF NOT EXISTS app_migrations (
                name text PRIMARY KEY,
                applied_at timestamptz NOT NULL DEFAULT now()
            )
            """)
        schema.append("""
            CREATE TABLE IF NOT EXISTS mastery_nodes (
                id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
                user_id text NOT NULL,
                title text NOT NULL,
                summary text NOT NULL DEFAULT '',
                requires jsonb NOT NULL DEFAULT '[]'::jsonb,
                created_at timestamptz NOT NULL DEFAULT now()
            )
            """)
        for column in (
            "source_type text NOT NULL DEFAULT 'legacy'",
            "source_id text NOT NULL DEFAULT ''",
            "source_label text NOT NULL DEFAULT ''",
            "kind text NOT NULL DEFAULT 'topic'",
            "updated_at timestamptz NOT NULL DEFAULT now()",
        ):
            schema.append(f"ALTER TABLE mastery_nodes ADD COLUMN IF NOT EXISTS {column}")
        schema.append("""
            CREATE INDEX IF NOT EXISTS mastery_nodes_user_id_idx
            ON mastery_nodes (user_id)
            """)
        schema.append("""
            CREATE INDEX IF NOT EXISTS memories_user_id_id_idx
            ON memories (user_id, id)
            """)
        schema.append("""
            CREATE INDEX IF NOT EXISTS mastery_nodes_user_id_id_idx
            ON mastery_nodes (user_id, id)
            """)
        schema.append("DROP INDEX IF EXISTS mastery_nodes_user_title_idx")
        schema.append("""
            CREATE TABLE IF NOT EXISTS check_attempts (
                id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
                user_id text NOT NULL,
                project_id bigint NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
                topic_id text NOT NULL,
                section int NOT NULL,
                question int NOT NULL,
                prompt text NOT NULL,
                choice int NOT NULL,
                correct boolean NOT NULL,
                confidence text NOT NULL CHECK (confidence IN ('guessing', 'fairly_sure', 'certain')),
                created_at timestamptz NOT NULL DEFAULT now()
            )
            """)
        schema.append("""
            CREATE INDEX IF NOT EXISTS check_attempts_user_project_topic_idx
            ON check_attempts (user_id, project_id, topic_id, id)
            """)
        schema.append("""
            CREATE TABLE IF NOT EXISTS ask_events (
                id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
                user_id text NOT NULL,
                project_id bigint NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
                topic_id text NOT NULL,
                section int NOT NULL DEFAULT 0,
                card text NOT NULL,
                prose text,
                question text NOT NULL,
                created_at timestamptz NOT NULL DEFAULT now()
            )
            """)
        schema.append("""
            CREATE INDEX IF NOT EXISTS ask_events_user_project_topic_idx
            ON ask_events (user_id, project_id, topic_id, id)
            """)
        schema.append("""
            CREATE TABLE IF NOT EXISTS teach_back_attempts (
                id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
                user_id text NOT NULL,
                project_id bigint NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
                topic_id text NOT NULL,
                section int NOT NULL DEFAULT 0,
                text text NOT NULL,
                score int NOT NULL,
                ideas jsonb NOT NULL,
                follow_up text,
                peeked boolean NOT NULL DEFAULT false,
                created_at timestamptz NOT NULL DEFAULT now()
            )
            """)
        schema.append("""
            CREATE INDEX IF NOT EXISTS teach_back_attempts_user_project_topic_idx
            ON teach_back_attempts (user_id, project_id, topic_id, id)
            """)
        schema.append("""
            CREATE TABLE IF NOT EXISTS tutor_turns (
                id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
                user_id text NOT NULL,
                project_id bigint NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
                topic_id text NOT NULL,
                role text NOT NULL CHECK (role IN ('user', 'assistant')),
                content text NOT NULL,
                created_at timestamptz NOT NULL DEFAULT now()
            )
            """)
        schema.append("""
            CREATE INDEX IF NOT EXISTS tutor_turns_user_project_topic_idx
            ON tutor_turns (user_id, project_id, topic_id, id)
            """)
        schema.append("""
            CREATE TABLE IF NOT EXISTS tutor_canvases (
                user_id text NOT NULL,
                project_id bigint NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
                topic_id text NOT NULL,
                doc jsonb NOT NULL DEFAULT '{}'::jsonb,
                version integer NOT NULL DEFAULT 0,
                updated_at timestamptz NOT NULL DEFAULT now(),
                PRIMARY KEY (user_id, project_id, topic_id)
            )
            """)
        for table in ("check_attempts", "teach_back_attempts"):
            schema.append(f"""
                ALTER TABLE {table}
                ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'lesson'
                CHECK (source IN ('lesson', 'review'))
                """)
        # No parameters, so psycopg sends the schema as one multi-statement query: one round trip.
        await conn.execute(";".join(schema))
        await _dedupe_mastery_nodes(conn)
        await conn.execute(
            """
            CREATE UNIQUE INDEX IF NOT EXISTS mastery_nodes_user_title_norm_idx
            ON mastery_nodes (user_id, lower(btrim(title)))
            """
        )
        await _backfill_threads(conn)
        await _require_thread_id(conn)
        await _run_data_migrations(conn)


async def read_history(conn: AsyncConnection, user_id: str) -> list[dict]:
    rows = await conn.execute(
        "SELECT prompt, reply, attachments FROM chat_turns WHERE user_id = %s ORDER BY id",
        (user_id,),
    )
    return messages_from_turns(await rows.fetchall())


async def history(user_id: str) -> list[dict]:
    async with database() as conn:
        return await read_history(conn, user_id)


def review_due(roadmap: list[dict], reviews: dict | None, taught: list[str]) -> dict[str, str]:
    """Due time per done topic with a stored lesson; a legacy topic with no card is due now."""
    now = datetime.now(timezone.utc)
    reviews = reviews or {}
    return {
        topic["id"]: (review.due_at(card) if (card := reviews.get(topic["id"])) else now).isoformat()
        for topic in roadmap
        if review.reviewable(topic.get("status"), topic.get("id") in taught)
    }


# The lesson keys only: project lists must not load the lessons JSON.
PROJECT_COLUMNS = """
    id, title, goal, roadmap, logo, depth, reviews, ARRAY(SELECT jsonb_object_keys(lessons))
"""


def project_row(row) -> dict:
    return {
        "id": str(row[0]),
        "title": row[1],
        "goal": row[2],
        "topics": row[3],
        "logo": row[4],
        "depth": row[5],
        "review_due": review_due(row[3], row[6], row[7]),
    }


async def projects(user_id: str) -> list[dict]:
    async with database() as conn:
        rows = await conn.execute(
            f"SELECT {PROJECT_COLUMNS} FROM projects WHERE user_id = %s ORDER BY id",
            (user_id,),
        )
        return [project_row(row) for row in await rows.fetchall()]


async def add_project(
    user_id: str,
    title: str,
    goal: str,
    roadmap: list[dict],
    diagnostic: dict,
    depth: str = "standard",
) -> int:
    """Always inserts: a user can hold several projects with the same title."""
    async with database() as conn:
        inserted = await conn.execute(
            """
            INSERT INTO projects (user_id, title, goal, roadmap, diagnostic, depth)
            VALUES (%s, %s, %s, %s, %s, %s) RETURNING id
            """,
            (user_id, title, goal, Jsonb(roadmap), Jsonb(diagnostic), depth),
        )
        project_id, = await inserted.fetchone()
        return project_id


async def project(user_id: str, project_id: int) -> dict | None:
    async with database() as conn:
        rows = await conn.execute(
            f"SELECT {PROJECT_COLUMNS} FROM projects WHERE user_id = %s AND id = %s",
            (user_id, project_id),
        )
        row = await rows.fetchone()
        return row and project_row(row)


async def delete_project(user_id: str, project_id: int) -> bool:
    """True when the user had that project and it is now gone."""
    async with database() as conn:
        rows = await conn.execute(
            "DELETE FROM projects WHERE user_id = %s AND id = %s RETURNING id",
            (user_id, project_id),
        )
        return await rows.fetchone() is not None


async def write_logo(user_id: str, project_id: int, logo: str) -> str | None:
    """The logo now stored, or None when the user has no such project."""
    async with database() as conn:
        rows = await conn.execute(
            "UPDATE projects SET logo = %s WHERE user_id = %s AND id = %s RETURNING logo",
            (logo, user_id, project_id),
        )
        row = await rows.fetchone()
        return row and row[0]


async def topic_ids(user_id: str, project_id: int) -> list[str] | None:
    """The ids of the project's roadmap topics, or None when the user has no such project."""
    async with database() as conn:
        rows = await conn.execute(
            "SELECT roadmap FROM projects WHERE user_id = %s AND id = %s",
            (user_id, project_id),
        )
        row = await rows.fetchone()
        return row and [topic.get("id") for topic in row[0]]


async def complete_topic(user_id: str, project_id: int, topic_id: str) -> dict | None:
    """The project after marking the topic done, or None when the project or topic is missing.

    A topic that becomes done with no memory card gets one, due for its first revision.
    """
    async with database() as conn, conn.transaction():
        rows = await conn.execute(
            "SELECT roadmap, reviews FROM projects WHERE user_id = %s AND id = %s FOR UPDATE",
            (user_id, project_id),
        )
        row = await rows.fetchone()
        if row is None:
            return None
        roadmap = [dict(topic) for topic in row[0]]
        target = next((topic for topic in roadmap if topic.get("id") == topic_id), None)
        if target is None:
            return None
        reviews = dict(row[1] or {})
        if target.get("status") != "done" and topic_id not in reviews:
            reviews[topic_id] = review.start_card()
        target["status"] = "done"
        if not any(topic.get("status") == "current" for topic in roadmap):
            upcoming = next((topic for topic in roadmap if topic.get("status") != "done"), None)
            if upcoming is not None:
                upcoming["status"] = "current"
        rows = await conn.execute(
            f"""
            UPDATE projects SET roadmap = %s, reviews = %s WHERE user_id = %s AND id = %s
            RETURNING {PROJECT_COLUMNS}
            """,
            (Jsonb(roadmap), Jsonb(reviews), user_id, project_id),
        )
        return project_row(await rows.fetchone())


async def course(user_id: str, project_id: int) -> dict | None:
    async with database() as conn:
        rows = await conn.execute(
            """
            SELECT roadmap, graphs, ARRAY(SELECT jsonb_object_keys(lessons)), depth, reviews
            FROM projects WHERE user_id = %s AND id = %s
            """,
            (user_id, project_id),
        )
        row = await rows.fetchone()
        if row is None:
            return None
        return {
            "topics": row[0],
            "graphs": row[1],
            "taught": row[2],
            "depth": row[3],
            "reviews": row[4],
        }


async def review_source(user_id: str, project_id: int) -> dict | None:
    async with database() as conn:
        rows = await conn.execute(
            "SELECT roadmap, lessons, reviews FROM projects WHERE user_id = %s AND id = %s",
            (user_id, project_id),
        )
        row = await rows.fetchone()
        if row is None:
            return None
        return {"topics": row[0], "lessons": row[1], "reviews": row[2]}


async def update_review(user_id: str, project_id: int, topic_id: str, update) -> dict | None:
    """Apply update to the topic's stored memory card under the project's row lock."""
    async with database() as conn, conn.transaction():
        rows = await conn.execute(
            "SELECT roadmap, reviews FROM projects WHERE user_id = %s AND id = %s FOR UPDATE",
            (user_id, project_id),
        )
        row = await rows.fetchone()
        if row is None or not any(topic.get("id") == topic_id for topic in row[0]):
            return None
        reviews = dict(row[1] or {})
        card = update(reviews.get(topic_id))
        reviews[topic_id] = card
        await conn.execute(
            "UPDATE projects SET reviews = %s WHERE user_id = %s AND id = %s",
            (Jsonb(reviews), user_id, project_id),
        )
        return card


async def record_review(
    user_id: str,
    project_id: int,
    topic_id: str,
    update,
    check_attempts: list[dict],
    teach_back: dict | None,
) -> dict | None:
    """Advance the topic's card and write its review attempts in one transaction.

    update may raise (a stale due time); any failure rolls the card back with the attempts.
    check_attempts hold add_check_attempt's keyword arguments after topic_id; teach_back likewise.
    """
    async with database() as conn, conn.transaction():
        rows = await conn.execute(
            "SELECT roadmap, reviews FROM projects WHERE user_id = %s AND id = %s FOR UPDATE",
            (user_id, project_id),
        )
        row = await rows.fetchone()
        if row is None or not any(topic.get("id") == topic_id for topic in row[0]):
            return None
        reviews = dict(row[1] or {})
        card = update(reviews.get(topic_id))
        reviews[topic_id] = card
        await conn.execute(
            "UPDATE projects SET reviews = %s WHERE user_id = %s AND id = %s",
            (Jsonb(reviews), user_id, project_id),
        )
        for section in {attempt["section"] for attempt in check_attempts}:
            await conn.execute(
                """
                UPDATE projects SET lessons = jsonb_set(lessons, %s, 'true')
                WHERE user_id = %s AND id = %s AND lessons #> %s IS NOT NULL
                  AND lessons #> %s IS NULL
                """,
                ([topic_id, "preparations", str(section), "reviewed"], user_id, project_id,
                 [topic_id, "preparations", str(section)], [topic_id, "preparations", str(section), "reviewed"]),
            )
        for attempt in check_attempts:
            await conn.execute(
                """
                INSERT INTO check_attempts
                    (user_id, project_id, topic_id, section, question, prompt, choice, correct, confidence, source)
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, 'review')
                """,
                (
                    user_id, project_id, topic_id, attempt["section"], attempt["question"],
                    attempt["prompt"], attempt["choice"], attempt["correct"], attempt["confidence"],
                ),
            )
        if teach_back is not None:
            await conn.execute(
                """
                INSERT INTO teach_back_attempts
                    (user_id, project_id, topic_id, section, text, score, ideas, follow_up, peeked, source)
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, 'review')
                """,
                (
                    user_id, project_id, topic_id, teach_back["section"], teach_back["text"],
                    teach_back["score"], Jsonb(teach_back["ideas"]), teach_back["follow_up"], False,
                ),
            )
        return card


async def all_lessons() -> list[tuple[str, int, str, dict]]:
    """Every stored lesson as (user_id, project_id, topic_id, lesson)."""
    async with database() as conn:
        rows = await conn.execute(
            """
            SELECT projects.user_id, projects.id, lessons.key, lessons.value
            FROM projects, jsonb_each(projects.lessons) AS lessons(key, value)
            ORDER BY projects.id, lessons.key
            """
        )
        return [tuple(row) for row in await rows.fetchall()]


async def read_lesson(user_id: str, project_id: int, topic_id: str) -> dict | None:
    async with database() as conn:
        rows = await conn.execute(
            "SELECT lessons -> %s::text FROM projects WHERE user_id = %s AND id = %s",
            (topic_id, user_id, project_id),
        )
        row = await rows.fetchone()
        return row and row[0]


async def read_tutor_turns(user_id: str, project_id: int, topic_id: str) -> list[dict]:
    async with database() as conn:
        rows = await conn.execute(
            """
            SELECT role, content FROM tutor_turns
            WHERE user_id = %s AND project_id = %s AND topic_id = %s
            ORDER BY id
            """,
            (user_id, project_id, topic_id),
        )
        return [{"role": role, "content": content} for role, content in await rows.fetchall()]


async def add_tutor_turn(
    user_id: str, project_id: int, topic_id: str, role: str, content: str
) -> bool:
    """Save one turn. False when the user has no such project."""
    async with database() as conn:
        rows = await conn.execute(
            """
            INSERT INTO tutor_turns (user_id, project_id, topic_id, role, content)
            SELECT %s, p.id, %s, %s, %s
            FROM projects p WHERE p.user_id = %s AND p.id = %s
            RETURNING id
            """,
            (user_id, topic_id, role, content, user_id, project_id),
        )
        return await rows.fetchone() is not None


async def read_canvas(user_id: str, project_id: int, topic_id: str) -> dict | None:
    async with database() as conn:
        rows = await conn.execute(
            """
            SELECT doc, version FROM tutor_canvases
            WHERE user_id = %s AND project_id = %s AND topic_id = %s
            """,
            (user_id, project_id, topic_id),
        )
        row = await rows.fetchone()
        if row is None:
            return None
        doc, version = row
        return {**(doc or {}), "version": version}


async def write_canvas(user_id: str, project_id: int, topic_id: str, doc: dict, version: int) -> bool:
    """Save the whole canvas doc at `version`. False when the user has no such project."""
    async with database() as conn:
        rows = await conn.execute(
            """
            INSERT INTO tutor_canvases (user_id, project_id, topic_id, doc, version, updated_at)
            SELECT %s, p.id, %s, %s::jsonb, %s, now()
            FROM projects p WHERE p.user_id = %s AND p.id = %s
            ON CONFLICT (user_id, project_id, topic_id)
            DO UPDATE SET doc = EXCLUDED.doc, version = EXCLUDED.version, updated_at = now()
            RETURNING version
            """,
            (user_id, topic_id, json.dumps(doc), version, user_id, project_id),
        )
        return await rows.fetchone() is not None


async def mutate_canvas(user_id: str, project_id: int, topic_id: str, mutate) -> dict | None:
    """Load, mutate and save a canvas under a row lock so concurrent edits do not clobber each other.

    `mutate(doc, version)` returns `(doc, version, changed)`. Returns the stored doc with its version,
    or None when the user has no such project.
    """
    async with database() as conn:
        async with conn.transaction():
            await conn.execute(
                """
                INSERT INTO tutor_canvases (user_id, project_id, topic_id, doc, version)
                SELECT %s, p.id, %s, '{}'::jsonb, 0
                FROM projects p WHERE p.user_id = %s AND p.id = %s
                ON CONFLICT (user_id, project_id, topic_id) DO NOTHING
                """,
                (user_id, topic_id, user_id, project_id),
            )
            rows = await conn.execute(
                """
                SELECT doc, version FROM tutor_canvases
                WHERE user_id = %s AND project_id = %s AND topic_id = %s
                FOR UPDATE
                """,
                (user_id, project_id, topic_id),
            )
            row = await rows.fetchone()
            if row is None:
                return None
            doc = dict(row[0] or {})
            version = int(row[1])
            new_doc, new_version, changed = mutate(doc, version)
            if not changed:
                return {**new_doc, "version": new_version}
            rows = await conn.execute(
                """
                INSERT INTO tutor_canvases (user_id, project_id, topic_id, doc, version, updated_at)
                SELECT %s, p.id, %s, %s::jsonb, %s, now()
                FROM projects p WHERE p.user_id = %s AND p.id = %s
                ON CONFLICT (user_id, project_id, topic_id)
                DO UPDATE SET doc = EXCLUDED.doc, version = EXCLUDED.version, updated_at = now()
                RETURNING version
                """,
                (user_id, topic_id, json.dumps(new_doc), new_version, user_id, project_id),
            )
            if await rows.fetchone() is None:
                return None
            return {**new_doc, "version": new_version}


async def remove_tutor_turn(user_id: str, project_id: int, topic_id: str, content: str) -> None:
    """Drop the newest user turn matching `content`, used when a reply failed before landing."""
    async with database() as conn:
        await conn.execute(
            """
            DELETE FROM tutor_turns
            WHERE id = (
                SELECT id FROM tutor_turns
                WHERE user_id = %s AND project_id = %s AND topic_id = %s
                  AND role = 'user' AND content = %s
                ORDER BY id DESC LIMIT 1
            )
            """,
            (user_id, project_id, topic_id, content),
        )


async def add_check_attempt(
    user_id: str,
    project_id: int,
    topic_id: str,
    section: int,
    question: int,
    prompt: str,
    choice: int,
    correct: bool,
    confidence: str,
    source: str = "lesson",
) -> None:
    async with database() as conn:
        await conn.execute(
            """
            INSERT INTO check_attempts
                (user_id, project_id, topic_id, section, question, prompt, choice, correct, confidence, source)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
            """,
            (user_id, project_id, topic_id, section, question, prompt, choice, correct, confidence, source),
        )


async def add_ask_event(
    user_id: str,
    project_id: int,
    topic_id: str,
    section: int,
    card: str,
    prose: str | None,
    question: str,
) -> None:
    async with database() as conn:
        await conn.execute(
            """
            INSERT INTO ask_events (user_id, project_id, topic_id, section, card, prose, question)
            VALUES (%s, %s, %s, %s, %s, %s, %s)
            """,
            (user_id, project_id, topic_id, section, card, prose, question),
        )


async def add_teach_back_attempt(
    user_id: str,
    project_id: int,
    topic_id: str,
    section: int,
    text: str,
    score: int,
    ideas: list[dict],
    follow_up: str | None,
    peeked: bool,
    source: str = "lesson",
) -> None:
    async with database() as conn:
        await conn.execute(
            """
            INSERT INTO teach_back_attempts
                (user_id, project_id, topic_id, section, text, score, ideas, follow_up, peeked, source)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
            """,
            (user_id, project_id, topic_id, section, text, score, Jsonb(ideas), follow_up, peeked, source),
        )


async def write_lesson(
    user_id: str, project_id: int, topic_id: str, lesson: dict, overwrite: bool = False
) -> dict | None:
    """The lesson now stored for the topic, which is an earlier one unless overwrite is set.

    None when the user has no such project. overwrite=True must also clear `graphs - topic`.
    """
    async with database() as conn:
        rows = await conn.execute(
            """
            UPDATE projects
            SET lessons = CASE
                WHEN %(overwrite)s OR NOT lessons ? %(topic)s::text
                THEN jsonb_set(lessons, ARRAY[%(topic)s::text], %(lesson)s)
                ELSE lessons
            END
            WHERE user_id = %(user)s AND id = %(project)s
            RETURNING lessons -> %(topic)s::text
            """,
            {
                "overwrite": overwrite,
                "topic": topic_id,
                "lesson": Jsonb(lesson),
                "user": user_id,
                "project": project_id,
            },
        )
        row = await rows.fetchone()
        return row and row[0]


async def cache_preparation(
    user_id: str, project_id: int, topic_id: str, section: int, original: dict, prepared: dict
) -> None:
    async with database() as conn:
        await conn.execute(
            """
            UPDATE projects
            SET lessons = jsonb_set(lessons, ARRAY[%(topic)s::text, 'preparations'],
                COALESCE(lessons -> %(topic)s::text -> 'preparations', '{}'::jsonb) || %(entry)s)
            WHERE user_id = %(user)s AND id = %(project)s
              AND (lessons -> %(topic)s::text) - 'preparations' = %(original)s
              AND lessons -> %(topic)s::text -> 'preparations' -> %(section)s::text IS NULL
            """,
            {
                "user": user_id, "project": project_id, "topic": topic_id, "section": str(section),
                "original": Jsonb({k: v for k, v in original.items() if k != "preparations"}),
                "entry": Jsonb({str(section): prepared}),
            },
        )


async def read_graph(user_id: str, project_id: int, topic_id: str) -> dict | None:
    async with database() as conn:
        rows = await conn.execute(
            "SELECT graphs -> %s::text FROM projects WHERE user_id = %s AND id = %s",
            (topic_id, user_id, project_id),
        )
        row = await rows.fetchone()
        return row and row[0]


async def write_graph(user_id: str, project_id: int, topic_id: str, graph: dict) -> dict | None:
    """The graph now stored for the topic, which is an earlier one if present.

    None when the user has no such project.
    """
    async with database() as conn:
        rows = await conn.execute(
            """
            UPDATE projects
            SET graphs = CASE
                WHEN NOT graphs ? %(topic)s::text
                THEN jsonb_set(graphs, ARRAY[%(topic)s::text], %(graph)s)
                ELSE graphs
            END
            WHERE user_id = %(user)s AND id = %(project)s
            RETURNING graphs -> %(topic)s::text
            """,
            {
                "topic": topic_id,
                "graph": Jsonb(graph),
                "user": user_id,
                "project": project_id,
            },
        )
        row = await rows.fetchone()
        return row and row[0]


async def read_note(user_id: str, project_id: int, topic_id: str) -> list[dict] | None:
    async with database() as conn:
        rows = await conn.execute(
            "SELECT notes -> %s::text FROM projects WHERE user_id = %s AND id = %s",
            (topic_id, user_id, project_id),
        )
        row = await rows.fetchone()
        return row and row[0]


async def read_notes(user_id: str, project_id: int) -> dict[str, list[dict]] | None:
    async with database() as conn:
        rows = await conn.execute(
            "SELECT notes FROM projects WHERE user_id = %s AND id = %s",
            (user_id, project_id),
        )
        row = await rows.fetchone()
        return row and row[0]


async def read_project_note(user_id: str, project_id: int) -> dict | None:
    async with database() as conn:
        rows = await conn.execute(
            "SELECT note, notes, roadmap FROM projects WHERE user_id = %s AND id = %s",
            (user_id, project_id),
        )
        row = await rows.fetchone()
        if row is None:
            return None
        return {"blocks": row[0] or [], "legacy": row[1] or {}, "topics": row[2] or []}


async def write_project_note(
    user_id: str, project_id: int, blocks: list[dict]
) -> list[dict] | None:
    async with database() as conn:
        rows = await conn.execute(
            """
            UPDATE projects
            SET note = %(blocks)s
            WHERE user_id = %(user)s AND id = %(project)s
            RETURNING note
            """,
            {"blocks": Jsonb(blocks), "user": user_id, "project": project_id},
        )
        row = await rows.fetchone()
        return row and row[0]


async def write_note(
    user_id: str, project_id: int, topic_id: str, blocks: list[dict]
) -> list[dict] | None:
    """The note now stored for the topic, or None when the user has no such project."""
    async with database() as conn:
        rows = await conn.execute(
            """
            UPDATE projects
            SET notes = jsonb_set(notes, ARRAY[%(topic)s::text], %(blocks)s)
            WHERE user_id = %(user)s AND id = %(project)s
            RETURNING notes -> %(topic)s::text
            """,
            {
                "topic": topic_id,
                "blocks": Jsonb(blocks),
                "user": user_id,
                "project": project_id,
            },
        )
        row = await rows.fetchone()
        return row and row[0]


def messages_from_turns(turns) -> list[dict]:
    messages = []
    for prompt, reply, attachments in turns:
        messages.append({"role": "user", "content": prompt, "attachments": attachments})
        if reply is not None:
            messages.append({"role": "assistant", "content": reply, "attachments": []})
    return messages


async def start_turn(user_id: str, prompt: str, attachments: list[dict]) -> tuple[int, list[dict]]:
    async with database() as conn:
        rows = await conn.execute(
            """
            WITH inserted AS (
                INSERT INTO chat_turns (user_id, prompt, attachments)
                VALUES (%s, %s, %s)
                RETURNING id
            )
            SELECT inserted.id, turns.prompt, turns.reply, turns.attachments
            FROM inserted
            LEFT JOIN chat_turns AS turns
              ON turns.user_id = %s AND turns.id < inserted.id AND turns.reply IS NOT NULL
            ORDER BY turns.id
            """,
            (user_id, prompt, Jsonb(attachments), user_id),
        )
        records = await rows.fetchall()
    turn_id = records[0][0]
    messages = messages_from_turns(
        [record[1:] for record in records if record[1] is not None]
    )
    messages.append({"role": "user", "content": prompt, "attachments": attachments})
    return turn_id, messages


async def finish_turn(user_id: str, turn_id: int, reply: str) -> list[dict]:
    async with database() as conn:
        rows = await conn.execute(
            """
            WITH updated AS (
                UPDATE chat_turns SET reply = %s
                WHERE user_id = %s AND id = %s
                RETURNING id, prompt, reply, attachments
            )
            SELECT prompt, reply, attachments FROM (
                SELECT id, prompt, reply, attachments FROM updated
                UNION ALL
                SELECT id, prompt, reply, attachments FROM chat_turns
                WHERE user_id = %s AND id <> %s
            ) AS turns
            ORDER BY id
            """,
            (reply, user_id, turn_id, user_id, turn_id),
        )
        return messages_from_turns(await rows.fetchall())



GENERAL_HISTORY_LIMIT = 100
GENERAL_CONTEXT_TURNS = 20
KB_LIMIT = 1000
GRAPH_LIMIT = 500
KNOWLEDGE_KINDS = ("fact", "concept", "note", "topic")


def _thread(row) -> dict:
    return {
        "id": row[0],
        "title": row[1],
        "created_at": row[2].isoformat(),
        "updated_at": row[3].isoformat(),
    }


async def list_chats(user_id: str) -> list[dict]:
    async with database() as conn:
        rows = await conn.execute(
            """
            SELECT id, title, created_at, updated_at FROM chat_threads
            WHERE user_id = %s ORDER BY updated_at DESC, id DESC
            """,
            (user_id,),
        )
        return [_thread(row) for row in await rows.fetchall()]


async def create_chat(user_id: str) -> dict:
    async with database() as conn:
        rows = await conn.execute(
            """
            INSERT INTO chat_threads (user_id) VALUES (%s)
            RETURNING id, title, created_at, updated_at
            """,
            (user_id,),
        )
        return _thread(await rows.fetchone())


async def chat_thread(user_id: str, chat_id: int) -> dict | None:
    async with database() as conn:
        rows = await conn.execute(
            """
            SELECT id, title, created_at, updated_at FROM chat_threads
            WHERE user_id = %s AND id = %s
            """,
            (user_id, chat_id),
        )
        row = await rows.fetchone()
        if row is None:
            return None
        messages = await conn.execute(
            """
            SELECT prompt, reply,
              COALESCE((
                SELECT jsonb_agg(jsonb_build_object('name', a->>'name', 'content', ''))
                FROM jsonb_array_elements(attachments) AS a
              ), '[]'::jsonb)
            FROM (
                SELECT id, prompt, reply, attachments
                FROM general_chat_turns
                WHERE user_id = %s AND thread_id = %s
                ORDER BY id DESC
                LIMIT %s
            ) AS recent
            ORDER BY id
            """,
            (user_id, chat_id, GENERAL_HISTORY_LIMIT),
        )
        thread = _thread(row)
        thread["messages"] = messages_from_turns(await messages.fetchall())
        return thread


async def rename_chat(
    user_id: str, chat_id: int, title: str, only_if_default: bool = False
) -> dict | None:
    async with database() as conn:
        rows = await conn.execute(
            """
            UPDATE chat_threads SET title = %s, updated_at = now()
            WHERE user_id = %s AND id = %s AND (NOT %s OR title = 'New chat')
            RETURNING id, title, created_at, updated_at
            """,
            (title, user_id, chat_id, only_if_default),
        )
        row = await rows.fetchone()
        return row and _thread(row)


async def delete_chat(user_id: str, chat_id: int) -> bool:
    async with database() as conn:
        rows = await conn.execute(
            "DELETE FROM chat_threads WHERE user_id = %s AND id = %s RETURNING id",
            (user_id, chat_id),
        )
        return await rows.fetchone() is not None


async def start_chat_turn(
    user_id: str, chat_id: int, prompt: str, attachments: list[dict]
) -> tuple[int, list[dict]] | None:
    async with database() as conn, conn.transaction():
        owned = await conn.execute(
            "SELECT 1 FROM chat_threads WHERE user_id = %s AND id = %s FOR UPDATE",
            (user_id, chat_id),
        )
        if await owned.fetchone() is None:
            return None
        inserted = await conn.execute(
            """
            INSERT INTO general_chat_turns (user_id, thread_id, prompt, attachments)
            VALUES (%s, %s, %s, %s) RETURNING id
            """,
            (user_id, chat_id, prompt, Jsonb(attachments)),
        )
        turn_id, = await inserted.fetchone()
        await conn.execute(
            "UPDATE chat_threads SET updated_at = now() WHERE user_id = %s AND id = %s",
            (user_id, chat_id),
        )
        rows = await conn.execute(
            """
            SELECT prompt, reply, '[]'::jsonb FROM (
                SELECT id, prompt, reply
                FROM general_chat_turns
                WHERE user_id = %s AND thread_id = %s AND id < %s AND reply IS NOT NULL
                ORDER BY id DESC
                LIMIT %s
            ) AS recent
            ORDER BY id
            """,
            (user_id, chat_id, turn_id, GENERAL_CONTEXT_TURNS),
        )
        messages = messages_from_turns(await rows.fetchall())
    messages.append({"role": "user", "content": prompt, "attachments": attachments})
    return turn_id, messages


async def finish_chat_turn(user_id: str, chat_id: int, turn_id: int, reply: str) -> None:
    async with database() as conn, conn.transaction():
        await conn.execute(
            """
            UPDATE general_chat_turns SET reply = %s
            WHERE user_id = %s AND thread_id = %s AND id = %s
            """,
            (reply, user_id, chat_id, turn_id),
        )
        await conn.execute(
            "UPDATE chat_threads SET updated_at = now() WHERE user_id = %s AND id = %s",
            (user_id, chat_id),
        )


ENTRY_COLUMNS = "id, kind, text, summary, source_type, source_id, source_label, created_at"


def _entry(row) -> dict:
    return {
        "id": row[0],
        "kind": row[1],
        "text": row[2],
        "summary": row[3],
        "source_type": row[4],
        "source_id": row[5],
        "source_label": row[6],
        "created_at": row[7].isoformat(),
    }


async def knowledge_entries(user_id: str, limit: int = 200) -> list[dict]:
    async with database() as conn:
        rows = await conn.execute(
            f"""
            SELECT {ENTRY_COLUMNS} FROM knowledge_entries
            WHERE user_id = %s ORDER BY created_at DESC, id DESC LIMIT %s
            """,
            (user_id, limit),
        )
        return [_entry(row) for row in await rows.fetchall()]


async def search_knowledge(user_id: str, query: str, limit: int = 8) -> list[dict]:
    query = _collapse(query)
    if not query:
        return []
    async with database() as conn:
        rows = await conn.execute(
            f"""
            SELECT {ENTRY_COLUMNS} FROM knowledge_entries
            WHERE user_id = %s
              AND to_tsvector('english', text || ' ' || summary) @@ plainto_tsquery('english', %s)
            ORDER BY ts_rank(
                to_tsvector('english', text || ' ' || summary),
                plainto_tsquery('english', %s)
            ) DESC, id DESC
            LIMIT %s
            """,
            (user_id, query, query, limit),
        )
        return [_entry(row) for row in await rows.fetchall()]


async def save_knowledge(
    user_id: str,
    kind: str,
    text: str,
    summary: str = "",
    source_type: str = "chat",
    source_id: str = "",
    source_label: str = "",
) -> dict | None:
    if kind not in KNOWLEDGE_KINDS:
        raise ValueError(f"Unknown knowledge kind: {kind}")
    text = _collapse(text)
    summary = _collapse(summary)
    async with database() as conn, conn.transaction():
        await conn.execute(
            "SELECT pg_advisory_xact_lock(hashtext('knowledge:' || %s))", (user_id,)
        )
        existing = await conn.execute(
            f"""
            SELECT {ENTRY_COLUMNS} FROM knowledge_entries
            WHERE user_id = %s AND lower(btrim(text)) = lower(btrim(%s))
            LIMIT 1
            """,
            (user_id, text),
        )
        row = await existing.fetchone()
        if row is not None:
            updated_summary = summary if not row[3] and summary else row[3]
            legacy = row[4] == "legacy"
            updated = await conn.execute(
                f"""
                UPDATE knowledge_entries
                SET summary = %s, source_type = %s, source_id = %s, source_label = %s,
                    updated_at = now()
                WHERE id = %s RETURNING {ENTRY_COLUMNS}
                """,
                (
                    updated_summary,
                    source_type if legacy else row[4],
                    source_id if legacy else row[5],
                    source_label if legacy else row[6],
                    row[0],
                ),
            )
            entry = _entry(await updated.fetchone())
            entry["created"] = False
            return entry
        count_rows = await conn.execute(
            "SELECT count(*) FROM knowledge_entries WHERE user_id = %s", (user_id,)
        )
        (count,) = await count_rows.fetchone()
        if count >= KB_LIMIT:
            return None
        inserted = await conn.execute(
            f"""
            INSERT INTO knowledge_entries
                (user_id, kind, text, summary, source_type, source_id, source_label)
            VALUES (%s, %s, %s, %s, %s, %s, %s)
            RETURNING {ENTRY_COLUMNS}
            """,
            (user_id, kind, text, summary, source_type, source_id, source_label),
        )
        entry = _entry(await inserted.fetchone())
        entry["created"] = True
        return entry


async def forget_knowledge(user_id: str, entry_id: int) -> bool:
    async with database() as conn:
        rows = await conn.execute(
            "DELETE FROM knowledge_entries WHERE user_id = %s AND id = %s RETURNING id",
            (user_id, entry_id),
        )
        return await rows.fetchone() is not None


NODE_COLUMNS = "id, title, summary, requires, kind, source_type, source_id, source_label"


def _node(row) -> dict:
    return {
        "id": f"chat:{row[0]}",
        "title": row[1],
        "summary": row[2],
        "requires": row[3],
        "kind": row[4],
        "source_type": row[5],
        "source_id": row[6],
        "source_label": row[7],
    }


async def graph_nodes(user_id: str) -> list[dict]:
    async with database() as conn:
        rows = await conn.execute(
            f"SELECT {NODE_COLUMNS} FROM mastery_nodes WHERE user_id = %s ORDER BY id",
            (user_id,),
        )
        return [_node(row) for row in await rows.fetchall()]


async def add_graph_node(
    user_id: str,
    title: str,
    summary: str = "",
    requires: list[str] | None = None,
    kind: str = "topic",
    source_type: str = "chat",
    source_id: str = "",
    source_label: str = "",
) -> dict | None:
    title = _collapse(title)[:120]
    summary = (summary or "")[:300]
    async with database() as conn, conn.transaction():
        await conn.execute(
            "SELECT pg_advisory_xact_lock(hashtext('graph:' || %s))", (user_id,)
        )
        existing = await conn.execute(
            f"""
            SELECT {NODE_COLUMNS} FROM mastery_nodes
            WHERE user_id = %s AND lower(btrim(title)) = lower(btrim(%s))
            """,
            (user_id, title),
        )
        row = await existing.fetchone()
        if row is not None:
            merged = _merge_requires(row[3], requires or [], f"chat:{row[0]}")
            updated = await conn.execute(
                f"""
                UPDATE mastery_nodes SET requires = %s, summary = %s, updated_at = now()
                WHERE id = %s RETURNING {NODE_COLUMNS}
                """,
                (Jsonb(merged), row[2] or summary, row[0]),
            )
            return _node(await updated.fetchone())
        count_rows = await conn.execute(
            "SELECT count(*) FROM mastery_nodes WHERE user_id = %s", (user_id,)
        )
        (count,) = await count_rows.fetchone()
        if count >= GRAPH_LIMIT:
            return None
        inserted = await conn.execute(
            f"""
            INSERT INTO mastery_nodes
                (user_id, title, summary, requires, kind, source_type, source_id, source_label)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
            RETURNING {NODE_COLUMNS}
            """,
            (
                user_id,
                title,
                summary,
                Jsonb(_merge_requires([], requires or [])),
                kind,
                source_type,
                source_id,
                source_label,
            ),
        )
        return _node(await inserted.fetchone())


async def delete_graph_node(user_id: str, node_id: int) -> bool:
    ref = f"chat:{node_id}"
    async with database() as conn, conn.transaction():
        rows = await conn.execute(
            "DELETE FROM mastery_nodes WHERE user_id = %s AND id = %s RETURNING id",
            (user_id, node_id),
        )
        if await rows.fetchone() is None:
            return False
        await conn.execute(
            "UPDATE mastery_nodes SET requires = requires - %s::text WHERE user_id = %s AND requires ? %s::text",
            (ref, user_id, ref),
        )
        return True


async def on_project_created(
    user_id: str,
    project_id: int,
    title: str,
    goal: str,
    roadmap: list[dict],
    diagnostic: dict,
) -> None:
    if _collapse(goal):
        await save_knowledge(
            user_id,
            "topic",
            goal,
            source_type="project",
            source_id=str(project_id),
            source_label=title,
        )
    for strand in (diagnostic or {}).get("strands", []) or []:
        name = strand.get("strand")
        if not name:
            continue
        await save_knowledge(
            user_id,
            "concept",
            name,
            strand.get("assessment", ""),
            source_type="project",
            source_id=str(project_id),
            source_label=title,
        )
    nodes = await graph_nodes(user_id)
    node_ids = {
        node["source_id"]: node["id"]
        for node in nodes
        if node["source_type"] == "project"
    }
    topics_by_id = {topic.get("id"): topic for topic in roadmap or []}
    visiting: set = set()

    async def ensure(topic):
        topic_id = topic.get("id")
        topic_title = _collapse(topic.get("title"))
        if topic_id is None or not topic_title:
            return None
        source_id = f"{project_id}:{topic_id}"
        if topic_id in visiting:
            return None
        visiting.add(topic_id)
        requires = []
        for req_id in topic.get("requires") or []:
            req_topic = topics_by_id.get(req_id)
            if req_topic is None or req_topic.get("status") != "done":
                continue
            req_node = await ensure(req_topic)
            if req_node is not None:
                requires.append(req_node)
        node = await add_graph_node(
            user_id,
            title=topic_title,
            summary=_clip(topic.get("body"), 300),
            requires=requires,
            kind="topic",
            source_type="project",
            source_id=source_id,
            source_label=title,
        )
        visiting.discard(topic_id)
        if node is None:
            return None
        node_ids[source_id] = node["id"]
        return node["id"]

    for topic in roadmap or []:
        if topic.get("status") == "done":
            await ensure(topic)


async def on_topic_completed(user_id: str, project_id: int, topic_id: str) -> None:
    async with database() as conn:
        rows = await conn.execute(
            "SELECT title, roadmap FROM projects WHERE user_id = %s AND id = %s",
            (user_id, project_id),
        )
        row = await rows.fetchone()
    if row is None:
        return
    project_title, roadmap = row
    topic = next((item for item in roadmap or [] if item.get("id") == topic_id), None)
    if topic is None:
        return
    title = _collapse(topic.get("title"))
    if not title:
        return
    summary = _clip(topic.get("body"), 300)
    nodes = await graph_nodes(user_id)
    node_ids = {
        node["source_id"]: node["id"]
        for node in nodes
        if node["source_type"] == "project"
    }
    requires = [
        node_ids[f"{project_id}:{req}"]
        for req in topic.get("requires") or []
        if f"{project_id}:{req}" in node_ids
    ]
    await add_graph_node(
        user_id,
        title=title,
        summary=summary,
        requires=requires,
        kind="topic",
        source_type="project",
        source_id=f"{project_id}:{topic_id}",
        source_label=project_title,
    )
    await save_knowledge(
        user_id,
        "topic",
        title,
        summary,
        source_type="project",
        source_id=f"{project_id}:{topic_id}",
        source_label=project_title,
    )


if __name__ == "__main__":
    asyncio.run(migrate())
