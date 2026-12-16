# Performance pass: before and after

Every number below comes from the scripts in `frontend/scripts` and `backend/scripts`, run against a production build (`next build` + `next start`) and the real API and Neon database, before and after this branch, except four figures marked as such in the text (the 400–600ms reveal delay, the per-view JS bytes, the gzipped size of `/api/projects`, and the earlier 7-run pass in git history). The raw outputs are in this directory: `flows.json`, `bundles-before.json`, `bundles-after.json`, `api-before-run{1,2}.json`, `api-after-run{1,2}.json`, `api-after-nogzip.json` (same bench with gzip and the warm pool turned off) and `view-js.json` (per-view JS bytes, one Playwright run per view, no committed script). `api.json` is the before/after average computed from the four API run files. `pages-before.json` and `pages-after.json` are unauthenticated page-load metrics from `frontend/scripts/page-perf.py`; their transferred JS fell 20–44 KB on all five routes, timing was mixed, and no claim here rests on them.

## Signed-in user flows

`frontend/scripts/flow-perf.py`, Chromium at 1440×900, cold browser cache per run, 9 runs per build after one warm-up. The before and after builds were served side by side (`http://localhost:3101` is the baseline build from commit `7d2d3aa`, `http://localhost:3100` is this branch) and measured interleaved, sample by sample, alternating which build goes first, with a kept-open tab holding the Clerk session fresh so no sample paid for a sign-in handshake. Median milliseconds, navigation start to the element being visible.

| Flow | Before | After | Change |
|---|---:|---:|---:|
| Open a stored lesson (first card visible) | 810 | 301 | -63% |
| Roadmap → lesson click | 279 | 217 | -22% |
| Lesson → next lesson (sidebar click) | 296 | 222 | -25% |
| Dashboard (project cards) | 215 | 214 | flat |
| Roadmap (topics drawn) | 211 | 207 | flat |

The dashboard and roadmap are unchanged within noise (an earlier 7-run pass, kept only in git history at commit 211904c, showed them at +4–6%). Two changes meant to speed them up were reverted after measuring: streaming the sidebar project list and a home-page `loading.tsx` boundary both made the content appear 400–600ms later (one-off timing run, not stored), because React throttles Suspense reveals and `/api/projects` returns in ~40ms anyway.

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

Four routes (`/dashboard/mastery`, `/new`, `/projects`, `/[id]/review`) grew by 2–3 KB gzip from the new lazy loaders; `/dashboard/notes`, `/` and `/_not-found` moved by at most 1 KB.

Inside the project route, each view now downloads only its own code (raw JS bytes measured in the browser, `view-js.json`): roadmap 2594 → 2476 KB, concepts 2594 → 2231 KB, lesson 2594 → 2574 KB. React Flow and the lesson code no longer load on views that don't render them.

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

Lesson opens now overlap their two reads instead of running them one after another. The small regressions on single-query endpoints sit within run-to-run spread and are not attributed to any one change: the two after runs differ by more than the gap (for `/api/projects`, run1 measured 56.2ms and run2 39.9ms against 37.5ms before; for `/notes` the two runs' difference equals the gap), and the no-gzip, cold-pool probe (`api-after-nogzip.json`) measured 40.5ms, inside that spread, so no gzip cost is measurable here. `/api/projects` returns 60.7KB JSON (measured, about 8KB gzipped, one-off check), so gzip still cuts that transfer several-fold. Streaming responses are not compressed.

## Not measured here

- Time to first card for a freshly drafted lesson, and the latency of LLM calls, need paid model calls and were not benchmarked. The changes there are structural: one HTTP client per event loop instead of one per call, lower token caps for short replies, prefetch and concept graphs starting as soon as a lesson opens instead of after its stream, and opening a lesson that is already drafting in the background now follows its live deltas instead of waiting for the whole draft.
- Narration (TTS) concurrency is covered by tests rather than a wall-clock bench: different texts render in parallel, the same text renders once, and local Kokoro inference is capped at three at a time.
