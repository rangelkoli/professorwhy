"""Seed starter projects for one user.

    python -m app.seed user_abc123

Idempotent: a project is skipped when the user already has one with that title.
"""

import asyncio
import sys

from app import db


def topics(*rows: tuple[str, str, str], done: int = 0, current: int | None = None) -> list[dict]:
    out = []
    for index, (title, body, slug) in enumerate(rows):
        status = "done" if index < done else "current" if index == current else "todo"
        out.append({"id": slug, "title": title, "body": body, "status": status})
    return out


PROJECTS = [
    {
        "title": "Photosynthesis",
        "goal": "Understand how a plant turns light into sugar.",
        "roadmap": topics(
            ("Light in, sugar out", "Plants turn light, water, and carbon dioxide into sugar and oxygen.", "light-in"),
            ("The two stages", "Light reactions make energy carriers; the Calvin cycle spends them.", "stages"),
            ("Light reactions", "Chlorophyll splits water, releases oxygen, and charges ATP and NADPH.", "light-reactions"),
            ("The Calvin cycle", "RuBisCO fixes carbon dioxide into a three-carbon sugar building block.", "calvin"),
            ("Why leaves are green", "Chlorophyll absorbs red and blue light and reflects the green it cannot use.", "green"),
            ("Limits and tradeoffs", "Heat, drought, and low carbon dioxide each throttle the rate of sugar made.", "limits"),
            ("Check yourself", "Trace one carbon atom from the air into a sugar molecule, out loud.", "check"),
        ),
    },
    {
        "title": "Understand DNS",
        "goal": "Know what happens between typing a name and reaching a server.",
        "roadmap": topics(
            ("Names to numbers", "DNS maps a name people can read to an address machines can route to.", "names"),
            ("The resolver", "Your machine asks a resolver, which walks the hierarchy on your behalf.", "resolver"),
            ("Root, TLD, authoritative", "Each level points one step closer until the authoritative server answers.", "hierarchy"),
            ("Caching and TTL", "Every answer carries a lifetime, and every layer along the way stores it.", "caching"),
            ("Records that matter", "A and AAAA give addresses; CNAME aliases; MX and TXT point elsewhere.", "records"),
            ("Where it breaks", "Stale cache, split-horizon views, and slow negative answers for typos.", "breaks"),
            ("Check yourself", "Trace what happens when a cached TTL expires mid-session.", "check"),
            done=1,
            current=3,
        ),
    },
]


async def seed(user_id: str) -> None:
    await db.migrate()
    # ponytail: read-then-insert, so two seeds racing for one user both add; an advisory lock if that matters
    existing = {project["title"] for project in await db.projects(user_id)}
    for project in PROJECTS:
        exists = project["title"] in existing
        if not exists:
            await db.add_project(user_id, project["title"], project["goal"], project["roadmap"], [])
        print(f"{'exists' if exists else 'added'}: {project['title']}")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit("usage: python -m app.seed <clerk_user_id>")
    asyncio.run(seed(sys.argv[1]))
