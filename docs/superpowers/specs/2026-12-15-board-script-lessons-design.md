# Board script lessons with synced narration

## Intent

Each teaching part of a lesson becomes a professor-at-a-whiteboard sequence: the model writes a board script of beats, each a spoken sentence paired with the marks written while saying it. The player speaks the sentence and animates the marks on one timeline, so what the learner hears and what appears on the board stay together.

## Goals

- A lesson part scene can carry `beats`: an ordered board script of 3 to 6 beats.
- Each beat has a spoken `say` and one or more write actions with board coordinates.
- The player speaks each beat and draws its actions at the same time, advancing when speech ends or when a timer fallback expires.
- Old scenes with a layout tree and no beats keep rendering through `SceneView`; no migration.
- One speech module wraps `speechSynthesis` so cloud TTS can replace it later.

## Non-goals

- Migrating stored lessons to beats.
- Server-side audio or TTS.
- Erasing individual marks (a beat can `clear` the board).
- Voice selection, speed controls, or subtitles in other languages.

## Data shape

A scene is either a legacy layout tree or a board script, both optional `title`:

```json
{
  "title": "A cached answer",
  "beats": [
    {
      "say": "A resolver asks upstream and gets an answer.",
      "write": [
        {"op": "box", "at": [40, 80], "w": 150, "h": 56, "label": "Resolver", "tone": 1},
        {"op": "text", "text": "asks upstream", "at": [40, 150]}
      ]
    },
    {
      "say": "The answer carries a lifetime, called a TTL.",
      "write": [
        {"op": "arrow", "from": [200, 108], "to": [330, 108], "tone": 2},
        {"op": "circle", "at": [390, 108], "r": 44, "label": "TTL", "tone": 3}
      ]
    }
  ]
}
```

Board bounds are `0 <= x <= 520`, `0 <= y <= 360` (the drawing column is 520px wide).

Actions (discriminated on `op`):

| op | fields | meaning |
| --- | --- | --- |
| `text` | `text`, `at`, `tone?` | write-on text, top-left at `at` |
| `stroke` | `points` (2-24), `tone?`, `arrow?` | hand-drawn polyline, optionally arrowed |
| `arrow` | `from`, `to`, `tone?` | straight arrow |
| `box` | `at`, `w`, `h`, `label?`, `tone?` | box with optional label |
| `circle` | `at`, `r`, `label?`, `tone?` | circle with optional label |
| `clear` | none | wipe everything written so far |

Limits: 1-8 beats per scene (prompt asks for 3-6), 1-8 actions per beat, at most 24 actions per scene. Every coordinate, box, and circle stays inside the board. Each beat has non-empty `say` and at least one action.

A scene must have a title and at least one of `beats` or `root`. `edges` only make sense with `root`. Legacy scenes still pass the existing "must be animated" rule; a beats scene is animated by construction.

## Timeline and sync

All timing is pure and lives in `frontend/src/lib/board.ts`:

- `speechMs(say)` = words / 2.5 words-per-second, clamped to 1200-20000 ms.
- `complexityMs(beat)` = sum of per-action costs (text by length, stroke by points, arrow/box/circle fixed, clear cheap).
- `beatDurationMs(beat)` = `max(speechMs, complexityMs)` clamped to 1200-20000 ms. This is the timer fallback and the writing animation window.
- `actionSpans(beat, durationMs)` splits the window across actions proportionally to their cost.

`BoardPlayer` keeps one timeline per part. On each beat it calls `speak(say, onEnd)` and starts a requestAnimationFrame writing animation over `beatDurationMs`. Whichever fires first, speech `onend` or the fallback timer, advances to the next beat (a generation counter ignores stale callbacks). The caption shows the current `say` in an `aria-live="polite"` region. Controls: play/pause and replay. The first click calls `unlockSpeech()` so Safari/iOS allow speech. When `prefers-reduced-motion` is set, actions appear whole at the start of their beat and no rAF loop runs; beat advancement still works. When speech is unavailable or blocked, the timer carries playback.

## Files

- `agent/src/agent/graph.py`: `SCENE_PARTS` describes board scripts; `SCENE_PROMPT`, `LESSON_PROMPT`, `DEEP_LESSON_PROMPT` ask for beats.
- `backend/app/main.py`: board action and beat models, `Scene` accepts `beats` or `root`, `require_animated` accepts beats.
- `backend/app/backfill_scenes.py`: `scene_animated` accepts beats scenes.
- `frontend/src/lib/scene.ts`: `BoardAction`, `Beat`, `LayoutScene`, `BoardScene`, `Scene` union, type guards.
- `frontend/src/lib/board.ts`: board timing/timeline pure logic.
- `frontend/src/lib/speech.ts`: speechSynthesis wrapper.
- `frontend/src/components/board.tsx`: `BoardPlayer`.
- `frontend/src/components/lesson.tsx`, `chat-artifact.tsx`: pick `BoardPlayer` for beats scenes, `SceneView` otherwise.
- Tests: `backend/tests/test_api.py`, `frontend/src/lib/board.test.mjs`, `agent` self-check.
