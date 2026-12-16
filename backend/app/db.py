import asyncio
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
            CREATE TABLE IF NOT EXISTS mastery_nodes (
                id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
                user_id text NOT NULL,
                title text NOT NULL,
                summary text NOT NULL DEFAULT '',
                requires jsonb NOT NULL DEFAULT '[]'::jsonb,
                created_at timestamptz NOT NULL DEFAULT now()
            )
            """)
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
        schema.append("""
            CREATE UNIQUE INDEX IF NOT EXISTS mastery_nodes_user_title_idx
            ON mastery_nodes (user_id, lower(title))
            """)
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
        for table in ("check_attempts", "teach_back_attempts"):
            schema.append(f"""
                ALTER TABLE {table}
                ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'lesson'
                CHECK (source IN ('lesson', 'review'))
                """)
        # No parameters, so psycopg sends the schema as one multi-statement query: one round trip.
        await conn.execute(";".join(schema))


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



MEMORY_LIMIT = 100
MASTERY_LIMIT = 200
GENERAL_HISTORY_LIMIT = 100
GENERAL_CONTEXT_TURNS = 20


async def general_history(user_id: str) -> list[dict]:
    async with database() as conn:
        rows = await conn.execute(
            """
            SELECT prompt, reply,
              COALESCE((
                SELECT jsonb_agg(jsonb_build_object('name', a->>'name', 'content', ''))
                FROM jsonb_array_elements(attachments) AS a
              ), '[]'::jsonb)
            FROM (
                SELECT id, prompt, reply, attachments
                FROM general_chat_turns
                WHERE user_id = %s
                ORDER BY id DESC
                LIMIT %s
            ) AS recent
            ORDER BY id
            """,
            (user_id, GENERAL_HISTORY_LIMIT),
        )
        return messages_from_turns(await rows.fetchall())


async def start_general_turn(
    user_id: str, prompt: str, attachments: list[dict]
) -> tuple[int, list[dict]]:
    async with database() as conn:
        inserted = await conn.execute(
            """
            INSERT INTO general_chat_turns (user_id, prompt, attachments)
            VALUES (%s, %s, %s) RETURNING id
            """,
            (user_id, prompt, Jsonb(attachments)),
        )
        turn_id, = await inserted.fetchone()
        rows = await conn.execute(
            """
            SELECT prompt, reply, '[]'::jsonb FROM (
                SELECT id, prompt, reply
                FROM general_chat_turns
                WHERE user_id = %s AND id < %s AND reply IS NOT NULL
                ORDER BY id DESC
                LIMIT %s
            ) AS recent
            ORDER BY id
            """,
            (user_id, turn_id, GENERAL_CONTEXT_TURNS),
        )
        messages = messages_from_turns(await rows.fetchall())
    messages.append({"role": "user", "content": prompt, "attachments": attachments})
    return turn_id, messages


async def finish_general_turn(user_id: str, turn_id: int, reply: str) -> None:
    async with database() as conn:
        await conn.execute(
            "UPDATE general_chat_turns SET reply = %s WHERE user_id = %s AND id = %s",
            (reply, user_id, turn_id),
        )


async def memories(user_id: str) -> list[dict]:
    async with database() as conn:
        rows = await conn.execute(
            "SELECT id, fact FROM memories WHERE user_id = %s ORDER BY id",
            (user_id,),
        )
        return [{"id": row[0], "fact": row[1]} for row in await rows.fetchall()]


async def remember(user_id: str, fact: str) -> dict | None:
    """The stored memory, or None when the user already holds the limit."""
    async with database() as conn, conn.transaction():
        await conn.execute(
            "SELECT pg_advisory_xact_lock(hashtext('memories:' || %s))", (user_id,)
        )
        rows = await conn.execute(
            "SELECT count(*) FROM memories WHERE user_id = %s", (user_id,)
        )
        (count,) = await rows.fetchone()
        if count >= MEMORY_LIMIT:
            return None
        inserted = await conn.execute(
            "INSERT INTO memories (user_id, fact) VALUES (%s, %s) RETURNING id",
            (user_id, fact),
        )
        memory_id, = await inserted.fetchone()
        return {"id": memory_id, "fact": fact}


async def forget(user_id: str, memory_id: int) -> bool:
    async with database() as conn:
        rows = await conn.execute(
            "DELETE FROM memories WHERE user_id = %s AND id = %s RETURNING id",
            (user_id, memory_id),
        )
        return await rows.fetchone() is not None


async def mastery_nodes(user_id: str) -> list[dict]:
    async with database() as conn:
        rows = await conn.execute(
            "SELECT id, title, summary, requires FROM mastery_nodes WHERE user_id = %s ORDER BY id",
            (user_id,),
        )
        return [_node(row) for row in await rows.fetchall()]


def _node(row) -> dict:
    return {
        "id": f"chat:{row[0]}",
        "title": row[1],
        "summary": row[2],
        "requires": row[3],
    }


async def add_mastery_node(
    user_id: str, title: str, summary: str, requires: list[str]
) -> dict | None:
    """The new or existing node with that title, or None when the user holds the limit."""
    async with database() as conn, conn.transaction():
        await conn.execute(
            "SELECT pg_advisory_xact_lock(hashtext('mastery:' || %s))", (user_id,)
        )
        existing = await conn.execute(
            "SELECT id, title, summary, requires FROM mastery_nodes WHERE user_id = %s AND lower(title) = lower(%s)",
            (user_id, title),
        )
        row = await existing.fetchone()
        if row is not None:
            return _node(row)
        rows = await conn.execute(
            "SELECT count(*) FROM mastery_nodes WHERE user_id = %s", (user_id,)
        )
        (count,) = await rows.fetchone()
        if count >= MASTERY_LIMIT:
            return None
        inserted = await conn.execute(
            """
            INSERT INTO mastery_nodes (user_id, title, summary, requires)
            VALUES (%s, %s, %s, %s) RETURNING id, title, summary, requires
            """,
            (user_id, title, summary, Jsonb(requires)),
        )
        return _node(await inserted.fetchone())


async def delete_mastery_node(user_id: str, node_id: int) -> bool:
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

if __name__ == "__main__":
    asyncio.run(migrate())
