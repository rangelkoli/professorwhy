# Chunked Lesson Generation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Generate a lesson as a small plan plus one chunk at a time, so chunk 1 plays in one model call and a bad chunk retries only itself.

**Architecture:** A stored v3 lesson holds an immutable plan (`chunks`) and an append-only `timeline` prefix. One plan call returns concepts, chunk outline and chunk 1. Later chunks are generated on demand or warmed one ahead and appended by `db.append_chunk`. `lesson_rev` hashes the plan only. The player requests `next_chunk` when its cursor reaches the end of the prefix.

**Tech Stack:** Python 3.13, FastAPI, pydantic v2, psycopg 3 (Neon Postgres), LangChain `ChatOpenAI` on Fireworks `nexus`, Next.js/React, Node test runner (`node --test`).

**Spec:** `docs/superpowers/specs/2026-12-17-chunked-lesson-generation-design.md`

## Global Constraints

- v3 lessons use `teaching_version: 3`. v1 and v2 stored lessons stay valid and playable.
- One chunk is one concept plus one check. The chunk is the chapter; `sublessons` is not used in v3.
- `lesson_rev` for v3 hashes only `teaching_version`, `objective`, `misconception`, `concepts`, `prior`, `chunks`.
- A learner-driven chunk store warms the next chunk; a warm-originated store never warms.
- Cross-topic prefetch generates plan plus chunk 1 and warms nothing.
- Stored chunks are append-only. Earlier timeline indices never shift.
- Model calls: two attempts per plan or chunk, then 502 for that unit only.
- No new database tables. No new dependencies.
- Backend tests: `cd backend && .venv/bin/python -m pytest`. Frontend tests: `cd frontend && node --test src/lib/*.test.mjs`.

## Review Focus

- A warm call and an on-demand call for the same chunk arrive together. Expect one model call and one stored copy.
- The learner answers the last available check before the next chunk exists. Expect the player to wait for the chunk, then show the check, not crash on a missing item.
- A chunk reply uses `"focus": "id"` instead of a list. Expect it to validate as `["id"]`.
- The learner refreshes mid-lesson after chunks were appended. Expect the same `lesson_rev`, the stored prefix, and the session cursor intact.
- The final chunk arrives with `teachback` and `next`. Expect `check_order`, fold and completion to treat it exactly like a v2 episode.

---

### Task 1: Accept a bare string for beat `focus` and `reveal`

**Files:**
- Modify: `backend/app/main.py` (`PatternBeat`, `Beat` before-validators)
- Modify: `agent/src/agent/graph.py` (`SCENE_PARTS`, `LESSON_PROMPT`, `DEEP_LESSON_PROMPT`, `SCENE_PROMPT` wording)
- Test: `backend/tests/test_episode.py` (or new `backend/tests/test_chunked.py`)

**Interfaces:**
- Consumes: existing `PatternBeat`, `Beat`, `Scene` models in `backend/app/main.py`.
- Produces: `PatternBeat` and `Beat` accept `focus` and `reveal` as `str | list[str]`, coercing a bare string to a one-item list before field validation.

- [ ] **Step 1: Write the failing test**

```python
def test_bare_string_focus_becomes_a_list():
    from app.main import Scene
    scene = Scene.model_validate({
        "title": "Flow",
        "pattern": "flow",
        "data": {"items": [{"id": "a", "label": "A"}]},
        "beats": [{"say": "A appears.", "reveal": "a", "focus": "a"}],
    })
    assert scene.beats[0].focus == ["a"]
    assert scene.beats[0].reveal == ["a"]
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd backend && .venv/bin/python -m pytest tests/test_chunked.py::test_bare_string_focus_becomes_a_list -v`
Expected: FAIL with `list_type`.

- [ ] **Step 3: Add the coercion and fix the prompt wording**

In both `PatternBeat` and `Beat` add a `before` validator that maps a `str` value for `reveal` or `focus` to `[value]`. In `agent/src/agent/graph.py` change `focus names one id` and `focus (one id to highlight)` to `focus lists one id` in `SCENE_PARTS`, `LESSON_PROMPT`, `DEEP_LESSON_PROMPT`, `SCENE_PROMPT`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `cd backend && .venv/bin/python -m pytest tests/test_chunked.py tests/test_episode.py tests/test_api.py -v`
Expected: PASS. Update the graph self-check in `agent/src/agent/graph.py` if it asserts the old wording.

- [ ] **Step 5: Commit**

```bash
git add backend/app/main.py backend/tests/test_chunked.py agent/src/agent/graph.py
git commit -m "fix(lesson): accept a string focus and say list in the prompt"
```

---

### Task 2: v3 plan and chunk validation

**Files:**
- Modify: `backend/app/episode.py` (plan and prefix checks)
- Modify: `backend/app/main.py` (`Lesson` v3 fields, `usable_lesson`, `lesson_rev`)
- Test: `backend/tests/test_chunked.py`

**Interfaces:**
- Consumes: `episode.check_order`, `episode.mentions_later`, `episode.taught_at`.
- Produces:
  - `episode.check_plan(ep: dict) -> dict` raises `ValueError` on duplicate concept or chunk ids, a concept taught twice or never, or chunk order breaking concept order.
  - `episode.check_prefix(ep: dict) -> dict` validates the generated timeline prefix: segment teaches exactly its chunk's concepts and names them in `say`; `uses` only earlier concepts or `prior`; check assesses only its chunk's concepts; check text names no later concept; each generated chunk has a segment and a check, in plan order.
  - `Lesson` gains `chunks: list[ChunkPlan] | None`; `teaching_version == 3` requires `chunks` and `timeline`, and allows a timeline without a teachback when not all chunks are generated.
  - `lesson_rev(stored: dict) -> str` hashes the plan keys only for v3, full stored dict otherwise.
  - `usable_lesson(reply, depth, episode=False)` accepts v3.

- [ ] **Step 1: Write the failing tests**

In `backend/tests/test_chunked.py` add helpers `make_plan()` (two concepts, chunks `k1`, `k2`, segment and check for `k1` only) and tests:

```python
def test_plan_rejects_a_concept_taught_twice():
    plan = make_plan()
    plan["chunks"][1]["teaches"] = ["c1"]
    with pytest.raises(ValueError, match="c2"):
        episode.check_plan(plan)

def test_plan_rejects_unknown_prior_only_when_not_in_list():
    # prior ids are free strings from the user message; chunk uses must be concepts or prior
    plan = make_plan()
    plan["timeline"][0]["uses"] = ["nope"]
    with pytest.raises(ValueError, match="I2"):
        episode.check_prefix(plan)

def test_prefix_accepts_partial_timeline():
    assert episode.check_prefix(make_plan()) == make_plan()

def test_prefix_rejects_check_naming_later_concept():
    plan = make_plan()
    plan["timeline"][1]["question"] = "What is a stale answer?"
    with pytest.raises(ValueError, match="I5"):
        episode.check_prefix(plan)

def test_rev_unchanged_by_appended_chunk():
    plan = make_plan()
    grown = {**plan, "timeline": [*plan["timeline"], make_k2_segment(), make_k2_check(), {"kind": "teachback", "prompt": "Explain."}]}
    assert main.lesson_rev(plan) == main.lesson_rev(grown)

def test_usable_lesson_accepts_v3_partial():
    lesson = main.usable_lesson(make_plan(), "standard", True)
    assert lesson.teaching_version == 3
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `cd backend && .venv/bin/python -m pytest tests/test_chunked.py -v`
Expected: FAIL on missing `check_plan`, `check_prefix`, v3 model fields.

- [ ] **Step 3: Implement `check_plan`, `check_prefix` and the v3 model**

Add `class ChunkPlan(BaseModel)` with `id: ShortId`, `title: Title`, `teaches: list[ShortId]` (1..4), `assesses: list[ShortId]` (1..4), `uses: list[Title] = []`. `Segment` and `TimelineCheck` gain `chunk: ShortId | None`. In `Lesson.one_shape` handle `teaching_version == 3`: run `check_plan`; run `check_prefix`; when the timeline ends with teachback, run full `check_order`. `require_animated` runs on generated segments as today. `lesson_rev` builds a dict of the plan keys for v3.

- [ ] **Step 4: Run tests to verify they pass**

Run: `cd backend && .venv/bin/python -m pytest tests/test_chunked.py tests/test_episode.py tests/test_api.py -v`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add backend/app/episode.py backend/app/main.py backend/tests/test_chunked.py
git commit -m "feat(lesson): add v3 plan and prefix validation"
```

---

### Task 3: Plan and chunk prompts and calls

**Files:**
- Modify: `agent/src/agent/graph.py` (`LESSON_PLAN_PROMPT`, `CHUNK_PROMPT`, `plan_turn`, `chunk_turn`, `_plan_messages`, `_chunk_messages`, self-check)
- Modify: `agent/src/agent/__init__.py` (exports)
- Test: `agent/src/agent/graph.py` self-check and `backend/tests/test_chunked.py`

**Interfaces:**
- Consumes: `_llm`, `_prior_lines`, `SCENE_PARTS`, `TEACHING_SCOPE`, `LESSON_CHECKS`.
- Produces:
  - `async def plan_turn(goal, topic, prior=None, depth="standard", knowledge="", episode=True) -> dict` returns the plan plus chunk 1 keys `segment`, `check`.
  - `async def chunk_turn(goal, topic, plan, chunk_id, prior=None, depth="standard", knowledge="") -> dict` returns `segment`, `check`, and on the last chunk `teachback`, `next`.
  - `_plan_messages(...)` and `_chunk_messages(...)` as `list[tuple[str, str]]`.

- [ ] **Step 1: Write the failing test**

```python
def test_plan_and_chunk_prompts_state_the_contract():
    assert "chunks" in graph.LESSON_PLAN_PROMPT and "segment" in graph.LESSON_PLAN_PROMPT
    assert "teaching_version" in graph.LESSON_PLAN_PROMPT
    assert "teachback" in graph.CHUNK_PROMPT and "next" in graph.CHUNK_PROMPT
    msgs = graph._chunk_messages("goal", {"title": "T", "objective": "O"}, {"chunks": [{"id": "k1"}]}, "k2")
    assert "k2" in msgs[-1][1]
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd backend && .venv/bin/python -m pytest tests/test_chunked.py::test_plan_and_chunk_prompts_state_the_contract -v`
Expected: FAIL with `AttributeError: LESSON_PLAN_PROMPT`.

- [ ] **Step 3: Write the prompts and calls**

`LESSON_PLAN_PROMPT` asks for one JSON object: `teaching_version: 3`, `objective`, `misconception`, `concepts` (same shape as `EPISODE_PROMPT`), `prior`, `chunks` (`id` `k1..kN`, `title`, `teaches`, `assesses`, `uses`), `segment` and `check` for chunk `k1`. Standard depth 2 to 5 chunks, in-depth 4 to 8. `CHUNK_PROMPT` asks for `segment` and `check` for the named chunk plus `teachback` and `next` when it is the last chunk, given the plan and one-line summaries of earlier chunks. Both reuse `SCENE_PARTS`, `TEACHING_SCOPE`, `LESSON_CHECKS`, and say the segment teaches exactly its chunk's concepts and the check assesses only them. `plan_turn` and `chunk_turn` call `_llm().bind(response_format={"type": "json_object"})` like `lesson_turn`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `cd backend && .venv/bin/python -m pytest tests/test_chunked.py -v && .venv/bin/python -m agent.graph`
Expected: PASS and the graph self-check exits 0.

- [ ] **Step 5: Commit**

```bash
git add agent/src/agent/graph.py agent/src/agent/__init__.py backend/tests/test_chunked.py
git commit -m "feat(agent): add lesson plan and chunk prompts"
```

---

### Task 4: Store chunks atomically and fold the prefix

**Files:**
- Modify: `backend/app/db.py` (`append_chunk`)
- Modify: `backend/app/episode.py` (`fold`, `_phase`)
- Test: `backend/tests/test_chunked.py`

**Interfaces:**
- Consumes: `database()`, `Jsonb`, existing `write_lesson`.
- Produces:
  - `async def append_chunk(user_id, project_id, topic_id, chunk_id, items: list[dict], teachback: dict | None = None, next_: list[str] | None = None) -> dict | None` returns the stored lesson. Idempotent when `chunk_id` is already in the timeline. `None` when the project is missing.
  - `episode.fold` accepts a prefix with no teachback. `_phase` returns `playing` when the cursor is at the end of a prefix with no teachback.

- [ ] **Step 1: Write the failing tests**

```python
def test_fold_stops_at_prefix_end():
    plan = make_plan()
    session = episode.fold(plan, [ev("segment_done", index=0), ev("check_answered", index=1, choice=1, confidence="sure")])
    assert session["phase"] == "playing"
    assert session["cursor"]["index"] == 2

def test_fold_completes_only_with_teachback():
    done = complete_episode()
    session = episode.fold(done, [ev("segment_done", index=0), ev("check_answered", index=1, choice=1, confidence="sure"), ev("segment_done", index=2), ev("check_answered", index=3, choice=2, confidence="sure"), ev("teachback_graded", ideas=[{"id": "c1", "present": True}, {"id": "c2", "present": True}])])
    assert session["phase"] == "complete"
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `cd backend && .venv/bin/python -m pytest tests/test_chunked.py -k "fold" -v`
Expected: FAIL because `_phase` indexes past the prefix.

- [ ] **Step 3: Implement `append_chunk` and prefix fold**

`append_chunk` runs one `UPDATE ... SET lessons = jsonb_set(...)` inside `database()` after reading the lesson in the same transaction: if any timeline item has `chunk == chunk_id`, return the lesson unchanged; otherwise append `items`, append `teachback` when given, set `next` when given. In `_phase`, when `cursor.index >= len(timeline)` return `playing`. Add a DB-free test for the append decision by factoring `_with_chunk(stored, chunk_id, items, teachback, next_) -> dict` as a pure function in `db.py` and testing it directly.

- [ ] **Step 4: Run tests to verify they pass**

Run: `cd backend && .venv/bin/python -m pytest tests/test_chunked.py tests/test_episode.py -v`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add backend/app/db.py backend/app/episode.py backend/tests/test_chunked.py
git commit -m "feat(lesson): append chunks atomically and fold prefixes"
```

---

### Task 5: Plan and chunk routes with warm and prefetch

**Files:**
- Modify: `backend/app/main.py` (`draft_lesson`, `get_episode`, new `get_chunk`, `warm_chunk`, `_claim_chunk`, `prefetch_topic`, `_public_episode`)
- Test: `backend/tests/test_chunked.py`

**Interfaces:**
- Consumes: `plan_turn`, `chunk_turn`, `db.append_chunk`, `usable_lesson`, `lesson_rev`, `episode.check_prefix`, `_claim_inflight`, `spawn`.
- Produces:
  - `GET .../episode` response adds `next_chunk: str | None` (first plan chunk not in the timeline).
  - `POST /api/lessons` for a topic with no lesson calls `plan_turn`, validates the plan plus chunk 1, stores via `write_lesson`, warms `k2`, returns `_public_episode`.
  - `POST /api/projects/{project_id}/lessons/{topic_id}/chunks/{chunk_id}` returns `{"episode": public, "lesson_rev": rev, "session": session}`; generates and appends when absent; 409 when `chunk_id` is not in the plan or an earlier chunk is missing; 502 after two failed attempts. Handler signature: `async def get_chunk(project_id: int, topic_id: str, chunk_id: str, req: ChunkRequest, user_id: str = Depends(chat_owner))` with `class ChunkRequest(BaseModel): lesson_rev: str`.
  - `POST .../chunks/{chunk_id}/warm` returns 202 and generates in the background without warming further.
  - `_claim_chunk(key) -> tuple[asyncio.Future, bool]` dedupes concurrent generation per `(user, project, topic, chunk_id)`; the bool is True for the owner, False for a follower that awaits the future.

- [ ] **Step 1: Write the failing tests**

```python
def test_chunk_route_rejects_unknown_chunk(signed_in, monkeypatch):
    # stored v3 plan with chunk k1; request k9
    res = client.post(f"/api/projects/{pid}/lessons/t1/chunks/k9", json={"lesson_rev": rev})
    assert res.status_code == 409

def test_chunk_route_returns_stored_chunk_without_model(signed_in, monkeypatch):
    async def boom(**kwargs):
        raise AssertionError("model called")
    monkeypatch.setattr(main, "chunk_turn", boom)
    res = client.post(f"/api/projects/{pid}/lessons/t1/chunks/k1", json={"lesson_rev": rev})
    assert res.status_code == 200
    assert res.json()["episode"]["next_chunk"] == "k2"

def test_chunk_failure_keeps_previous_chunks(signed_in, monkeypatch):
    monkeypatch.setattr(main, "chunk_turn", always_invalid)
    res = client.post(f"/api/projects/{pid}/lessons/t1/chunks/k2", json={"lesson_rev": rev})
    assert res.status_code == 502
    assert client.get(f"/api/projects/{pid}/lessons/t1/episode").json()["episode"]["next_chunk"] == "k2"

async def test_concurrent_chunk_calls_share_one_model_call(monkeypatch):
    calls = 0
    async def slow_chunk(**kwargs):
        nonlocal calls
        calls += 1
        await asyncio.sleep(0.05)
        return make_k2_reply()
    monkeypatch.setattr(main, "chunk_turn", slow_chunk)
    first, second = await asyncio.gather(main.get_chunk(pid, "t1", "k2", req, user_id="u"), main.get_chunk(pid, "t1", "k2", req, user_id="u"))
    assert calls == 1
    assert first == second
```

Use the existing `signed_in` fixture and a fake `db` store pattern from `backend/tests/test_api.py`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `cd backend && .venv/bin/python -m pytest tests/test_chunked.py -k "chunk_route or chunk_failure" -v`
Expected: FAIL with 404 on the chunk route.

- [ ] **Step 3: Implement the routes**

Factor `_store_plan(user_id, project_id, topic_id, goal, topic, prior, depth, knowledge)` and `_generate_chunk(user_id, project_id, topic_id, chunk_id, stored, warm: bool)`. Learner-driven callers pass `warm=False`; a successful store spawns `warm_chunk` for the next plan chunk. `warm_chunk` calls `_generate_chunk(..., warm=True)` and never spawns. `prefetch_topic` calls `_store_plan` and does not warm. `get_episode` adds `next_chunk`. Keep `stream_lesson` unchanged for v2; v3 topics are served by `draft_lesson`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `cd backend && .venv/bin/python -m pytest tests/test_chunked.py tests/test_api.py -v`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add backend/app/main.py backend/tests/test_chunked.py
git commit -m "feat(lesson): serve chunked v3 lessons one chunk at a time"
```

---

### Task 6: Player requests the next chunk

**Files:**
- Modify: `frontend/src/lib/episode.ts` (`Episode` version `2 | 3`, `next_chunk`)
- Modify: `frontend/src/lib/lessons.ts` (`loadChunk`)
- Modify: `frontend/src/components/lesson-player.tsx` (pending chunk effect and state)
- Test: `frontend/src/lib/player.test.mjs`

**Interfaces:**
- Consumes: `EpisodeResponse`, `draftLesson`, `EpisodePlayer` `loaded` state.
- Produces:
  - `EpisodeResponse` adds `next_chunk?: string | null`.
  - `loadChunk(token, projectId, topicId, chunkId, rev): Promise<EpisodeResponse>` posts to `/chunks/{chunkId}`.
  - `EpisodePlayer` holds `pendingChunk` state; when the cursor is at the last timeline item and `next_chunk` is set, it requests that chunk, appends the returned timeline items, updates the session and rev, and renders `"Writing the next part..."` until it arrives. A failure shows an inline retry for that chunk.

- [ ] **Step 1: Write the failing test**

Add to `frontend/src/lib/player.test.mjs` a test that `chaptersOf` and `modeFor` handle a prefix timeline ending in a check (no teachback) without throwing, and that `isEpisode` accepts `teaching_version: 3`.

- [ ] **Step 2: Run test to verify it fails**

Run: `cd frontend && node --test src/lib/player.test.mjs`
Expected: FAIL on `teaching_version: 3`.

- [ ] **Step 3: Implement the types, client call and pending chunk state**

Widen `teaching_version` to `2 | 3` in `Episode` and `isEpisode`. Add `next_chunk` to `EpisodeResponse`. Add `loadChunk`. In `Stage`, add an effect keyed on `[cursor.index, timeline.length, episode.next_chunk]`: when `cursor.index === timeline.length - 1` and `next_chunk`, call `loadChunk` once, merge `episode.timeline` with the returned items, update `session`, `rev`, `next_chunk`, and clear the pending state. Render the pending state near the caption bar.

- [ ] **Step 4: Run tests to verify they pass**

Run: `cd frontend && node --test src/lib/*.test.mjs && npx tsc --noEmit`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add frontend/src/lib/episode.ts frontend/src/lib/lessons.ts frontend/src/lib/player.test.mjs frontend/src/components/lesson-player.tsx
git commit -m "feat(player): fetch the next lesson chunk when it is reached"
```

---

## Self-Review

- Spec coverage: prompts (Task 3), validation split and revision (Task 2), append and fold (Task 4), routes, warm rule, prefetch (Task 5), player (Task 6), focus fix (Task 1). Storage needs no new table.
- Type names consistent across tasks: `check_plan`, `check_prefix`, `ChunkPlan`, `append_chunk`, `_with_chunk`, `plan_turn`, `chunk_turn`, `_claim_chunk`, `next_chunk`, `loadChunk`.
- Review Focus lines each map to a test: concurrent chunk in Task 5 inflight test, last-check-before-chunk in Task 6, string focus in Task 1, refresh after append in Task 2 rev test and Task 5 stored-chunk test, final chunk with teachback in Task 2 and Task 4 fold tests.
