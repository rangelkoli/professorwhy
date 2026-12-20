import type {
  Chapter,
  Cursor,
  Detour,
  DetourReason,
  Episode,
  EpisodeResponse,
  Phase,
  ReteachNext,
  Rung,
  Session,
  TimelineItem,
} from "./episode.ts";

export type Mode =
  | "loading"
  | "playing"
  | "paused"
  | "check"
  | "feedback"
  | "short"
  | "detour"
  | "detour_check"
  | "teachback"
  | "complete"
  | "handoff";

type Kind = TimelineItem["kind"];

export type DetourState = {
  concept: string;
  rung: Rung;
  reason: DetourReason;
  returnTo: Cursor;
  /** Mode to come back to: `playing` replays the segment, `check`/`teachback` reopen the slot. */
  returnMode: Mode;
  /** How far into the beat the learner was when confused. */
  progress: number;
  data: Detour | null;
  wrongChoice?: number;
  missingIdea?: string;
  /** The learner's own words when `reason` is `doubt`. */
  question?: string;
};

export type Feedback = {
  correct: boolean;
  explanation: string;
  choice: number;
  confidence?: "guessing" | "fairly_sure" | "certain";
};

export type Reteach = {
  correct: boolean;
  explanation: string;
  next: ReteachNext;
};

export type PlayerState = {
  cursor: Cursor;
  /** Progress through `cursor.beat`, 0..1. */
  progress: number;
  mode: Mode;
  heard: Set<string>;
  detour: DetourState | null;
  feedback: Feedback | null;
  reteach: Reteach | null;
  rate: number;
  /** Bumped whenever the main board must remount at `cursor`. */
  take: number;
};

export type PlayerEvent =
  /** `kind` is the item at the session cursor; `returnKind` the item at an open detour's `return_to`. */
  | { type: "load"; session: Session; kind?: Kind; returnKind?: Kind }
  | { type: "toggle" }
  | { type: "pause" }
  | { type: "rate"; rate: number }
  | { type: "beatHeard"; index: number; beat: number; progress: number }
  /** Moves past the item at `index`; `next` is the kind of the following item. */
  | { type: "segmentEnded"; index: number; next?: Kind }
  | { type: "seek"; cursor: Cursor; kind: Kind }
  | {
      type: "confused";
      concept: string;
      reason: DetourReason;
      rung?: Rung;
      wrongChoice?: number;
      missingIdea?: string;
      question?: string;
    }
  | { type: "detourReady"; data: Detour }
  | { type: "detourEnded" }
  | { type: "detourReplay" }
  | { type: "reteachAnswered"; reteach: Reteach }
  | { type: "detourDone"; cursor?: Cursor }
  | { type: "answer"; feedback: Feedback }
  | { type: "teachbackGraded"; mastered: boolean }
  | { type: "handoff" };

export const HEARD_AT = 0.8;

export const beatKey = (index: number, beat: number) => `${index}.${beat}`;

export const initialPlayer: PlayerState = {
  cursor: { index: 0, beat: 0 },
  progress: 0,
  mode: "loading",
  heard: new Set(),
  detour: null,
  feedback: null,
  reteach: null,
  rate: 1,
  take: 0,
};

export function modeFor(kind: Kind | undefined): Mode {
  if (kind === "check") return "check";
  if (kind === "short") return "short";
  if (kind === "teachback") return "teachback";
  if (kind === "segment") return "playing";
  return "complete";
}

const PHASE_MODE: Record<Phase, Mode> = {
  playing: "playing",
  check: "check",
  short: "short",
  detour: "detour",
  teachback: "teachback",
  handoff: "handoff",
  complete: "complete",
};

export function canSeek(session: Pick<Session, "furthest">, index: number): boolean {
  return index >= 0 && index <= session.furthest;
}

/** The next item is reachable while stepping out of a segment, before its done event lands. */
export function canSeekFrom(
  session: Pick<Session, "furthest">,
  from: Cursor,
  fromKind: Kind | undefined,
  toIndex: number,
): boolean {
  if (canSeek(session, toIndex)) return true;
  return fromKind === "segment" && toIndex === from.index + 1;
}

/** Appends newly generated chunk items without replacing an already loaded timeline prefix. */
export function mergeEpisode(prev: Episode, data: EpisodeResponse): Episode {
  const have = prev.timeline.length;
  const timeline =
    data.episode.timeline.length > have
      ? [...prev.timeline, ...data.episode.timeline.slice(have)]
      : prev.timeline;
  return { ...prev, ...data.episode, timeline };
}

/** Where to pick up after a detour: one beat back when confusion came early in the beat. */
export function resumeCursor(returnTo: Cursor, progress: number): Cursor {
  if (progress < 0.3 && returnTo.beat > 0) return { index: returnTo.index, beat: returnTo.beat - 1 };
  return { ...returnTo };
}

/** Where a doubt resumes: the same beat if barely heard, else the next beat, else the segment is done. */
export function doubtResume(returnTo: Cursor, progress: number, beats: number): { cursor: Cursor } | "segmentEnd" {
  if (progress < HEARD_AT) return { cursor: { ...returnTo } };
  if (returnTo.beat + 1 >= beats) return "segmentEnd";
  return { cursor: { index: returnTo.index, beat: returnTo.beat + 1 } };
}

/** Segment indices in `chapter` with at least one beat not yet heard. */
export function unheardSegments(state: Pick<PlayerState, "heard">, chapter: Chapter, episode: Episode): number[] {
  const out: number[] = [];
  for (let index = chapter.start; index < chapter.end; index++) {
    const item = episode.timeline[index];
    if (item?.kind !== "segment") continue;
    const beats = item.scene.beats.length;
    for (let beat = 0; beat < beats; beat++) {
      if (!state.heard.has(beatKey(index, beat))) {
        out.push(index);
        break;
      }
    }
  }
  return out;
}

export function nextRung(rung: number): Rung | null {
  return rung >= 3 ? null : ((rung + 1) as Rung);
}

export function playerReducer(state: PlayerState, event: PlayerEvent): PlayerState {
  switch (event.type) {
    case "load": {
      const { session } = event;
      const mode =
        session.phase === "playing" ? (event.kind ? modeFor(event.kind) : "loading") : PHASE_MODE[session.phase];
      const detour = session.detour
        ? {
            concept: session.detour.concept,
            rung: Math.min(3, Math.max(1, session.detour.rung)) as Rung,
            reason: "lost" as const,
            returnTo: session.detour.return_to,
            returnMode: modeFor(event.returnKind ?? "segment"),
            progress: 1,
            data: null,
          }
        : null;
      return {
        ...state,
        cursor: session.cursor,
        progress: 0,
        mode: detour ? "detour" : mode,
        detour,
        feedback: null,
        reteach: null,
        take: state.take + 1,
      };
    }
    case "toggle":
      if (state.mode === "playing") return { ...state, mode: "paused" };
      if (state.mode === "paused") return { ...state, mode: "playing" };
      return state;
    case "pause":
      return state.mode === "playing" ? { ...state, mode: "paused" } : state;
    case "rate":
      return { ...state, rate: event.rate };
    case "beatHeard": {
      const key = beatKey(event.index, event.beat);
      const heard = event.progress >= HEARD_AT && !state.heard.has(key) ? new Set(state.heard).add(key) : state.heard;
      const moved = state.cursor.index !== event.index || state.cursor.beat !== event.beat;
      if (heard === state.heard && !moved && Math.abs(state.progress - event.progress) < 0.02) return state;
      return {
        ...state,
        heard,
        cursor: { index: event.index, beat: event.beat },
        progress: event.progress,
      };
    }
    case "segmentEnded":
      if (event.index !== state.cursor.index) return state;
      return {
        ...state,
        cursor: { index: event.index + 1, beat: 0 },
        progress: 0,
        mode: modeFor(event.next),
        feedback: null,
        take: state.take + 1,
      };
    case "seek":
      return {
        ...state,
        cursor: event.cursor,
        progress: 0,
        mode: modeFor(event.kind),
        feedback: null,
        take: state.take + 1,
      };
    case "confused": {
      const prior = state.detour;
      const returnMode: Mode =
        state.mode === "feedback" || state.mode === "check"
          ? "check"
          : state.mode === "short"
            ? "short"
            : state.mode === "teachback"
              ? "teachback"
              : "playing";
      return {
        ...state,
        mode: "detour",
        reteach: null,
        feedback: null,
        detour: {
          concept: event.concept,
          rung: event.rung ?? 1,
          reason: event.reason,
          returnTo: prior?.returnTo ?? state.cursor,
          returnMode: prior?.returnMode ?? returnMode,
          progress: prior?.progress ?? state.progress,
          data: null,
          wrongChoice: event.wrongChoice ?? prior?.wrongChoice,
          missingIdea: event.missingIdea ?? prior?.missingIdea,
          question: event.question ?? prior?.question,
        },
      };
    }
    case "detourReady":
      return state.detour ? { ...state, detour: { ...state.detour, data: event.data } } : state;
    case "detourEnded":
      return state.mode === "detour" ? { ...state, mode: "detour_check" } : state;
    case "detourReplay":
      return state.detour && state.mode === "detour_check" ? { ...state, mode: "detour", reteach: null } : state;
    case "reteachAnswered":
      return { ...state, reteach: event.reteach };
    case "detourDone": {
      const detour = state.detour;
      if (!detour) return state;
      const backUp = detour.returnMode === "playing" && detour.reason !== "doubt";
      return {
        ...state,
        cursor: event.cursor ?? (backUp ? resumeCursor(detour.returnTo, detour.progress) : detour.returnTo),
        progress: 0,
        mode: detour.returnMode,
        detour: null,
        reteach: null,
        take: state.take + 1,
      };
    }
    case "answer":
      return { ...state, mode: "feedback", feedback: event.feedback };
    case "teachbackGraded":
      return event.mastered ? { ...state, mode: "complete" } : state;
    case "handoff":
      return { ...state, mode: "handoff" };
  }
}
