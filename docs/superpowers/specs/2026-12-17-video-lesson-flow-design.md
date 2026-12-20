# Video-style lessons with adaptive reteach and mastery

## Intent

A topic lesson should feel like a great YouTube explainer: a scripted, narrated lesson with real-time whiteboard animation that plays continuously, can be paused, replayed and scrubbed, and asks nothing the learner has not just been taught. When the learner gets stuck, the lesson branches into a simpler take on that one concept, using an everyday analogy first, and then returns to the same position. Mastery is built from evidence (checks and teach-back), not from the model's claim.

The main path is the existing scripted `Lesson` content played through `BoardPlayer`. Confusion opens a generated detour scene in the same beat format. The live `TutorBoard` remains the last-resort handoff when simpler takes still fail.

## Goals

- One continuous lesson player: autoplay across parts, beat-level seek, replay, speed, captions, transcript.
- Concept layer on the lesson: every concept is introduced once, and every check only assesses concepts taught before its position in the timeline.
- "Never ask about what was not taught" enforced in code, not only in prompts: timeline-order validation, a heard-beat guard, and no-question rules on detour narration.
- Confusion handling with explicit triggers ("Lost me", tapping a term, a question, a wrong check, a teach-back gap) and implicit triggers that only offer help.
- Escalating reteach ladder: replay slowly, analogy, smaller steps on the same example, prerequisite repair, live tutor handoff.
- Server-owned mastery state folded from evidence events. Completion runs the existing topic-complete hooks and FSRS review card.
- Reuse the existing beat player, pattern compiler, TTS cache, voice input, checks, teach-back grading and review queue.

## Non-goals

- Replacing the whiteboard with a video file or server-rendered video.
- Pre-generating every reteach variant for every concept.
- A per-session snapshot table. Folding a few hundred events on read is enough.
- Sharing reteach content across users while lessons are per-user.
- Mid-part checks. Checkpoints sit at chapter ends in the first version.

## Data shape

### Episode (Lesson v2)

Stored in `projects.lessons[topic_id]` with `teaching_version: 2`. Deep lessons flatten sublessons into one timeline with chapter ranges.

```json
{
  "teaching_version": 2,
  "objective": "You will be able to ...",
  "misconception": "...",
  "concepts": [
    {
      "id": "c1",
      "name": "TTL",
      "aliases": ["time to live"],
      "plain": "How long a saved answer is trusted.",
      "analogy_seed": "Milk carton expiry date",
      "must_say": "A cached answer is only trusted until its TTL runs out."
    }
  ],
  "prior": ["dns-resolver"],
  "timeline": [
    {
      "kind": "segment",
      "title": "A cached answer",
      "prose": "...",
      "teaches": ["c1"],
      "uses": [],
      "scene": { "pattern": "flow", "data": {}, "beats": [] }
    },
    {
      "kind": "check",
      "assesses": ["c1"],
      "question": "...",
      "options": ["...", "...", "...", "..."],
      "explanation": "...",
      "answer": 2,
      "distractor_for": ["c1-wrong-a", null, "c1-wrong-c", "c1-wrong-d"]
    },
    { "kind": "teachback", "prompt": "Explain it like you're telling a friend." }
  ],
  "sublessons": [{ "title": "Why caches expire", "start": 0, "end": 4 }],
  "next": ["...?", "...?"]
}
```

- A segment's `scene` is an existing `PatternScene` or `BoardScene` with 3 to 6 beats.
- `answer`, `explanation` and `distractor_for` are stripped from public responses.
- `anchor` analogy is replaced by `concepts[].analogy_seed`, one per concept, reused by every detour for that concept.

### Reteach (detour)

```json
{
  "analogy": {
    "source": "Milk carton expiry date",
    "mapping": [{ "from": "sell-by date", "to": "TTL" }],
    "breaks": "Milk does not answer queries."
  },
  "scene": { "pattern": "compare", "data": {}, "beats": [] },
  "check": { "question": "...", "options": ["..."], "explanation": "...", "answer": 0 }
}
```

Cache key is `(user, project, topic, lesson_rev, concept_id, rung, wrong_choice | -1)`. `wrong_choice` lets rung 1 target the wrong belief behind the chosen option.

### Invariants

Enforced by `backend/app/episode.py` and pydantic, not prompt text:

1. Each concept is introduced by exactly one segment.
2. A segment's `uses` are concepts taught earlier or `prior`.
3. A check at index k assesses only concepts taught by segments before k.
4. Every concept is assessed by at least one check. The teach-back is last and has one rubric line per concept.
5. A check's question and options do not contain the name or alias of a concept taught later.
6. A segment's `say` text mentions each concept it teaches.
7. The server rejects `check_answered` until every segment teaching the assessed concepts has a `segment_done` event.
8. Mastery comes only from graded evidence: a correct check with non-guessing confidence, a reteach check, or a teach-back idea marked present. The model never writes mastery.
9. Mastered never drops within a session.
10. A reteach uses only taught concepts plus `prior`, and its check assesses only the detour concept.

## Session and state machine

The server stores events and folds them into a session.

```
PLAYING(i) --segment_done--> PLAYING(i+1) --next is check--> AT_CHECK(k)
AT_CHECK(k) --correct--> PLAYING(k+1)
AT_CHECK(k) --wrong--> DETOUR(concept, rung=1, return_to=k)
PLAYING or AT_CHECK --confused--> DETOUR(concept, rung=1, return_to={index, beat})
DETOUR --reteach_answered correct--> return_to (beat replay or fresh check at same slot)
DETOUR --reteach_answered wrong, rung < 3--> DETOUR(rung+1)
DETOUR --rung 3 failed--> HANDOFF (tutor) or skip_shaky
timeline end --> TEACHBACK --all concepts mastered--> COMPLETE
TEACHBACK --gaps--> DETOUR(first gap concept, rung=1, return_to=TEACHBACK)
```

Concept statuses: `unseen -> taught -> shaky <-> demonstrated -> mastered`. A lucky guess (correct with `guessing`) advances but leaves the concept shaky. Teach-back marks a concept mastered when its rubric idea is present.

Persisted: events, folded session (cursor, furthest, concept statuses, detour, phase), reteach cache, check and teach-back attempt rows. Client-only: beat index while playing, play/pause, speed, captions, audio handles, offer-chip timing.

## Player experience

- Layout: chapter header, 520x360 board scaled to fit, caption bar, scrubber with chapter ticks and check markers capped at `furthest`, controls (play/pause, replay, beat back/forward, speed 0.75/1/1.25/1.5, captions, transcript), question dock, and a "Lost me" button.
- Autoplay starts on open. First click unlocks audio. A short cross-fade separates parts.
- Scrubber snaps to beats. Tooltip shows that beat's `say`.
- Checkpoint at each chapter end. The player pauses, dims the board, and shows the check card. A wrong answer opens a detour aimed at the chosen distractor. A retry check uses the detour's own example.
- Teach-back follows the chapter's checks. Missing or contradicted rubric ideas open a detour and one retry.
- The heard set tracks beats played to at least 80% of their write window. Skipping a part forward prompts "watch it first" or "I know this". Checks are never shown over unheard content.
- Detour plays in the same `BoardPlayer` while the main board shrinks to picture-in-picture. A pre-recorded filler line covers generation time. The last detour beat bridges back to the main diagram's labels. Return replays the current beat from its start, or the previous beat when confusion was flagged in the first 30%.
- Implicit confusion signals (rewinding the same beat twice in 60 s, long pause then replay) only show an offer chip. Explicit signals branch immediately.
- Keyboard: Space play/pause, arrows seek beats, Shift+left restart part, C captions, ? "Lost me".

## Reteach ladder

1. **Analogy.** Everyday comparison with explicit mapping and a "where it breaks" line. `compare` pattern. Final beat bridges back.
2. **Smaller steps.** Same example, exact numbers and labels, 4 to 6 micro-beats.
3. **Prerequisite repair.** Teach the missing earlier concept from the allowed list, then reconnect.
4. **Tutor handoff.** Open `TutorBoard` in a sheet seeded with position, beat and analogies tried.

Level is tracked per `{section, part}` and resets on a new part. A failure after rung 3 offers "Talk it through" or "Keep going (marked for review)". "Keep going" saves the gap through `save_review_gaps` and blocks completion until teach-back resolves it.

Detours are generated on demand. When playback enters the segment before a check, one warm call prefetches rung 1 for the first assessed concept. Failures fall back to a deterministic replay of the original segment at 0.85x with the concept's `plain` definition as a caption.

## Backend contract

All routes under `/api/projects/{project_id}/lessons/{topic_id}/`.

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `episode` | Public episode, `lesson_rev`, folded session |
| POST | `events` | Append one event with `client_id` idempotency. Returns `{session, result?}`. 409 stale revision, 422 illegal transition |
| POST | `reteach/stream` | SSE: `analogy`, `scene`, `check`, `done`, `error` |
| POST | `reteach/warm` | Background fill of the cache |
| POST | `detour` | Synchronous detour alternative for simple clients |
| POST | `/api/lessons/stream` | Existing draft stream, now emits v2 episodes |
| POST | `/api/lessons/teachback` | Existing grader, writes `teachback_graded` event |
| POST | `/api/lessons/ask` | Scoped to `timeline[:cursor_index + 1]` |
| POST | `/api/tts`, `/api/tts/stream`, `/api/stt` | Unchanged |
| POST | `/topics/{t}/tutor/stream` | Unchanged, accepts optional `handoff` context |

New tables: `lesson_events` (idempotent by `client_id`) and `lesson_reteaches` (cache). Existing `check_attempts` and `teach_back_attempts` keep feeding the review queue.

New prompts in `agent/src/agent/graph.py`: `EPISODE_PROMPT` (concept list, teaching-order rules, checks placed after their segments, analogy first, no narration questions) and `RETEACH_PROMPT` (rung rules, analogy mapping and break, bridge beat, one check on the detour example). `TUTOR_PROMPT` gains a handoff block.

## Files

- New: `backend/app/episode.py`, `backend/tests/test_episode.py`, `frontend/src/lib/episode.ts`, `frontend/src/lib/episode.test.mjs`, `frontend/src/lib/player.ts`, `frontend/src/lib/player.test.mjs`, `frontend/src/components/lesson-player.tsx`.
- Changed: `backend/app/main.py`, `backend/app/db.py`, `agent/src/agent/graph.py`, `frontend/src/lib/lessons.ts`, `frontend/src/components/board.tsx` (controlled props), `frontend/src/components/lesson.tsx` (export `Check`, `TeachBackFeedback`), `frontend/src/components/lesson-stage.tsx`.

## Build phases

1. **Model.** `episode.py` invariants and fold, `Episode` models, `EPISODE_PROMPT`, v2 accepted by `usable_lesson`, public stripping. Flag `EPISODES=1` for new lessons.
2. **Player.** `GET episode`, `POST events`, `lesson_events`, `EpisodePlayer` with inline checkpoints, teach-back, capped scrubber. A wrong answer replays the segment with no LLM.
3. **Reteach.** `RETEACH_PROMPT`, `reteach/stream`, `reteach/warm`, cache, ladder, "Lost me", deterministic fallback, picture-in-picture detour and return card.
4. **Mastery and voice.** Teach-back to per-concept mastery, completion hooks, review gaps, mic confusion, ask scoped to cursor, tutor handoff with context.
5. **Legacy.** `backfill_episodes.py` tags existing lessons into v2 only when invariants pass. Until coverage is high, other topics stay on `TutorBoard`.

## Tests

- `test_episode.py`: every invariant rejects a crafted bad episode; fold transitions match the state table.
- `test_api.py`: check before segment done returns 422; duplicate `client_id` is replay-safe; stale `lesson_rev` returns 409; reteach cache hit skips the model.
- `player.test.mjs`: heard set, checkpoint guard, resume position, escalation, offer-chip timing.
- `graph.py` self-check: prompt rules present, no-question rule, bridge rule, compare pattern for rung 1.

## Open decisions

1. Replace `TutorBoard` on the lesson route or keep a toggle. Recommendation: replace, tutor reachable at rung 4.
2. Detour question after self-reported confusion. Recommendation: no, only at checkpoints.
3. Lucky guess counts toward mastery. Recommendation: advances, marked shaky, FSRS handles it.
4. Teach-back retries. Recommendation: one detour plus one retry, then move on as shaky.
5. Canvas coordinate mismatch: `canvas.ts` and `canvas.py` use 900x1000, `BoardPlayer` and the tutor prompt use 520x360. Fix only if the level-4 tutor stays on the interactive canvas.
