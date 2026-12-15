"""Minimal LangGraph agent: model node <-> tool node loop.

Extend by adding tools to TOOLS and editing SYSTEM_PROMPT.
"""

import os
from functools import lru_cache
from typing import Annotated, TypedDict

from langchain_core.tools import tool
from langchain_openai import ChatOpenAI
from langgraph.graph import END, START, StateGraph
from langgraph.graph.message import add_messages
from langgraph.prebuilt import ToolNode
from pydantic import SecretStr

BASE_URL = "https://api.fireworks.ai/inference/v1"
MODEL = os.getenv("FIREWORKS_MODEL", "accounts/fireworks/routers/deepseek-v4p1-flash-1214-ultrafast")

SYSTEM_PROMPT = (
    "You are a helpful assistant. Use the provided tools when they help, "
    "otherwise answer directly and concisely."
)


@tool
def word_count(text: str) -> int:
    """Count the words in a piece of text."""
    return len(text.split())


TOOLS = [word_count]


class State(TypedDict):
    messages: Annotated[list, add_messages]


def _text(content) -> str:
    """Flatten message content blocks into plain text."""
    if isinstance(content, str):
        return content
    return "".join(
        block.get("text", "") if isinstance(block, dict) else str(block)
        for block in content
    )


def build_graph():
    # ponytail: placeholder key keeps the keyless wiring self-check constructible
    llm = ChatOpenAI(
        model=MODEL,
        base_url=BASE_URL,
        api_key=SecretStr(os.getenv("FIREWORKS_API_KEY") or "not-set"),
    ).bind_tools(TOOLS)

    def call_model(state: State):
        messages = [("system", SYSTEM_PROMPT), *state["messages"]]
        return {"messages": [llm.invoke(messages)]}

    def route(state: State):
        last = state["messages"][-1]
        return "tools" if getattr(last, "tool_calls", None) else END

    graph = StateGraph(State)
    graph.add_node("model", call_model)
    graph.add_node("tools", ToolNode(TOOLS))
    graph.add_edge(START, "model")
    graph.add_conditional_edges("model", route, {"tools": "tools", END: END})
    graph.add_edge("tools", "model")
    return graph.compile()


@lru_cache(maxsize=1)
def get_graph():
    return build_graph()


async def run_agent(messages: list[dict]) -> str:
    """Run the agent on a list of {"role", "content"} dicts, return final text."""
    result = await get_graph().ainvoke({"messages": messages})
    return _text(result["messages"][-1].content)


if __name__ == "__main__":
    # Self-check: no API key needed, exercises the graph wiring.
    g = build_graph()
    assert {"model", "tools"} <= set(g.get_graph().nodes)
    assert _text("hi") == "hi"
    assert _text([{"type": "text", "text": "a"}, {"type": "text", "text": "b"}]) == "ab"
    print("ok")
