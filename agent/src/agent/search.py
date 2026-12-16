import os
from dataclasses import dataclass

import httpx
from langchain_core.tools import tool

SEARCH_URL = "https://api.perplexity.ai/search"
SEARCH_LIMIT = 5
SNIPPET_CHARS = 400
CONTEXT_URL = "https://api.perplexity.ai/v1/context"
MAX_CONTEXT_CHARS = 8000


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


def format_results(results: list[SearchResult]) -> str:
    if not results:
        return "No web results found."
    return "\n\n".join(
        f"[{index}] {result.title}\n{result.url}\n{result.snippet}"
        for index, result in enumerate(results, start=1)
    )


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


def parse_context(payload: object) -> str:
    results = payload.get("results") if isinstance(payload, dict) else None
    if not isinstance(results, list) or not results:
        return ""
    first = results[0]
    if not isinstance(first, dict):
        return ""
    status = first.get("status")
    if not isinstance(status, dict) or status.get("type") != "ok":
        return ""
    markdown = first.get("markdown")
    if not isinstance(markdown, str):
        return ""
    markdown = markdown.strip()
    if not markdown:
        return ""
    return markdown[:MAX_CONTEXT_CHARS]


async def perplexity_context(url: str) -> str:
    api_key = os.getenv("PERPLEXITY_API_KEY")
    if not api_key:
        raise ValueError("PERPLEXITY_API_KEY is not set")
    async with httpx.AsyncClient(timeout=30) as client:
        response = await client.post(
            CONTEXT_URL,
            json={"urls": [url]},
            headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"},
        )
        response.raise_for_status()
        return parse_context(response.json())


@tool
async def fetch_url(url: str) -> str:
    """Fetch a web page's full Markdown content for reading details beyond search snippets."""
    try:
        text = await perplexity_context(url)
    except (httpx.HTTPError, ValueError):
        return "Page fetch is unavailable right now. Answer from what you know and say so."
    if not text:
        return "Could not fetch that page."
    return text


@tool
async def web_search(query: str) -> str:
    """Search the web for current information. Returns the top results with titles, URLs, and snippets."""
    try:
        results = await perplexity_search(query)
    except (httpx.HTTPError, ValueError):
        return "Web search is unavailable right now. Answer from what you know and say so."
    return format_results(results)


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
    formatted = format_results(results)
    assert "https://example.com" in formatted
    assert parse_results({"results": None}) == []
    assert format_results([]) == "No web results found."
    ok_page = {"results": [{"status": {"type": "ok"}, "markdown": "  # Title\n\nBody.  "}]}
    assert parse_context(ok_page) == "# Title\n\nBody."
    assert parse_context({"results": [{"status": {"type": "error"}, "markdown": "Body."}]}) == ""
    assert parse_context({"results": []}) == ""
    assert parse_context({}) == ""
    assert parse_context("not a dict") == ""
    long_page = {"results": [{"status": {"type": "ok"}, "markdown": "a" * (MAX_CONTEXT_CHARS + 50)}]}
    assert len(parse_context(long_page)) == MAX_CONTEXT_CHARS
    assert parse_context({"results": [{"status": {"type": "ok"}, "markdown": "   "}]}) == ""
    print("ok")
