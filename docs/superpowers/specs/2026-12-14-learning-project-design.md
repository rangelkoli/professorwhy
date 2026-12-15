# Learning Project Design

## Intent

Professor Why currently opens one saved chat per user. This design turns it into a goal-driven learning workspace.

A learner types what they want to learn. A short adaptive diagnostic estimates what they already know and what is missing. The system drafts a roadmap, the learner edits and approves it, and the roadmap becomes a saved project. Each roadmap topic gets its own chat in the project sidebar. The learner works through those topic chats, and can take a low-stakes recall check between sessions.

The why: adult self-directed learners have a goal, limited time, and no one to explain the subject to. A flat chat makes them invent the curriculum every visit. A project gives them a visible path, a place to return, and a record of what changed in their understanding.

## Goals

- Turn a free-text learning goal into an approved roadmap in one sitting.
- Use a short diagnostic to avoid teaching what the learner already knows.
- Preserve the learner's own words and the system's evidence across sessions.
- Make each topic independently resumable as its own chat.
- Use recall checks for retrieval practice, not for locking progress.
- Keep the first build small enough for one developer.

## Non-goals

- No voice input or spoken student questions.
- No PDF, video, or link ingestion.
- No freehand whiteboards or diagram-dependent lessons.
- No formal grading, certification, or claim of verified mastery.
- No quiz gate that blocks the next topic.
- No multi-user classrooms, rosters, or shared projects.
- No notifications or calendar integrations.
- No attempt to prove long-term retention in the first build.

## Anti-goals

- A roadmap the learner cannot edit or reject.
- A diagnostic that feels like an entrance exam.
- A quiz that punishes a wrong answer by removing access.
- A project that silently changes the plan without showing why.
- A student answer that cannot be traced to something the learner said or omitted.

## Constraints

- Frontend: Next.js App Router, TypeScript, Tailwind, Clerk authentication.
- Backend: FastAPI, Postgres, existing LangGraph agent.
- Text-only, English, laptop-first.
- One developer, short build window.
- The current app stores one chat per user. This design introduces project-scoped chats and must not break existing authentication or history behavior.
- Diagnostic and recall questions are multiple choice for the first build. This keeps scoring deterministic and avoids building a free-text grader before the core loop works.
- Roadmap content is an AI draft from general knowledge. It must be labelled as a draft and remain editable.

## Approaches Considered

### Probe

| Approach | Tradeoff | Decision |
| --- | --- | --- |
| Conversational interview | Natural, surfaces misconceptions, but slow and hard to score consistently. | Rejected for first build. |
| Adaptive diagnostic quiz | Fast, measurable, gives structured memory, but feels more like a test and misses the learner's own wording. | Chosen. |
| Hybrid: quiz then conversation | Best of both, but two input modes and more flow to build. | Deferred. |

### Roadmap source

| Approach | Tradeoff | Decision |
| --- | --- | --- |
| AI drafts from general knowledge | Zero friction and works for any goal, but can be shallow or wrong. | Chosen, with draft labelling and learner approval. |
| Learner supplies source first | More accurate and traceable, but blocks first value behind material collection. | Deferred. |
| AI draft plus optional source | Broad start with a trust upgrade, but two content paths. | Deferred. |

### Between-session quiz

| Approach | Tradeoff | Decision |
| --- | --- | --- |
| Low-stakes recall check | Retrieval practice, no lock, simple build, but easy to skip. | Chosen. |
| Gate: pass to unlock next topic | Strong sequencing, but turns learning into compliance and one bad question can block progress. | Rejected. |
| Adaptive check that edits the roadmap | Responds to the learner, but more logic and a less stable plan. | Deferred. |

## The Design

### 1. Goal intake

The learner enters a free-text goal, phrased as what they want to understand or be able to explain. The app stores the goal on the project draft and uses it to generate the diagnostic.

The first screen should offer one clear action: describe the goal. No account-level setup beyond the existing sign-in.

### 2. Adaptive diagnostic

Before the diagnostic, the system generates a hidden concept skeleton for the goal. This is not the roadmap yet; it is the small set of concepts the diagnostic can test. For the first build, one concept maps to one roadmap topic.

The diagnostic is a short multiple-choice quiz, approximately six questions. Each question is tagged to a concept in that skeleton.

- Start with a medium-difficulty question on the goal.
- Move up or down based on the answer.
- Stop early when the system has enough evidence, rather than always asking all six.
- Include "I'm not sure" as a valid answer. It is evidence of a gap, not a failure.
- Keep the result private until the gap map is ready.

The diagnostic produces a concept state for each tagged concept: likely known, likely missing, or uncertain. The draft lives in the browser until the learner approves the project; a refresh mid-diagnostic restarts the draft.

### 3. Gap map and roadmap approval

Show the learner a compact gap map before the roadmap:

- Likely known
- Likely missing
- Uncertain

The learner can correct the gap map. A wrong assumption by the system should not silently shape the plan. Editing the gap map updates the concept states; the roadmap is drafted once from those final states. If the learner then edits the roadmap by hand, the system does not re-draft it.

Then show the AI-drafted roadmap:

- Four to seven topics.
- Each topic has a title, a one-sentence learning objective, and a short reason it belongs in the path.
- The learner can rename, reorder, delete, or add a topic.
- The roadmap is visibly labelled as a draft until approved.
- "Start this project" saves the project and creates the topic chats.
- "Retake quiz" discards the draft and starts the diagnostic again.

Approval is required before the project is saved. The learner owns the plan.

### 4. Project model

A learner may create multiple projects. Each project is independent and belongs to one user. A project contains:

- The original goal.
- The approved roadmap.
- One chat per topic.
- Concept states from the diagnostic and later checks.
- Session progress.
- Recall-check attempts.
- The next review suggestion.

The sidebar shows the project and its topic chats. Selecting a topic opens that topic's chat. The project home shows the roadmap, the next session, and any available recall check.

The current unscoped chat may remain as a separate general chat for now. It is not part of the project model.

### 5. Topic session

Each topic chat is one session. The session follows the existing learning loop:

1. **Learn** — a short explanation of the topic with one worked example.
2. **Teach** — the learner explains the idea in their own words.
3. **Inspect** — a virtual student answers a question using the learner's explanation, with the supporting passage or omission visible.
4. **Reteach** — the learner repairs one specific claim if needed.

A session can end after one substantive teach-and-inspect cycle. Reteach is optional. Finishing returns the learner to the project home and marks the topic done or in progress.

The topic chat should preserve the learner's turns, the student's answers, and any corrections. A later session must be able to resume from that record.

### 6. Between-session recall check

After a topic is finished, the project home offers a recall check on that topic.

- Three multiple-choice questions.
- Low stakes and non-gating.
- The learner can skip it and start the next topic.
- The result updates concept states and the next review suggestion.
- A missed question can add a short recap at the start of the next session, but never blocks it.
- The check is not the same as the diagnostic. It tests what was just taught, not the whole goal.

### 7. Memory

The system stores enough to resume and adapt:

- **Project memory:** goal, approved roadmap, topic order, current topic, next review.
- **Learner memory:** concept states (known, missing, uncertain), diagnostic answers, recall-check answers.
- **Session memory:** teaching turns, student answers, corrections, assistance flags, completion state.
- **Evidence memory:** which learner statement or omission supported each inspected answer.

Memory should be scoped per project. A concept learned in one project should not silently change another project's roadmap.

For the first build, this record is internal. The product does not need a separate "what changed" history screen; the visible gap map, session evidence, and recall-check result are enough.

## What Is Left to the Builder

- Exact database schema and migration shape.
- Exact prompt structure for diagnostic generation, roadmap generation, and student answers.
- Question bank generation and adaptive stopping rule.
- UI layout and visual design beyond the described screens.
- Whether to keep or retire the current unscoped chat.
- How to handle existing chat history when a user creates their first project.
- Exact session completion rule and how much teach-and-inspect evidence is required.
- How to represent the next review suggestion without building a full spaced-repetition scheduler.

## Success Check

A first-time learner can:

1. Enter a goal.
2. Finish a short diagnostic.
3. See a gap map.
4. Edit and approve a roadmap.
5. Land on a project home with topic chats.
6. Complete one topic session.
7. Take or skip a recall check.
8. Return later and resume the project from saved memory.

The build is not successful if the learner cannot edit the roadmap, if the diagnostic blocks progress, or if a topic chat cannot be resumed from its saved evidence.

## Probe build decisions

The first build covers steps 1 to 4 on `/dashboard/new`. It differs from the design above in four places.

- **Adaptivity is early stop only.** Questions are asked in concept order, foundational first. Two misses in a row end the quiz, and the concepts never reached are marked uncertain. There is no medium-difficulty start and no moving up or down.
- **The gap map and the roadmap are one review screen.** Each topic row carries its evidence (answered correctly, missed, weren't sure, not tested) and a know it / need it toggle. The roadmap is built in code from the concepts and their states. There is no second model call and no separate gap map step.
- **There is no "Retake quiz" button.** "Start over" returns to the goal box and discards the draft.
- **There is no fallback roadmap.** If the probe cannot be drafted, the learner sees an error and a retry, with the goal kept. The seeded roadmaps are deleted.

Smaller choices the design left to the builder:

- One model call drafts the title and 5 to 7 concepts, each with one four-option question. The server validates the draft, retries once, and shuffles the options. The browser adds "I'm not sure" and does the scoring.
- A wrong answer and "I'm not sure" both count as a miss. Missing and uncertain topics are saved as `todo`, known topics as `done`, and the first topic still needed as `current`.
- `projects.diagnostic` stores, per concept, the question, the options, the chosen answer, and the scored state. It records what the probe found, so a learner's toggle on the review screen changes the roadmap and not this record. Nothing reads it yet.
- Creating a project always inserts. Two projects may share a title.
