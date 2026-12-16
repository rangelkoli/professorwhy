# Live speed telemetry for lesson streams

## Intent

Show live time-to-first-token (TTFT) and tokens per second while a lesson is drafted, so learners can see Fireworks inference speed. Lesson prose and animated scene JSON arrive in the same model stream, so one readout covers both.

## Goals

- Show TTFT once the first content token arrives.
- Show a live tokens/sec value during the stream and a final value at completion.
- Keep the final readout visible on the ready lesson.
- Measure at the model boundary so network latency does not skew the Fireworks numbers.

## Non-goals

- Per-scene TTFT or tokens/sec. Scenes share the lesson model call.
- Telemetry for ask, chat, logo, roadmap, or graph calls.
- Stored history, analytics, or provider comparison.

## Constraints

- `POST /api/lessons/stream` already sends SSE `delta`, `reset`, `done`, and `error` events. Existing clients ignore unknown events, so a new `speed` event is backward compatible.
- Retries send `reset`. Telemetry resets with the draft.
- Cached lessons return `done` without a model stream. No speed events are sent and the pill stays hidden.
- Reasoning output is not content. TTFT ends at the first non-empty content chunk, so reasoning delay counts toward TTFT.

## Approach

Server telemetry events. Chosen over client-only timing because the feature advertises Fireworks speed, and client timing includes network latency. Chosen over a hybrid because one source of truth keeps live and final values consistent.

### Backend

- `agent/src/agent/graph.py` enables stream usage on the model call and changes `lesson_turn_stream` to yield structured pieces: `{"kind": "delta", "text": str}` and `{"kind": "usage", "tokens": int}`. Usage comes from the final chunk's `usage_metadata` when present, minus reasoning tokens. If absent, the backend estimates from characters.
- `backend/app/main.py` times each attempt from just before the model stream to the first non-empty delta. It emits a `speed` event on the first delta, throttled to at most every 250 ms during the stream, and one final event before `done`. Live token count is `max(deltas, round(chars / 4))` because Fireworks chunks hold several tokens.
- `speed` payload: `{"ttft_ms": int, "tokens": int, "tok_per_sec": float}`. `tokens` is content output tokens so far, excluding reasoning. `tok_per_sec` is `tokens / decode_seconds`, where decode starts at the first token. Before the second token arrives, `tok_per_sec` is omitted.
- Attempt retries start a fresh measurement. No speed event is sent for cached or failed-before-first-token lessons.

### Frontend

- `frontend/src/lib/lessons.ts` parses `speed` events and adds `onSpeed` to the draft handlers. `reset` clears the last speed.
- `frontend/src/components/lesson.tsx` renders a compact monospace pill, `TTFT 0.18s · 312 tok/s`, at the top right of the lesson view. It appears once the first `speed` event arrives, updates live, and remains after `done` as the final readout. No separate scene badge.
- The pill uses a stable accessible label and no live region announcements, so screen readers do not read every update.

## Verification

- Backend test with a fake model stream checks `speed` ordering, TTFT calculation, final token count, and reset behavior.
- Agent self-check covers usage extraction and chunk-count fallback.
- Frontend test covers parsing `speed` and clearing it on `reset`.
- Real surface check streams one lesson and confirms the pill updates live and holds the final values.
