import type { BoardScene, PatternScene } from "./scene.ts";

export type Concept = {
  id: string;
  name: string;
  aliases?: string[];
  plain: string;
  analogy_seed: string;
  must_say: string;
};

export type Segment = {
  kind: "segment";
  title: string;
  prose: string;
  teaches: string[];
  uses: string[];
  scene: PatternScene | BoardScene;
  chunk?: string;
};

/** Public check: the server strips `answer` and `explanation` and grades through events. */
export type EpisodeCheck = {
  kind: "check";
  assesses: string[];
  question: string;
  options: string[];
  chunk?: string;
};

export type ShortCheck = {
  kind: "short";
  assesses: string[];
  prompt: string;
  rubric: string[];
  chunk?: string;
};

export type Teachback = { kind: "teachback"; prompt: string };

export type TimelineItem = Segment | EpisodeCheck | ShortCheck | Teachback;

/** One planned topic of a v3 lesson; its items arrive when the chunk is generated. */
export type ChunkPlan = {
  id: string;
  title: string;
  teaches: string[];
  assesses: string[];
};

/** Timeline range `[start, end)`. */
export type Chapter = { title: string; start: number; end: number };

export type Episode = {
  teaching_version: 2 | 3;
  objective: string;
  misconception: string;
  concepts: Concept[];
  prior: string[];
  timeline: TimelineItem[];
  sublessons?: Chapter[];
  chunks?: ChunkPlan[];
  next?: string[];
  pretest?: string;
};

export type Cursor = { index: number; beat: number };

export type ConceptStatus = "unseen" | "taught" | "shaky" | "demonstrated" | "mastered";

export type ConceptState = {
  status: ConceptStatus;
  lucky: boolean;
  rung: number;
  analogies: string[];
  misconception?: boolean;
};

export type Phase = "playing" | "check" | "short" | "detour" | "teachback" | "handoff" | "complete";

export type Session = {
  cursor: Cursor;
  furthest: number;
  phase: Phase;
  concepts: Record<string, ConceptState>;
  detour: { concept: string; rung: number; return_to: Cursor } | null;
};

export type EpisodeResponse = {
  episode: Episode;
  lesson_rev: string;
  session: Session;
  next_chunk?: string | null;
};

export type Rung = 1 | 2 | 3;

export type DetourReason = "lost" | "term" | "wrong" | "gap" | "doubt";

export type Analogy = {
  source: string;
  mapping: { from: string; to: string }[];
  breaks: string;
};

export type DetourCheck = {
  question: string;
  options: string[];
  explanation: string;
  answer: number;
};

export type Detour = {
  analogy: Analogy;
  scene: PatternScene | BoardScene;
  bridge: string;
  check?: DetourCheck;
};

export type ReteachNext = "resume" | { rung: number } | "handoff_offer";

export function isEpisode(lesson: unknown): lesson is Episode {
  const version =
    typeof lesson === "object" && lesson !== null
      ? (lesson as { teaching_version?: unknown }).teaching_version
      : undefined;
  return (version === 2 || version === 3) && Array.isArray((lesson as { timeline?: unknown }).timeline);
}

/** Chapters from `sublessons`, or the whole timeline as one. */
export function chaptersOf(episode: Episode): Chapter[] {
  const length = episode.timeline.length;
  if (episode.sublessons?.length) {
    return episode.sublessons.map((sub) => ({
      title: sub.title,
      start: Math.max(0, sub.start),
      end: Math.min(length, sub.end),
    }));
  }
  return [{ title: episode.objective, start: 0, end: length }];
}

export function chapterAt(episode: Episode, index: number): number {
  const found = chaptersOf(episode).findIndex((chapter) => index >= chapter.start && index < chapter.end);
  return found < 0 ? 0 : found;
}

/** Concepts the chapter's segments teach, in teaching order. */
export function conceptsInChapter(episode: Episode, chapter: Chapter): Concept[] {
  const byId = new Map(episode.concepts.map((concept) => [concept.id, concept]));
  const out: Concept[] = [];
  for (const item of episode.timeline.slice(chapter.start, chapter.end)) {
    if (item.kind !== "segment") continue;
    for (const id of item.teaches) {
      const concept = byId.get(id);
      if (concept && !out.includes(concept)) out.push(concept);
    }
  }
  return out;
}

export type TopicStatus = "done" | "current" | "upcoming";

export type Topic = { id: string; title: string; status: TopicStatus };

/** The lesson's ordered topics: v3 plan chunks, else chapters, else segments. */
export function topicsOf(episode: Episode, index: number): Topic[] {
  const { timeline } = episode;
  const status = (i: number, current: number): TopicStatus =>
    i < current ? "done" : i === current ? "current" : "upcoming";
  if (episode.chunks?.length) {
    let current = 0;
    for (let i = Math.min(index, timeline.length - 1); i >= 0; i--) {
      const entry = timeline[i];
      const id = entry.kind === "teachback" ? undefined : entry.chunk;
      const found = episode.chunks.findIndex((chunk) => chunk.id === id);
      if (found >= 0) {
        current = found;
        break;
      }
    }
    return episode.chunks.map((chunk, i) => ({
      id: chunk.id,
      title: chunk.title,
      status: status(i, current),
    }));
  }
  const chapters = chaptersOf(episode);
  const ranges =
    chapters.length > 1
      ? chapters
      : timeline.flatMap((entry, start) => (entry.kind === "segment" ? [{ title: entry.title, start }] : []));
  const current = Math.max(0, ranges.filter((range) => range.start <= index).length - 1);
  return ranges.map((range, i) => ({
    id: String(range.start),
    title: range.title,
    status: status(i, current),
  }));
}
