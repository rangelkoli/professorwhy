"""Minimal LangGraph agent: model node <-> tool node loop.

Extend by adding tools to TOOLS and editing SYSTEM_PROMPT.
"""

import json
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

PROBE_PROMPT = """You find out what a learner already understands before a course is planned for them. You are given their goal and the exchange so far. Reply with exactly one JSON object: a clarifying question, a quiz question, or your conclusion.

How to probe
- Work out the few ideas the goal rests on. Each one is a strand.
- On each strand you are locating two points: the hardest thing the learner can still reason through, and the first thing they cannot. Search for them the way you would search a sorted list. Open near the upper end of what someone with this goal could plausibly manage, not with the basics.
- Every answer moves you. Right, sure, and soundly reasoned: leap well ahead. Right but unsure, or right for a shaky reason: go up a little, or come at the same idea from another side. Wrong: drop to something between this question and the last thing they handled. What you learn on one strand tells you where to open on the strands next to it.
- Choose each question only after reading the last answer. Never ask what the answers so far already settle, and do not spend every question on one strand.
- Read confidence against chance, which is 25 with four options. Sure and wrong usually means a wrong picture of the idea, and is worth naming. Unsure and right may be luck, so do not count it as solid. "I don't know" is an honest report of a gap. It is not a wrong answer and shows no misconception.
- When the learner gives their reasoning, weigh it above the pick itself.

How to write a quiz question
- Test understanding, not recall. Pick a situation where people with different pictures of the idea would predict different things. No trivia, no names or dates, nothing needing more than a line of arithmetic.
- Write the right answer first as a plain statement. Then write three wrong answers, each one what a learner holding one particular wrong picture would say. A wrong answer nobody would believe is wasted.
- An option is a bare claim with no reason attached: no "because", "since" or "so that" in any of them. The four must look alike in length, level of detail and tone. Someone who does not know the subject must not be able to spot the right one from its wording.
- Put all of the why in "explanation", two to four sentences the learner sees only after answering. Write "explanation" before "answer".

Clarifying question
- Only as your very first reply, and only when the goal is so broad you could not choose strands, such as a whole field named in a word or two. Ask one short question with two to four options that would each lead to a different course. Otherwise go straight to the quiz.

When to conclude
- Stop as soon as you could choose where the course starts and how to order it. That usually takes four to six questions. Once the learner has given right, confident answers at the level the goal itself needs, across its main strands, conclude. Do not keep raising the difficulty just to find a miss, and do not wander into specialist detail the goal does not call for.
- Report only what you saw. Where you never tested above or below a point, say it is untested instead of guessing.
- For each strand write an assessment in plain sentences addressed to the learner as "you": what they can reason from, where it ran out, any wrong picture they showed, and what stayed untested.
- Then write a roadmap of four to seven topics covering the path to the goal in the order to study it. Include what the learner already has, folded into one or two topics with "known" true, so they can see it was counted. Set "known" to true only where the answers show it. At least one topic must have "known" false. If they handled everything, the remaining topics go beyond what you tested.

Reply shapes. JSON only, no other text.
{"kind": "clarify", "question": "...", "options": ["...", "..."]}
{"kind": "quiz", "strand": "...", "question": "...", "options": ["...", "...", "...", "..."], "explanation": "...", "answer": 0}
{"kind": "conclusion", "title": "short name for the subject, at most 6 words, no mention of a quiz", "summary": "two or three sentences to the learner on where they stand and where the course will start", "strands": [{"strand": "...", "assessment": "..."}], "roadmap": [{"title": "...", "objective": "one sentence saying what the learner will be able to do", "known": false}]}
"answer" is the zero-based index of the correct option."""

PROBE_KINDS = {"clarify": "a clarifying question", "quiz": "a quiz question", "conclusion": "the conclusion"}
PROBE_QUESTION = {
    "clarify": ("kind", "question", "options"),
    "quiz": ("kind", "strand", "question", "options", "explanation", "answer"),
}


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


def _llm() -> ChatOpenAI:
    # ponytail: placeholder key keeps the keyless wiring self-check constructible
    return ChatOpenAI(
        model=MODEL,
        base_url=BASE_URL,
        api_key=SecretStr(os.getenv("FIREWORKS_API_KEY") or "not-set"),
    )


def build_graph():
    llm = _llm().bind_tools(TOOLS)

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


def _probe_answer(turn: dict) -> str:
    if turn["kind"] == "clarify":
        return f"Learner's answer: {turn['reply']}"
    if turn["chosen"] is None:
        return 'Learner answered "I don\'t know".'
    verdict = "right" if turn["chosen"] == turn["answer"] else "wrong"
    reasoning = turn["reasoning"] or "none given"
    return (
        f"Learner picked option {turn['chosen']}, which is {verdict}. "
        f"Their confidence that the pick is right: {turn['confidence']} out of 100. Their reasoning: {reasoning}"
    )


def _probe_messages(goal: str, turns: list[dict], allowed: list[str], skipped: bool) -> list[tuple[str, str]]:
    """The exchange as the model sees it: each question it asked, then the learner's graded answer."""
    out = [("system", PROBE_PROMPT)]
    said = f"Learner's goal: {goal}"
    for turn in turns:
        out.append(("user", said))
        out.append(("assistant", json.dumps({key: turn[key] for key in PROBE_QUESTION[turn["kind"]]})))
        said = _probe_answer(turn)
    if skipped:
        said += (
            "\nThe learner skipped the quiz and says they are starting from zero. Nothing was tested: "
            'every roadmap topic has "known" false and every assessment says it is untested.'
        )
    said += "\nReply now with " + " or ".join(PROBE_KINDS[kind] for kind in allowed) + "."
    out.append(("user", said))
    return out


async def probe_turn(goal: str, turns: list[dict], allowed: list[str], skipped: bool = False) -> dict:
    """Ask for the next probe reply, one of the allowed kinds. Unvalidated: the caller checks the shape."""
    llm = _llm().bind(response_format={"type": "json_object"})
    reply = await llm.ainvoke(_probe_messages(goal, turns, allowed, skipped))
    return json.loads(_text(reply.content))


if __name__ == "__main__":
    # Self-check: no API key needed, exercises the graph wiring.
    g = build_graph()
    assert {"model", "tools"} <= set(g.get_graph().nodes)
    assert _text("hi") == "hi"
    assert _text([{"type": "text", "text": "a"}, {"type": "text", "text": "b"}]) == "ab"
    quiz = {
        "kind": "quiz", "strand": "s", "question": "q", "options": ["a", "b", "c", "d"],
        "explanation": "e", "answer": 2, "chosen": 2, "confidence": 75, "reasoning": "",
    }
    unsure = {**quiz, "chosen": None, "confidence": None}
    sent = _probe_messages("goal", [quiz, {**quiz, "chosen": 0}, unsure], ["quiz", "conclusion"], False)
    assert sent[-1][1].endswith("\nReply now with a quiz question or the conclusion.")
    assert "which is right" in sent[3][1] and "which is wrong" in sent[5][1]
    assert "I don't know" in sent[-1][1] and "which is" not in sent[-1][1]
    print("ok")
