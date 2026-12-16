# Board script lessons implementation plan

## 1. Backend data and validation

- Add `BoardAction` union (`text`, `stroke`, `arrow`, `box`, `circle`, `clear`) with coordinate bounds 520x360, tone, label/text lengths, limits (1-8 beats, 1-8 actions per beat, 24 actions total).
- Make `Scene.root` optional; add `beats`; model validator requires title via existing rule, requires beats or root, forbids edges without root, validates bounds.
- Update `require_animated` to accept beats scenes.
- Update `backfill_scenes.scene_animated` to accept beats scenes.
- Tests in `backend/tests/test_api.py`: round-trip a beats scene; reject malformed beats (empty beats, blank say, empty write, out-of-bounds coords, box/circle overflow, unknown op, too many beats/actions, scene with neither root nor beats, edges without root).

## 2. Agent prompt

- Rewrite `SCENE_PARTS` as the board script schema.
- Update `SCENE_PROMPT`, `LESSON_PROMPT`, `DEEP_LESSON_PROMPT` scene guidance and reply shapes to beats.
- Extend `graph.py` self-check assertions.

## 3. Frontend board script logic

- Extend `scene.ts` types with `BoardAction`, `Beat`, `LayoutScene`, `BoardScene`, `Scene` union, `hasBeats`.
- Add `board.ts`: `BOARD_W`, `BOARD_H`, `SPEAKING_RATE_WPS`, `speechMs`, `complexityMs`, `beatDurationMs`, `actionSpans`.
- Add `board.test.mjs` covering speech estimate, complexity, clamp, spans summing to 1, monotonic ordering.

## 4. Frontend player

- Add `speech.ts` wrapping `speechSynthesis` with `speak`, `cancelSpeech`, `unlockSpeech`, `speechAvailable`.
- Add `board.tsx` `BoardPlayer`: SVG board, beat timeline, rAF writing, speech onend + fallback timer, play/pause/replay, caption, reduced motion, clear.
- Wire `lesson.tsx` and `chat-artifact.tsx` to render `BoardPlayer` for beats scenes.
- Add board player CSS (controls, caption) to `globals.css`.

## 5. Verification

- `cd backend && uv run pytest -q`
- `cd backend && uv run python ../agent/src/agent/graph.py`
- `cd frontend && node --test src/lib/board.test.mjs src/lib/scene.test.mjs src/lib/lessons.test.mjs`
- `cd frontend && npm run lint && npm run build`
