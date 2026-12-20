import asyncio
import os
from dataclasses import dataclass

import httpx

SEARCH_URL = "https://api.perplexity.ai/search"
SEARCH_LIMIT = 5
SNIPPET_CHARS = 400


@dataclass(frozen=True)
class SearchResult:
    title: str
    url: str
    snippet: str


def parse_results(payload: dict) -> list[SearchResult]:
    results = payload.get("results") if isinstance(payload, dict) else None
    if not isinstance(results, list):
        return []
    parsed = []
    for item in results:
        if not isinstance(item, dict):
            continue
        url = item.get("url")
        if not isinstance(url, str):
            continue
        title = item.get("title")
        if not isinstance(title, str):
            title = url
        snippet = item.get("snippet")
        if not isinstance(snippet, str):
            snippet = ""
        snippet = " ".join(snippet.split())[:SNIPPET_CHARS]
        parsed.append(SearchResult(title=title, url=url, snippet=snippet))
    return parsed


async def perplexity_search(query: str, limit: int = SEARCH_LIMIT) -> list[SearchResult]:
    api_key = os.getenv("PERPLEXITY_API_KEY")
    if not api_key:
        raise ValueError("PERPLEXITY_API_KEY is not set")
    async with httpx.AsyncClient(timeout=20) as client:
        response = await client.post(
            SEARCH_URL,
            json={"query": query, "max_results": limit},
            headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"},
        )
        response.raise_for_status()
        return parse_results(response.json())


MAX_TOPIC_SOURCES = 3
SOURCE_TIMEOUT = 8


async def topic_sources(subject: str, titles: list[str]) -> list[list[dict]]:
    """Up to MAX_TOPIC_SOURCES {title, url} results per topic title, searched in parallel.
    Unvalidated: the backend checks the shape. A failed search yields an empty list."""
    async def one(title: str) -> list[dict]:
        try:
            results = await asyncio.wait_for(
                perplexity_search(f"{title} {subject}", limit=MAX_TOPIC_SOURCES),
                SOURCE_TIMEOUT,
            )
        except (httpx.HTTPError, ValueError, TimeoutError):
            return []
        return [
            {"title": (result.title.strip() or result.url)[:200], "url": result.url}
            for result in results[:MAX_TOPIC_SOURCES]
        ]

    return list(await asyncio.gather(*(one(title) for title in titles)))


if __name__ == "__main__":
    payload = {
        "results": [
            {"url": "https://example.com", "title": "Example", "snippet": "A normal result."},
            {"url": "https://example.org", "title": "Org", "snippet": "one\n  two"},
            {"url": "https://no-title.test", "snippet": "No title here."},
            {"title": "Missing url", "snippet": "Should be skipped."},
        ]
    }
    results = parse_results(payload)
    assert len(results) == 3
    assert results[0].snippet == "A normal result."
    assert results[1].snippet == "one two"
    assert results[2].title == "https://no-title.test"
    assert results[2].snippet == "No title here."
    assert parse_results({"results": None}) == []

    calls = []
    original = perplexity_search

    async def fake_search(query, limit=SEARCH_LIMIT):
        calls.append((query, limit))
        if query.startswith("Blank"):
            return [SearchResult(title="", url="https://blank.test", snippet="")]
        if query.startswith("Long"):
            return [SearchResult(title="x" * 250, url="https://long.test", snippet="")]
        if query.startswith("Value"):
            raise ValueError("PERPLEXITY_API_KEY is not set")
        if query.startswith("Connect"):
            raise httpx.ConnectError("no route")
        return [
            SearchResult(title=f"{query} {i}", url=f"https://e.test/{i}", snippet="")
            for i in range(5)
        ]

    perplexity_search = fake_search
    try:
        titles = ["Good", "Long", "Blank", "Value", "Connect"]
        found = asyncio.run(topic_sources("Subject", titles))
        assert len(found) == len(titles)
        assert len(found[0]) == MAX_TOPIC_SOURCES
        assert found[0][0] == {"title": "Good Subject 0", "url": "https://e.test/0"}
        assert len(found[1]) == 1 and len(found[1][0]["title"]) == 200
        assert found[2] == [{"title": "https://blank.test", "url": "https://blank.test"}]
        assert found[3] == []
        assert found[4] == []
        assert calls[0] == ("Good Subject", MAX_TOPIC_SOURCES)
        assert calls[1] == ("Long Subject", MAX_TOPIC_SOURCES)
    finally:
        perplexity_search = original
    print("ok")
