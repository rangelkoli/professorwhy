# Revision after a few hours

## Intent

A learner finishes a lesson and understands it while the board is still in front of them. A few hours later, most of that fresh memory is gone unless it is retrieved. The app should bring the topic back once in that window, make the learner retrieve it without the lesson open, give short feedback, and then hand the topic to the existing FSRS-6 schedule for later reviews.

The first review is not a second lesson and not a quiz gate. It is a short retrieval session that the app schedules when a topic is completed and surfaces when the learner returns.

## Research findings

### Retrieval beats rereading

- Roediger and Karpicke (2006) showed that taking a test after study improves delayed retention more than restudying the same material.
- Soderstrom, Kerr, and Bjork (2016) showed that both retrieval and spacing matter. Repeated testing without spacing, or spacing without retrieval, gave weaker long-term learning than both together.
- Greving and Richter (2018) found a testing effect for short-answer questions in a university lecture, but not for multiple-choice questions in that setting. The revision session therefore asks one free-recall prompt per topic before its multiple-choice checks.

### The first gap should be hours, not minutes

- Cepeda et al. (2006) found a robust spacing effect across verbal recall tasks. The best gap grows with the retention interval; Cepeda et al. (2008) described the optimal gap as a fraction of the retention interval rather than a fixed number.
- Kornmeier, Spitzer, and Sosic-Vasic (2014) compared gaps from 7 minutes to 24 hours for vocabulary learning. The 12-hour gap gave the best retention at four weeks; the 24-hour gap gave the worst in that design. This supports a same-day or next-morning first review instead of immediate repetition.
- Anki's FSRS guidance says learning steps should be shorter than one day and finished on the same day, while warning that many repetitions inside one day add little to long-term memory. The app schedules one deliberate first revision after a few hours, not several same-day repetitions.

### Sleep and timing

- Sleep soon after learning helps consolidate declarative memory (Feld and Diekelmann 2015; Payne et al. 2012). A practical default is 4 hours after topic completion. A late-night lesson may land after midnight; because the app has no notifications yet, a due time only decides when the topic becomes available, so quiet-hours shifting is deferred.

### Confidence and feedback

- Confidence ratings help separate a lucky guess from a stable memory. A confident wrong answer is a misconception and should carry more weight than an unsure wrong answer.
- The existing app already records confidence and maps it to FSRS ratings. Revision keeps that signal but aggregates it at the topic level instead of updating the FSRS card after every question.
- Feedback appears immediately after each answer: the correct option and explanation for checks, and the rubric feedback for free recall.

## Design

### Review phase model

Keep one FSRS card per topic. Use FSRS's `Learning` state for the first revision and `Review` for long-term scheduling. No new table is needed for the card itself.

The scheduler uses one short learning step so a missed first revision comes back quickly, while a passed first revision graduates to long-term FSRS:

```python
FIRST_REVIEW = timedelta(hours=4)

SCHEDULER = Scheduler(
    desired_retention=0.9,
    learning_steps=(timedelta(minutes=10),),
    relearning_steps=(timedelta(minutes=10),),
)
```

How a topic moves through the states:

| Event | Card state | Due |
| --- | --- | --- |
| Topic completed, no card yet | `Learning` | now + 4 hours |
| First revision, `Good` | `Review` | FSRS long-term interval, about 2 days with default parameters |
| First revision, `Again` | `Learning` | 10 minutes later for a short correction retry |
| First revision, `Hard` | `Learning` | about 15 minutes later |
| Later review, `Again` | `Relearning` | 10 minutes later |
| Later review, `Good` | `Review` | FSRS long-term interval |

`review.state()` returns `"learning"` while the card is in `Learning`, `"lapsed"` in `Relearning`, `"solid"` for a `Review` card with retrievability at or above the desired retention, and `"fading"` otherwise. A topic with no card stays `"solid"` for backward compatibility.

### When the card is created and updated

- Completing a topic seeds the card. `db.complete_topic` updates the roadmap and, if the topic transitions to done and `reviews[topic_id]` is missing, writes a `Learning` card due at now + 4 hours. Both writes happen in the same project row lock. Completing an already-done topic does not reseed.
- Lesson checks no longer call `update_review`. They still write `check_attempts` with `source='lesson'` and return the right/wrong result and explanation.
- Revision attempts call `update_review` once per topic per revision session, with a rating computed from the whole topic attempt. The card update and attempt rows are written in one transaction.
- Existing done topics without a card remain due immediately. Existing cards keep their stored due times.

### Revision session content

One revision session shows due topics as separate topic blocks, capped at three topics. For each topic:

1. **Free recall first.** Ask the learner to explain the topic in their own words without opening the lesson. Checks are hidden until the learner continues or explicitly skips recall, so the options do not cue the answer. For a standard lesson the prompt uses the topic title; for a deep lesson the section is picked deterministically from the card due timestamp (`int(due.timestamp()) % len(sublessons)`), so reloads show the same section.
2. **Checks.** Ask the lesson's multiple-choice checks for that section, with the existing confidence buttons. Shuffle options on the client and map the choice back to the stored answer index.
3. **Feedback.** Show the free-recall rubric result (present, missing, contradicted) and check explanations immediately. Offer a link back to the lesson.
4. **Rating.** Compute one topic rating as the minimum of the item ratings:
   - Each check uses the existing confidence mapping. Wrong earns `Again`; correct with `guessing` earns `Hard`; correct with `fairly_sure` or `certain` earns `Good`.
   - Free recall: any contradicted rubric idea earns `Again`; a score under 50 earns `Hard`; otherwise `Good`.
   - A skipped recall or a legacy lesson without a rubric rates from the checks only. It never lowers the rating.
   - The session never auto-assigns `Easy`.

### Surfaces

- **Lesson completion.** After `completeTopic`, show the first revision time near the completion bar.
- **Project home.** Add a revision card in the aside next to "Up next": due now, due in X hours, or next due time. When due, the primary action is "Start revision"; when not due, show the time only.
- **Overview.** Add a due badge on each project card and a total due chip. Keep Continue/Start as the primary action for mid-course projects; when a project is complete and due, the primary action is Review. Rename the complete-project non-due action to "Revisit".
- **Sidebar.** Show a due count next to a project when it has due topics and make the "Review quiz" submenu item a link to the review route.
- **Dedicated route.** `/dashboard/projects/[id]/review` loads the project's due queue and renders the revision session. It works for finished projects.
- **Warm-up before a new lesson.** Use the same `ReviewSession` component in compact mode with one due topic, excluding the topic being opened. It is skippable and non-gating. The queue fetch has a short timeout so it never blocks opening a lesson.
- **Due label.** Format relative to the browser's local time ("due now", "in 3h", "overdue 1d"). The server-rendered surfaces use a client `DueLabel`/`DueCount` component to avoid hydration mismatches. Refresh the queue on mount; no background polling is needed.

### API changes

- `review.py`: `FIRST_REVIEW`, scheduler with one 10-minute learning step, `start_card(now)`, `session_rating(...)`, `reviewable(status, has_lesson)`, and the `"learning"` state.
- `db.complete_topic`: seed `reviews[topic_id]` when the topic transitions to done and no card exists, under the existing row lock.
- `db.record_review`: one transaction that locks the project row, applies the card update with a stale-due conflict check, and writes check/teach-back attempts with `source='review'`.
- `check_attempts` and `teach_back_attempts`: add `source text NOT NULL DEFAULT 'lesson' CHECK (source IN ('lesson','review'))` with `ADD COLUMN IF NOT EXISTS`.
- `Project.review_due`: map of topic id to due ISO time for done topics with a stored lesson; legacy done topics with no card get due = now. Populated on project list, project fetch, create, and complete responses.
- `POST /api/projects/{project_id}/lessons/{topic_id}/checks`: records a lesson attempt with `source='lesson'` and returns `{correct}`; does not touch `reviews`.
- `GET /api/projects/{project_id}/review-queue?limit=1..3`: returns `{topics: [{topic_id, title, state, due, recall: {section, prompt} | null, checks: [...]}]}` sorted by due time with legacy null first. Only done topics with a valid stored lesson are included.
- `POST /api/projects/{project_id}/reviews/{topic_id}`: body `{due, recall: {section, text} | null, checks: [{section, question, choice, confidence}]}`. The server validates the topic is done and valid, checks the stale-due guard before grading and again under the row lock, grades recall outside the lock, validates all checks share one section (and recall matches it), computes one rating, updates the card and attempts atomically, and returns `{checks, recall, rating, next_due}`. Stale due returns 409; grading failure returns 502 and writes nothing.
- `GET /api/projects`: `review_due` is computed from the roadmap, lesson keys, and reviews without loading full lesson JSON.

### Edge cases

- **Learner opens the review page early.** The queue only returns due topics, so the page shows "Nothing due right now". The project page does not offer an early-review link.
- **Learner misses the window by a day.** The topic stays due and appears in the queue. No penalty message; FSRS handles late reviews.
- **Multiple topics due.** Review topics one at a time, up to three per session. Skipping a topic advances to the next; skipping the last ends the session.
- **Free-recall grader fails.** Return 502 and write nothing. The client keeps answers and offers Retry.
- **Legacy lesson without a rubric.** Run checks only.
- **Topic completed before the new code.** Existing cards keep their due times; no-card topics stay due immediately.
- **Double submit or stale tab.** The due timestamp is an optimistic lock; the second submit gets 409 and writes nothing.

### Migration and compatibility

- Add the `source` columns with `ADD COLUMN IF NOT EXISTS`; no data rewrite.
- No JSONB migration for `projects.reviews`. Existing FSRS cards are readable by the new scheduler.
- Lesson checks no longer update the review card; completion seeds it and review submission updates it once.

## Verification

- Backend tests cover:
  - completing a topic seeds a `Learning` card due about four hours later and never reseeds;
  - first revision `Good` graduates to `Review` with a multi-day interval;
  - first revision `Again` stays `Learning` with a 10-minute due time and `state()` is `"learning"`, not `"solid"`;
  - lesson checks do not update the card;
  - review submission grades checks and recall, computes one rating, updates once, returns 409 on stale due with no writes, and returns 502 on grader failure with no writes;
  - non-done or invalid topics are rejected;
  - queue eligibility, sorting, limit, deep-section determinism, and no recall without a rubric;
  - review_due and source columns against Postgres.
- Frontend tests cover due label helpers, due counts, and next-due selection.
- Checks run: backend pytest, agent graph self-check, frontend node tests, tsc, lint, and `next build`.
- Manual check: complete a lesson, confirm the completion pill shows the first-revision time, force the due time, open the review route, answer recall then checks, confirm feedback and next due, confirm double-submit returns 409, and confirm the warm-up appears before a new lesson only when a review is due.

## Non-goals

- Push notifications, email, or calendar integration in the first build.
- Quiet-hours shifting and stored user timezones.
- Per-topic custom schedules or user-editable intervals.
- Replacing FSRS with SM-2 or a fixed interval ladder.
- Grading free recall with a new model or rubric format; reuse the existing teach-back rubric and grader.
- Reviewing topics early from a not-yet-due queue.

## Open decisions

- Exact default first gap: 4 hours. Keep it one constant so it can be tuned from data.
- Whether to allow more than three due topics per session; the first build caps at three and the learner can reopen the review page.
- Whether `Easy` should ever be auto-assigned after a perfect first revision. Recommendation: no in the first build.
