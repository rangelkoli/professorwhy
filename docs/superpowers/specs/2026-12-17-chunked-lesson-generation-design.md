# Chunked lesson generation

## Intent

Lesson generation is slow because one model call writes the whole episode before the learner sees anything. An in-depth episode takes 18 to 67 seconds, a reasoning model spends 10 to 20 seconds thinking first, and one invalid field rejects the whole reply, costing another full generation. The learner stares at a spinner for the entire time.

The learner should get the first chunk of the lesson quickly, then have the lesson generated behind their progress. Each chunk ends with a check. A wrong answer or a doubt branches into a detour, and the detour returns to the next chunk. This matches the existing episode timeline and detour ladder. What changes is when content is generated.

## Goals

- First chunk playable in one model call, about the latency of a single segment plus its check.
- Each chunk validated on its own. A bad chunk retries that chunk only, never the lesson.
- Chunks after the first generated on demand and prefetched one ahead while the learner plays.
- Check, detour branch and return to the next chunk work as they do today.
- Resume and refresh never regenerate a stored chunk.
- Player, detour ladder, mastery state, events and review queue keep their current contracts.

## Non-goals

- Changing the detour ladder, reteach prompts or tutor handoff.
- Backfilling stored v1 or v2 lessons. They stay playable as they are.
- Parallel generation of all chunks up front. It repeats the current cost and wastes chunks the learner never reaches.
- Per-chunk teach-back. The episode still ends with one teach-back covering every concept.

## Constraints

- `projects.lessons[topic_id]` holds the stored lesson. No new tables.
- `lesson_events` and `lesson_reteaches` are keyed by `lesson_rev`. `fresh_rev` rejects a stale revision with 409.
- The player and `episode.fold` index the timeline by position. Earlier positions must never shift when a later chunk arrives.
- The model is `nexus`, a reasoning model. Each call pays 10 to 20 seconds of thinking before output.

## Approaches

1. **Plan plus lazy chunks.** One small call returns concepts, chunk outline and chunk 1. Each later chunk is generated when the learner reaches it or one chunk ahead. Stored lesson grows by appending. Recommended: fixes latency and validation cost, and fits the existing timeline and detour machinery.
2. **Keep one-shot generation, stream it.** Use the existing `/api/lessons/stream` in the episode player. The learner sees cards sooner, but the whole lesson is still one JSON blob, one bad field still resets everything, and the model still reasons over the full episode. Does not fix retries or in-depth latency.
3. **Generate every chunk in parallel at open.** All chunks arrive together after the slowest call. Same total cost as today, more calls, and no gain over approach 1 for the learner. Dropped.

## Design

### Stored lesson (teaching_version 3)

```json
{
  "teaching_version": 3,
  "objective": "...",
  "misconception": "...",
  "concepts": [{ "id": "c1", "name": "TTL", "aliases": [], "plain": "...", "analogy_seed": "...", "must_say": "..." }],
  "prior": ["step-1"],
  "chunks": [
    { "id": "k1", "title": "A cached answer", "teaches": ["c1"], "assesses": ["c1"] },
    { "id": "k2", "title": "When it expires", "teaches": ["c2"], "assesses": ["c2"] }
  ],
  "timeline": [
    { "kind": "segment", "chunk": "k1", "title": "...", "prose": "...", "teaches": ["c1"], "uses": [], "scene": {} },
    { "kind": "check", "chunk": "k1", "assesses": ["c1"], "question": "...", "options": [], "explanation": "...", "answer": 0, "distractor_for": [] },
    { "kind": "segment", "chunk": "k2", "...": "..." },
    { "kind": "check", "chunk": "k2", "...": "..." },
    { "kind": "teachback", "prompt": "..." }
  ],
  "next": ["...?", "...?"]
}
```

- `chunks` is the plan and is written once. `timeline` holds generated items in chunk order: segment, check, then the next chunk's segment and check. It is always a prefix of the full timeline. The teachback is appended to `timeline` as its last item when the last chunk is stored, so `check_order`, `fold` and the player keep reading it from the timeline as they do for v2.
- Each chunk is one concept and one check. A chunk is the chapter for review, mastery and progress. `sublessons` is not used in v3.
- `teachback` and `next` arrive in the last chunk's model reply and are stored in `timeline` and the top-level `next` key. Until then they are absent.
- Generated items carry `chunk` so validation and the player can map an item to its chunk.

### Revision

For v3, `lesson_rev` hashes the immutable part only: `teaching_version`, `objective`, `misconception`, `concepts`, `prior`, `chunks`. Appending generated items does not change the revision, so in-flight events never get a spurious 409. Stored chunks are append-only and never edited. v2 keeps the existing full-hash revision.

### Validation per chunk

`episode.check_order` today validates the whole timeline at once. Split it into prefix checks and final checks.

- On plan and chunk 1: concepts are unique and non-empty, chunk ids unique, each chunk teaches at least one concept, every concept is taught by exactly one chunk, chunk order introduces concepts in list order, prior ids come from the user message.
- On each chunk: segment teaches exactly its chunk's concepts and mentions each concept name in its `say`; `uses` names only concepts taught by earlier chunks or `prior`; the check assesses only its chunk's concepts; check question and options do not name a concept taught later; the scene is animated and its beats pass the existing scene rules; beat `reveal` and `focus` are lists (a bare string is coerced to a one-item list before validation).
- On the last chunk: the whole timeline passes the existing `check_order`, every concept is assessed, the teachback covers every concept, and `next` has two or three items.
- A partial lesson is valid. `usable_lesson` accepts a v3 lesson with an incomplete timeline when its stored items pass the prefix checks.

### Prompts and calls

- `LESSON_PLAN_PROMPT` (new). Inputs: goal, topic, depth, prior topics, learner knowledge. Output: `objective`, `misconception`, `concepts`, `prior`, `chunks`, and the first chunk's `segment` and `check`. Standard depth targets 2 to 5 chunks, in-depth 4 to 8. Chunk 1 is generated in the same call so the learner waits one round trip, not two.
- `CHUNK_PROMPT` (new). Inputs: goal, topic, the plan, the chunk outline, and one-line summaries of earlier chunks. Output: that chunk's `segment` and `check`, plus `teachback` and `next` when it is the last chunk. Reuses `SCENE_PARTS`, `TEACHING_SCOPE` and `LESSON_CHECKS`.
- Fix the `focus` wording in `SCENE_PARTS`, `LESSON_PROMPT`, `DEEP_LESSON_PROMPT` and `SCENE_PROMPT`: "focus lists one id". The prose currently says "focus names one id" while the schema wants a list, and the model emits a string in a quarter of sampled in-depth replies.
- `EPISODE_PROMPT` stays for v2 compatibility. New topics use v3 when `EPISODES=1`.

### Endpoints

All under `/api/projects/{project_id}/lessons/{topic_id}/`.

| Method | Path | Behavior |
| --- | --- | --- |
| GET | `episode` | Plan, generated timeline prefix, teachback and next when present, `lesson_rev`, folded session, `next_chunk` id or null. 404 when no lesson exists. |
| POST | `/api/lessons` | Existing draft route. For a topic with no lesson, generates the plan and chunk 1, stores, returns the public prefix. On later calls returns stored lesson and warms the next chunk. |
| POST | `chunks/{chunk_id}` | Returns the chunk from storage, or generates and appends it. Deduplicated against an in-flight generation for the same topic and chunk. 409 when `chunk_id` is not in the plan or an earlier chunk is missing. |
| POST | `chunks/{chunk_id}/warm` | Background fill of one chunk. Returns 202. |
| POST | `events` | Unchanged, with the plan revision. |
| POST | `detour` | Unchanged. Operates on the stored prefix. |

- A learner-driven store (`POST /api/lessons` for a new lesson, or the on-demand `POST chunks/{id}`) spawns a background warm of the next chunk. A warm-originated store never spawns another warm, so the chain stops one chunk ahead of what the learner is about to reach.
- Cross-topic prefetch (`prefetch_topic`) uses the same plan call: a background task generates the plan and chunk 1 for the upcoming topic and stores them. It does not warm chunk 2.
- `fold` runs on the stored prefix. A session is complete only when `teachback` exists and the teachback is mastered. `_phase` treats a cursor at the end of the prefix with no teachback as `playing`.
- `episode.allowed_concepts`, `taught_at` and `check_order` read the prefix as they do today.

### Generation flow

1. Learner opens a topic with no lesson. Player calls `POST /api/lessons`. Model returns plan and chunk 1 in about 12 to 18 seconds.
2. Player renders the timeline prefix and starts chunk 1. Server warms chunk 2 in the background.
3. Chunk 1 ends. Player shows the check card. Correct answer moves on. Wrong answer or "Lost me" opens a detour through the existing `detour` call. The detour ends and returns to the slot.
4. Player advances to chunk 2. It is normally already stored from the warm call. If not, the player shows a small inline "Writing the next part" state and calls `POST chunks/k2` once.
5. After the last chunk is stored, the timeline has the teachback and the episode completes as today.

### Failure and retry

- Plan call: two attempts, then 502. Nothing stored.
- Chunk call: two attempts, then 502 for that chunk only. Earlier chunks stay stored and playable. The player shows a retry on the missing chunk, not a full-lesson error.
- A malformed chunk never invalidates stored chunks or the plan.
- Warm failures are silent; the on-demand call retries when the learner reaches the chunk.

### Storage

- Add `db.append_chunk(user_id, project_id, topic_id, chunk_id, items, teachback=None, next_=None)`: one transaction that reads the stored lesson, returns it unchanged if the chunk is already present, appends the segment and check, sets teachback and next when given, and writes back. Write-if-absent keeps a warm call and an on-demand call from duplicating a chunk.
- In-process inflight dedupe mirrors `_claim_inflight`, keyed by `(user_id, project_id, topic_id, chunk_id)`. Two concurrent callers share one model call and both receive the stored chunk.

### Player

- `LessonStage` and `EpisodePlayer` keep the current shape. `GET episode` returning a prefix replaces the full episode.
- New state: `nextChunk` from the response. When the cursor reaches the end of the timeline prefix and `nextChunk` is set, the player requests that chunk, appends the returned items to its local timeline, and continues. The check card and detour flow are unchanged.
- Speed badge and progress are unchanged.

## Files

- Changed: `backend/app/main.py` (v3 models, split validation, plan and chunk routes, revision), `backend/app/episode.py` (prefix fold and checks), `backend/app/db.py` (`append_chunk`), `agent/src/agent/graph.py` (`LESSON_PLAN_PROMPT`, `CHUNK_PROMPT`, plan and chunk calls, focus wording), `frontend/src/lib/lessons.ts` (`next_chunk`, chunk call), `frontend/src/components/lesson-player.tsx` (pending chunk state).
- New: `backend/tests/test_chunked.py` (plan and chunk validation, append idempotency, revision stability, chunk failure isolation), prompt self-checks in `graph.py`.

## Tests

- Plan validation rejects duplicate concept ids, a concept taught twice or never, and chunk order that breaks concept order.
- Chunk validation rejects a segment that uses a later concept, a check naming a later concept, and a scene whose `focus` is missing from its data.
- `focus` as a string validates as a one-item list.
- `append_chunk` called twice stores one copy. Two concurrent callers produce one model call.
- Appending a chunk leaves `lesson_rev` unchanged and an in-flight `events` call still succeeds.
- A chunk that fails validation twice returns 502 and leaves chunk 1 playable.
- Fold: a session stops at the end of the prefix without completing; completion needs the teachback.

## Open decisions

- Plan and chunk 1 in one call versus two. Call: one call, to save a round trip on the slowest step.
- Chunk granularity. Call: one concept per chunk, one check per chunk. A larger chunk would shorten the lesson but hide a doubt for longer.
- `lesson_rev` scope. Call: hash the plan only. Generated chunks are append-only, so this keeps revisions stable across chunk writes.
- Prefetch depth. Call: one chunk ahead. Two ahead doubles model spend during chunk 1 and rarely helps because a chunk plays for over a minute. Warm stores do not chain, so the chain stops there.
- Teachback storage. Call: appended to `timeline` as the last item when the last chunk is stored. Keeps `check_order`, `fold` and the player unchanged.
- Cross-topic prefetch. Call: moves to the v3 plan call and warms nothing beyond chunk 1. Otherwise prefetched topics would open on the old one-shot path.
