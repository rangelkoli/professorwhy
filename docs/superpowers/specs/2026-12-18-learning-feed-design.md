# Learning feed design

## Intent

A learner opens a project and scrolls a vertical feed, the way they would on a short-video app. Each screen is one roadmap topic. They watch the topic's reel, answer a question on it, and move to the next topic once they get it right. The feed turns the roadmap into something you can work through in short, low-effort sessions without opening the full lesson page.

## Goals

- One feed per project, one topic per screen, in roadmap order.
- The loop is short. Watch the video, answer, move on.
- A wrong answer teaches before it lets you pass.
- Progress in the feed and on the lesson page is the same progress.

## Non-goals

Streaks, likes, sharing, comments, mixing topics across projects, and a separate reel storage slot are out of v1.

## Anti-goals

- A learner gets stuck on one topic with no way forward. They quit.
- A learner scrolls past topics without learning them. Then the feed is just video.
- A spinner where the video should be.

## What exists today

- Default mode (`CHUNKED=1`, `backend/app/main.py:2772`) stores a reel as each topic's lesson. Prefetch drafts reels ahead (`prefetch_topic`, `schedule_prefetch`).
- A reel's timeline is fixed: one segment, two checks, one teach-back (`REEL_KINDS`, `backend/app/episode.py:195`).
- `ReelPlayer` (`frontend/src/components/reel-player.tsx`) runs reel, checks, teach-back and reinforce for one topic. Checks are graded through the `check_answered` lesson event. While the MP4 renders, it shows a "Rendering HD reel" progress bar over a cycling preview for up to 90 seconds, and plays live from scene data only when the learner taps "Watch preview now". Once on the live version it never switches to the MP4.
- A wrong `check_answered` already opens a session detour at rung 0 and returns it as `result.detour`. `reteach_answered` climbs rungs up to 3, then offers a handoff. `ReelPlayer` ignores this today: a wrong answer shows "Got it", which sends `skip_shaky` and moves on.
- Prefetch keeps the first 3 not-done topics drafted (`prefetch_buffer_indices`, `PREFETCH_BUFFER_SIZE = 3`). Every episode load and every `complete` schedules it.
- `POST /api/projects/{id}/lessons/{topic}/detour` with reason `"wrong"` returns a re-explanation plus a fresh `DetourCheck`. It refuses to rely on concepts the learner hasn't reached yet.
- `POST /api/projects/{id}/topics/{topic}/complete` marks the topic done and starts prefetch for the next topics.
- `POST /api/projects/{id}/reviews/{topic}` grades review answers into the topic's review card. It only accepts topics that are already done, and it returns 409 unless the request's `due` matches the stored card. `complete` creates that card with `start_card()`.
- Each topic has one lesson slot (`projects.lessons -> topic_id`). A topic drafted through `/api/lessons` holds a full lesson, not a reel.

## Approaches considered

1. **Feed page that wraps the existing `ReelPlayer`.** Chosen. It needs the least new code and reuses the tested player and every backend route. Its cost is a compact feed mode on the player.
2. **A new lightweight `FeedCard`.** A cleaner short-video feel, but it would duplicate the session, grading and detour logic in `ReelPlayer`. The two copies would drift apart.
3. **A feed toggle on the project page.** No new route, but it puts two layouts into a page that is already large, and it is harder to make full screen on phones.

## Design

### Entry and route

The project page gets a "Feed" button next to the roadmap. It links to `/dashboard/projects/[id]/feed`. Nothing is added to the sidebar.

### Layout

On phones, the feed is a full-screen vertical container with CSS scroll snap, one screen per topic. On desktop, it is a centered 9:16 column. Arrow keys and the scroll wheel move between screens.

### Order and start position

Topics follow roadmap order. The feed opens at the first topic not yet done. Finished topics sit above it. Scrolling up replays them without asking the question again.

### One screen

Each screen renders `ReelPlayer` with a new `feed` prop. In feed mode, it hides the stage chrome (lesson navigation, tutor entry, speed controls where they crowd the frame) and skips teach-back and reinforce. The sequence is reel, then the check question.

### Answer handling

Each topic screen is in one of these states:

```
locked      reached in order but not yet opened (the screen below the current one)
watching    reel playing
checking    question shown
detour(n)   wrong answer n of 2: re-explanation plus a fresh question from /detour
passed      answered right; topic completed
soft_passed second detour missed; topic completed and a missed review card written
done        topic was already done when the feed opened
```

- Detours use the session's own detour ladder, the one a wrong `check_answered` already opens. The feed does not keep a separate counter, so the lesson page sees the same state. (Our call.)
- Both reel checks gate the topic. The 2-detour cap counts across the whole topic, not per check.
- A right answer, on a check or on a detour check, moves on. Passing the second check calls `complete` and unlocks the next screen.
- A wrong answer shows the session detour on the same screen: re-explanation plus a fresh question, from `/detour` with reason `"wrong"`.
- A miss at the second rung is a soft pass. The feed stops climbing and calls `complete` with a new `soft_pass: true` flag. The backend then writes the new review card already rated "again", so the topic returns in reviews within about a day. This avoids the client reading the card's `due` to get past the 409 check. (Our call.) The next screen unlocks.
- Scrolling down past the current topic is blocked until it is `passed` or `soft_passed`. Scrolling up is always allowed.

Feed and lesson page share the same lesson session. A topic finished in either place shows as finished in the other.

### Video not rendered yet

In feed mode, `ReelPlayer` skips the render progress screen and goes straight to live play from scene data if the MP4 isn't ready. It does not swap mid-play. A later visit to that screen uses the MP4 once it exists. (Our call: a swap mid-sentence is jarring.)

The existing prefetch buffer already keeps the next 3 unfinished topics drafted, so the feed adds no prefetch of its own. To keep mounting cheap, only the current screen and the one on each side mount a `ReelPlayer`. Other screens are placeholders, because a mounted player drafts its reel and starts a render. (Our call.)

### Topics with a full lesson instead of a reel

The screen shows a card with that lesson's first check question and an "Open lesson" link. Answer handling is the same as above, with detours on the same `/detour` route.

### Sound

The first screen shows "Tap to start", because browsers block audio until the user taps. After that, a reel autoplays with sound when its screen snaps into view and pauses when it leaves.

### End and failure states

- After the last topic, a "Roadmap done" card links to the review page. (Our call.)
- If a topic's reel fails to draft, its screen shows an error card with a retry button and stays locked. (Our call.)

## Left to the builder

- How `feed` mode threads through `ReelPlayer`. A prop that changes which phases run is enough. Avoid a fork of the component.
- Exactly which chrome to hide in feed mode.
- How the feed tracks which screen is in view (IntersectionObserver is the obvious fit).
- Wiring `result.detour` into `ReelPlayer` for feed mode. Today it isn't wired, and a wrong answer falls through to `skip_shaky`.
