import os
from dataclasses import dataclass

import httpx
from langchain_core.tools import tool

SEARCH_URL = "https://api.exa.ai/search"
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
        highlights = item.get("highlights")
        if isinstance(highlights, list):
            snippet = " ".join(str(piece) for piece in highlights if isinstance(piece, str))
        else:
            snippet = ""
        if not snippet and isinstance(item.get("text"), str):
            snippet = item["text"]
        snippet = " ".join(snippet.split())[:SNIPPET_CHARS]
        parsed.append(SearchResult(title=title, url=url, snippet=snippet))
    return parsed


def format_results(results: list[SearchResult]) -> str:
    if not results:
        return "No web results found."
    return "\n\n".join(
        f"[{index}] {result.title}\n{result.url}\n{result.snippet}"
        for index, result in enumerate(results, start=1)
    )


async def exa_search(query: str, limit: int = SEARCH_LIMIT) -> list[SearchResult]:
    api_key = os.getenv("EXA_API_KEY")
    if not api_key:
        raise ValueError("EXA_API_KEY is not set")
    async with httpx.AsyncClient(timeout=20) as client:
        response = await client.post(
            SEARCH_URL,
            json={"query": query, "type": "lite", "numResults": limit, "contents": {"highlights": True}},
            headers={"x-api-key": api_key, "Content-Type": "application/json"},
        )
        response.raise_for_status()
        return parse_results(response.json())


@tool
async def web_search(query: str) -> str:
    """Search the web for current information. Returns the top results with titles, URLs, and snippets."""
    try:
        results = await exa_search(query)
    except (httpx.HTTPError, ValueError):
        return "Web search is unavailable right now. Answer from what you know and say so."
    return format_results(results)


if __name__ == "__main__":
    payload = {
        "results": [
            {"url": "https://example.com", "title": "Example", "highlights": ["A normal result."]},
            {"url": "https://example.org", "title": "Org", "highlights": ["one\n  two"]},
            {"url": "https://no-title.test", "text": "No title here."},
            {"title": "Missing url", "text": "Should be skipped."},
        ]
    }
    results = parse_results(payload)
    assert len(results) == 3
    assert results[0].snippet == "A normal result."
    assert results[1].snippet == "one two"
    assert results[2].title == "https://no-title.test"
    assert results[2].snippet == "No title here."
    formatted = format_results(results)
    assert "https://example.com" in formatted
    assert parse_results({"results": None}) == []
    assert format_results([]) == "No web results found."
    print("ok")
