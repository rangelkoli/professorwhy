import asyncio
from datetime import datetime, timezone

from app import db


def test_build_knowledge_graph_maps_sources_and_edges():
    mastery = [
        {
            "id": "chat:1",
            "title": "Prerequisites",
            "summary": "",
            "requires": [],
            "kind": "topic",
            "source_type": "chat",
            "source_id": "5",
            "source_label": "",
        },
        {
            "id": "chat:7",
            "title": "Limits",
            "summary": "Where it breaks",
            "requires": ["chat:1", "chat:1", "chat:99"],
            "kind": "topic",
            "source_type": "project",
            "source_id": "2:t1",
            "source_label": "Course",
        },
    ]
    projects = [
        {
            "id": 2,
            "title": "Calculus",
            "roadmap": [{"id": "t1", "title": "Limits"}],
            "graphs": {
                "t1": {
                    "ideas": [
                        {"id": "a", "kind": "concept", "label": "Limit", "summary": "Approach value"},
                        {"id": "b", "kind": "misconception", "label": "Equals", "summary": "Bad"},
                    ],
                    "links": [{"from": "a", "to": "b", "relation": "contrasts with"}],
                }
            },
        }
    ]
    entries = [
        {
            "id": 9,
            "kind": "note",
            "text": "x" * 150,
            "summary": "",
            "source_type": "note",
            "source_id": "2:t1",
            "source_label": "Calculus",
        },
        {
            "id": 10,
            "kind": "fact",
            "text": "Chat fact",
            "summary": "Sum",
            "source_type": "chat",
            "source_id": "5",
            "source_label": "Chat",
        },
    ]

    graph = db.build_knowledge_graph(mastery, projects, entries)
    nodes = {node["id"]: node for node in graph["nodes"]}

    assert nodes["mastery:1"]["label"] == "Prerequisites"
    assert nodes["mastery:1"]["statement"] == "Prerequisites"
    assert nodes["mastery:1"]["group"] == "Chat"
    assert nodes["mastery:1"]["href"] is None

    assert nodes["mastery:7"]["statement"] == "Where it breaks"
    assert nodes["mastery:7"]["group"] == "Course"
    assert nodes["mastery:7"]["href"] == "/dashboard/projects/2?topic=t1"

    idea = nodes["idea:2:t1:a"]
    assert idea["label"] == "Limit"
    assert idea["statement"] == "Approach value"
    assert idea["kind"] == "concept"
    assert idea["source_type"] == "project"
    assert idea["source_id"] == "2:t1"
    assert idea["source_label"] == "Calculus · Limits"
    assert idea["group"] == "Calculus"
    assert idea["href"] == "/dashboard/projects/2?topic=t1"

    note = nodes["entry:9"]
    assert len(note["label"]) == 100 and note["label"].endswith("…")
    assert note["statement"] == "x" * 150
    assert note["href"] == "/dashboard/notes"
    assert nodes["entry:10"]["href"] is None
    assert nodes["entry:10"]["statement"] == "Sum"
    assert nodes["entry:10"]["group"] == "Chat"

    edges = {(edge["from"], edge["to"], edge["relation"]) for edge in graph["edges"]}
    assert edges == {
        ("mastery:1", "mastery:7", "requires"),
        ("idea:2:t1:a", "idea:2:t1:b", "contrasts with"),
        ("idea:2:t1:a", "mastery:7", "part of"),
        ("idea:2:t1:b", "mastery:7", "part of"),
        ("entry:9", "mastery:7", "part of"),
    }
    assert len(graph["edges"]) == 5


def test_build_knowledge_graph_limit_prioritizes_mastery_and_ideas():
    mastery = [{"id": "chat:1", "title": "M", "requires": [], "source_type": "chat"}]
    projects = [
        {
            "id": 1,
            "title": "P",
            "roadmap": [],
            "graphs": {"t": {"ideas": [{"id": "a", "label": "I", "summary": ""}], "links": []}},
        }
    ]
    entries = [
        {"id": i, "kind": "fact", "text": f"e{i}", "source_type": "chat"} for i in range(10)
    ]
    graph = db.build_knowledge_graph(mastery, projects, entries, limit=4)
    assert [node["id"] for node in graph["nodes"]] == [
        "mastery:1",
        "idea:1:t:a",
        "entry:0",
        "entry:1",
    ]


def test_knowledge_graph_loader_scopes_queries(monkeypatch):
    queries = []

    class Rows:
        def __init__(self, rows):
            self.rows = rows

        async def fetchall(self):
            return self.rows

    class Conn:
        async def execute(self, sql, params=None):
            queries.append((sql, params))
            if "FROM mastery_nodes" in sql:
                return Rows(
                    [(7, "Limits", "Where it breaks", ["chat:1"], "topic", "project", "2:t1", "Course")]
                )
            if "FROM projects" in sql:
                return Rows(
                    [
                        (
                            2,
                            "Calculus",
                            [{"id": "t1", "title": "Limits"}],
                            {"t1": {"ideas": [{"id": "a", "kind": "concept", "label": "Limit", "summary": "Approach value"}], "links": []}},
                        )
                    ]
                )
            if "FROM knowledge_entries" in sql:
                return Rows(
                    [
                        (
                            9,
                            "note",
                            "Remember this",
                            "",
                            "note",
                            "2:t1",
                            "Calculus",
                            datetime.now(timezone.utc),
                        )
                    ]
                )
            raise AssertionError(sql)

    class Database:
        async def __aenter__(self):
            return Conn()

        async def __aexit__(self, *args):
            return False

    monkeypatch.setattr(db, "database", lambda: Database())
    graph = asyncio.run(db.knowledge_graph("user-1"))

    assert queries and all("user_id = %s" in sql for sql, _ in queries)
    assert all(params and params[0] == "user-1" for _, params in queries)
    nodes = {node["id"]: node for node in graph["nodes"]}
    assert nodes["idea:2:t1:a"]["source_label"] == "Calculus · Limits"
    assert ("entry:9", "mastery:7", "part of") in {
        (edge["from"], edge["to"], edge["relation"]) for edge in graph["edges"]
    }


def test_build_knowledge_graph_connects_each_project_into_one_cluster():
    projects = [
        {
            "id": 5,
            "title": "Lists",
            "roadmap": [
                {"id": "s1", "title": "Memory", "requires": []},
                {"id": "s2", "title": "Nodes", "requires": ["s1"]},
                {"id": "s3", "title": "Later", "requires": ["s2"]},
            ],
            "graphs": {
                "s1": {"ideas": [{"id": "a", "label": "Address"}, {"id": "b", "label": "Ref"}], "links": []},
                "s2": {"ideas": [{"id": "a", "label": "Node"}], "links": []},
            },
        }
    ]
    entries = [
        {"id": 1, "kind": "topic", "text": "Teach me lists", "source_type": "project", "source_id": "5"},
        {"id": 2, "kind": "concept", "text": "Pointers", "source_type": "project", "source_id": "5"},
    ]
    graph = db.build_knowledge_graph([], projects, entries)
    ids = {node["id"] for node in graph["nodes"]}
    edges = {(edge["from"], edge["to"], edge["relation"]) for edge in graph["edges"]}

    assert "topic:5:s3" not in ids
    assert edges == {
        ("topic:5:s1", "topic:5:s2", "requires"),
        ("idea:5:s1:a", "topic:5:s1", "part of"),
        ("idea:5:s1:b", "topic:5:s1", "part of"),
        ("idea:5:s2:a", "topic:5:s2", "part of"),
        ("entry:2", "entry:1", "part of"),
        ("topic:5:s1", "entry:1", "part of"),
    }
    linked = {end for edge in edges for end in edge[:2]}
    assert linked == ids
