# Performance pass: before and after

Every number below comes from the scripts in `frontend/scripts` and `backend/scripts`, run against a production build (`next build` + `next start`) and the real API and Neon database, before and after this branch. The raw outputs are the JSON files in this directory.

## Signed-in user flows

`frontend/scripts/flow-perf.py`, Chromium at 1440×900, cold browser cache per run, 7 runs per build after one warm-up. The before and after builds were served side by side and measured interleaved, sample by sample, with a kept-open tab holding the Clerk session fresh so no sample paid for a sign-in handshake. Median milliseconds, navigation start to the element being visible.

| Flow | Before | After | Change |
|---|---:|---:|---:|
| Open a stored lesson (first card visible) | 809 | 303 | -63% |
| Roadmap → click "Open whiteboard" | 385 | 256 | -34% |
| Lesson → next lesson (sidebar click) | 275 | 211 | -23% |
| Dashboard (project cards) | 205 | 218 | +6% |
| Roadmap (topics drawn) | 201 | 210 | +4% |

The dashboard and roadmap are flat within noise. Two changes meant to speed them up were reverted after measuring: streaming the sidebar project list and a home-page `loading.tsx` boundary both made the content appear 400–600ms later, because React throttles Suspense reveals and `/api/projects` returns in ~40ms anyway.

## First-load JavaScript

`frontend/scripts/bundle-report.mjs`, gzip KB of each route's first-load chunks from `next build`.

| Route | Before | After | Change |
|---|---:|---:|---:|
| `/dashboard/projects/[id]` | 399 | 271 | -128 |
| `/dashboard/chat` | 347 | 279 | -68 |
| `/dashboard` | 343 | 276 | -67 |
| `/sign-in`, `/sign-up` | 249 | 227 | -22 |
| `/qa/graphs` | 343 | 322 | -21 |
| `/qa/scenes` | 274 | 253 | -21 |
| `/qa/lesson` | 372 | 352 | -20 |

Inside the project route, each view now downloads only its own code (raw JS measured in the browser): roadmap 2594 → 2476 KB, concepts 2594 → 2231 KB, lesson 2594 → 2574 KB. React Flow and the lesson code no longer load on views that don't render them.

## API endpoints

`backend/scripts/bench_api.py`, in-process ASGI requests against Neon, 15 samples per endpoint, 40 warm calls per endpoint first so every pooled connection has prepared its statements. Median ms, average of two runs each measured back to back against the old code.

| Endpoint | Before | After | Change |
|---|---:|---:|---:|
| `GET /api/projects/{p}/lessons/{t}` | 59.2 | 34.9 | -41% |
| `POST /api/lessons/stream` (stored lesson) | 64.2 | 32.0 | -50% |
| `GET /api/projects` | 37.5 | 48.0 | +10.5 |
| `GET /api/projects/{p}/review-queue` | 33.2 | 33.7 | flat |
| `GET /api/projects/{p}/note` | 29.4 | 30.2 | flat |
| `GET /api/projects/{p}/notes` | 28.6 | 33.9 | +5.3 |
| `GET /api/chat` | 29.6 | 35.5 | +5.9 |
| `GET /api/general-chat` | 30.6 | 35.4 | +4.8 |
| `GET /api/mastery/nodes` | 29.2 | 31.6 | +2.4 |

Lesson opens now overlap their two reads instead of running them one after another. The small regressions on single-query endpoints come with gzip: without it the same bench measured `/api/projects` at 40.5ms. `/api/projects` returns 60.7KB JSON, about 8KB gzipped, so the transfer saving is larger than the 8ms server-side cost on any real connection. Streaming responses are not compressed.

## Not measured here

- Time to first card for a freshly drafted lesson, and the latency of LLM calls, need paid model calls and were not benchmarked. The changes there are structural: one HTTP client per event loop instead of one per call, lower token caps for short replies, prefetch and concept graphs starting as soon as a lesson opens instead of after its stream, and opening a lesson that is already drafting in the background now follows its live deltas instead of waiting for the whole draft.
- Narration (TTS) concurrency is covered by tests rather than a wall-clock bench: different texts render in parallel, the same text renders once, and local Kokoro inference is capped at three at a time.
