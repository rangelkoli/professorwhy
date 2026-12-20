"""Generate one project library in batches without holding a connection during inference."""

import asyncio
import logging

from psycopg.types.json import Jsonb

from agent import project_art
from app import db

logger = logging.getLogger(__name__)
BATCH_SIZE = 4


async def read(user_id: str, project_id: int):
    async with db.database() as conn:
        rows = await conn.execute(
            """SELECT illustrations, illustration_lease IS NULL OR illustration_lease < now()
               FROM projects WHERE user_id = %s AND id = %s""",
            (user_id, project_id),
        )
        return await rows.fetchone()


async def _claim(user_id: str, project_id: int):
    async with db.database() as conn:
        rows = await conn.execute(
            """UPDATE projects SET illustration_lease = clock_timestamp() + interval '3 minutes'
               WHERE user_id = %s AND id = %s
                 AND illustrations->>'status' IN ('pending', 'failed')
                 AND (illustration_lease IS NULL OR illustration_lease < now())
               RETURNING title, goal, roadmap, illustrations, illustration_lease""",
            (user_id, project_id),
        )
        return await rows.fetchone()


async def _publish(user_id, project_id, lease, library):
    async with db.database() as conn:
        rows = await conn.execute(
            """UPDATE projects SET illustrations = %s,
                   illustration_lease = CASE %s
                       WHEN 'pending' THEN clock_timestamp() + interval '3 minutes'
                       WHEN 'failed' THEN clock_timestamp() + interval '30 minutes'
                       ELSE NULL END
               WHERE user_id = %s AND id = %s AND illustration_lease = %s
               RETURNING illustration_lease""",
            (Jsonb(library), library["status"], user_id, project_id, lease),
        )
        row = await rows.fetchone()
        return row[0] if row else None


async def _draw(title, goal, topics):
    feedback = ""
    for attempt in range(2):
        try:
            async with asyncio.timeout(75):
                return await project_art.project_art_turn(title, goal, topics, feedback)
        except ValueError as exc:
            feedback = str(exc)[:400]
        except Exception as exc:
            logger.warning("Illustration provider failed: %s", type(exc).__name__)
            break
    return None


async def generate(user_id: str, project_id: int):
    try:
        claim = await _claim(user_id, project_id)
        if not claim:
            return
        title, goal, roadmap, library, lease = claim
        missing = [
            {"id": t["id"], "title": t["title"][:180], "body": (t.get("body") or "")[:350]}
            for t in roadmap if t["id"] not in library["topics"]
        ]
        if not missing:
            library["status"] = "ready"
            await _publish(user_id, project_id, lease, library)
            return
        library["status"] = "pending"
        for offset in range(0, len(missing), BATCH_SIZE):
            batch = missing[offset:offset+BATCH_SIZE]
            art = await _draw(title, goal, batch)
            if art:
                library["cover"] = library["cover"] or art["cover"]
                library["topics"].update(art["topics"])
            if not art or offset + BATCH_SIZE >= len(missing):
                library["status"] = "ready" if art else "failed"
            lease = await _publish(user_id, project_id, lease, library)
            if not lease or not art:
                return
    except Exception as exc:
        logger.warning("Project illustration job interrupted: %s", type(exc).__name__)


async def for_video(user_id: str, project_id: int, topic_id: str):
    try:
        async with db.database() as conn:
            rows = await conn.execute(
                """SELECT illustrations->'topics'->%s::text FROM projects
                   WHERE user_id = %s AND id = %s""",
                (topic_id, user_id, project_id),
            )
            row = await rows.fetchone()
            return row and row[0]
    except Exception as exc:
        logger.warning("Topic illustration unavailable: %s", type(exc).__name__)
        return None
