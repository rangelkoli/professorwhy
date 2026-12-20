import { TEACHING_VERSION } from "./canvas.ts";
import type { CanvasDoc, CanvasElement, CanvasOp, CanvasPhase, CanvasState, CanvasObjective } from "@/lib/canvas";
import type { Scene } from "@/lib/scene";
import type { Detour, DetourReason, Episode, EpisodeResponse, Rung, Session } from "@/lib/episode";

export type LessonPart = { prose: string; scene?: Scene; teachBack?: string };
export type LessonCheck = { question: string; options: string[]; explanation: string; answer: number };
export type Sublesson = {
  title: string;
  objective: string;
  misconception: string;
  parts: LessonPart[];
  check: LessonCheck[];
};
export type Lesson = {
  teaching_version?: number;
  objective: string;
  misconception: string;
  parts?: LessonPart[];
  check?: LessonCheck[];
  sublessons?: Sublesson[];
  next?: string[];
};

export type LessonTopic = { title: string; objective: string; known: boolean };

export type LessonSpeed = { ttftMs: number; tokens: number; tokPerSec?: number };

export type LessonSection = {
  title?: string;
  objective: string;
  misconception: string;
  parts: LessonPart[];
  check: LessonCheck[];
  next?: string[];
};

export type DraftSublesson = {
  title?: string;
  objective?: string;
  misconception?: string;
  parts?: LessonPart[];
  check?: LessonCheck[];
};

/** The lesson as far as it has been written: only values the model has finished. */
export type LessonDraft = {
  objective?: string;
  misconception?: string;
  parts?: LessonPart[];
  check?: LessonCheck[];
  sublessons?: DraftSublesson[];
  next?: string[];
};

export function isDeep(lesson: { sublessons?: unknown[] }): boolean {
  return Boolean(lesson.sublessons?.length);
}

/** A standard lesson is one section; a deep lesson is one section per sublesson. */
export function sectionsOf(lesson: Lesson | LessonDraft): LessonSection[] {
  if (Array.isArray(lesson.sublessons)) {
    return lesson.sublessons.map((sub) => ({
      title: sub.title,
      objective: sub.objective ?? "",
      misconception: sub.misconception ?? "",
      parts: sub.parts ?? [],
      check: sub.check ?? [],
      next: lesson.next,
    }));
  }
  return [
    {
      objective: lesson.objective ?? "",
      misconception: lesson.misconception ?? "",
      parts: lesson.parts ?? [],
      check: lesson.check ?? [],
      next: lesson.next,
    },
  ];
}

export function hasCards(section: LessonSection): boolean {
  return Boolean(section.objective || section.misconception) || section.parts.length > 0;
}

export function draftSectionIndex(sections: LessonSection[]): number {
  for (let index = sections.length - 1; index >= 0; index--) {
    if (hasCards(sections[index])) return index;
  }
  return 0;
}

/** Questions the lesson leaves the learner wanting to ask. Lessons stored before they existed get these. */
export function suggestions(lesson: { next?: string[] }, title: string): string[] {
  if (lesson.next?.length) return lesson.next;
  return [
    `Explain ${title} again with a different example.`,
    `What is a common mistake with ${title}?`,
    `What should I learn after ${title}?`,
  ];
}

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

const SPACE = /\s/;

function skipSpace(text: string, i: number): number {
  while (i < text.length && SPACE.test(text[i])) i++;
  return i;
}

/** Where the JSON value starting at `i` ends, or -1 when the text stops inside it. */
function valueEnd(text: string, i: number): number {
  const open = text[i];
  if (open === '"') {
    for (i++; i < text.length; i++) {
      if (text[i] === "\\") i++;
      else if (text[i] === '"') return i + 1;
    }
    return -1;
  }
  if (open === "{" || open === "[") {
    const close = open === "{" ? "}" : "]";
    let depth = 0;
    for (; i < text.length; i++) {
      if (text[i] === '"') {
        for (i++; i < text.length && text[i] !== '"'; i++) if (text[i] === "\\") i++;
        if (i >= text.length) return -1;
      } else if (text[i] === open) depth++;
      else if (text[i] === close && --depth === 0) return i + 1;
    }
    return -1;
  }
  while (i < text.length && !",}] \n\r\t".includes(text[i])) i++;
  return i;
}

function parsed<T>(text: string, start: number, end: number): T | undefined {
  try {
    return JSON.parse(text.slice(start, end)) as T;
  } catch {
    return undefined;
  }
}

/** Finished elements by `start:end`, so a value already read keeps its identity as the text grows. */
type Finished = Map<string, unknown>;

/** The complete elements of the array whose `[` is at `start`. */
function elements<T>(text: string, start: number, end: number, finished: Finished): T[] {
  const items: T[] = [];
  for (let i = skipSpace(text, start + 1); i < end && text[i] === "{"; ) {
    const itemEnd = valueEnd(text, i);
    if (itemEnd < 0) break;
    const key = `${i}:${itemEnd}`;
    let item = finished.get(key) as T | undefined;
    if (item === undefined) {
      item = parsed<T>(text, i, itemEnd);
      if (item !== undefined) finished.set(key, item);
    }
    if (item !== undefined) items.push(item);
    i = skipSpace(text, itemEnd);
    if (text[i] !== ",") break;
    i = skipSpace(text, i + 1);
  }
  return items;
}

function readSublesson(text: string, start: number, end: number, finished: Finished): DraftSublesson {
  const sub: DraftSublesson = { parts: [], check: [] };
  let i = skipSpace(text, start + 1);
  while (i < end && text[i] === '"') {
    const keyEnd = valueEnd(text, i);
    if (keyEnd < 0) break;
    const key = parsed<string>(text, i, keyEnd);
    i = skipSpace(text, keyEnd);
    if (text[i] !== ":" || key === undefined) break;
    i = skipSpace(text, i + 1);
    const itemEnd = valueEnd(text, i);
    if (key === "parts" || key === "check") {
      if (text[i] === "[") {
        const items = elements(text, i, itemEnd < 0 ? end : itemEnd, finished);
        if (key === "parts") sub.parts = items as LessonPart[];
        else sub.check = items as LessonCheck[];
      }
    } else if (itemEnd >= 0 && (key === "title" || key === "objective" || key === "misconception")) {
      const value = parsed<string>(text, i, itemEnd);
      if (typeof value === "string") sub[key] = value;
    }
    if (itemEnd < 0) break;
    i = skipSpace(text, itemEnd);
    if (text[i] !== ",") break;
    i = skipSpace(text, i + 1);
  }
  return sub;
}

/** Finished sublessons plus the one still being written, with its finished parts and checks. */
function sublessonsIn(text: string, start: number, end: number, finished: Finished): DraftSublesson[] {
  const items: DraftSublesson[] = [];
  for (let i = skipSpace(text, start + 1); i < end && text[i] === "{"; ) {
    const itemEnd = valueEnd(text, i);
    items.push(readSublesson(text, i, itemEnd < 0 ? end : Math.min(itemEnd, end), finished));
    if (itemEnd < 0) break;
    i = skipSpace(text, itemEnd);
    if (text[i] !== ",") break;
    i = skipSpace(text, i + 1);
  }
  return items;
}

/**
 * Reads a lesson out of the text written so far. Only finished values count: a string once its quote
 * closes, a part or check once its closing brace arrives. Safe to call at any split point. Pass the
 * same `finished` map for each longer prefix of one text to get back the same objects for finished elements.
 */
export function readDraft(text: string, finished: Finished = new Map()): LessonDraft {
  const draft: LessonDraft = { parts: [], check: [] };
  let i = skipSpace(text, 0);
  if (text[i] !== "{") return draft;
  i = skipSpace(text, i + 1);
  while (i < text.length && text[i] === '"') {
    const keyEnd = valueEnd(text, i);
    if (keyEnd < 0) break;
    const key = parsed<string>(text, i, keyEnd);
    i = skipSpace(text, keyEnd);
    if (text[i] !== ":" || key === undefined) break;
    i = skipSpace(text, i + 1);
    const end = valueEnd(text, i);
    if (key === "parts" || key === "check") {
      // An unfinished array still yields the elements inside it that are finished.
      if (text[i] === "[") {
        const items = elements(text, i, end < 0 ? text.length : end, finished);
        if (key === "parts") draft.parts = items as LessonPart[];
        else draft.check = items as LessonCheck[];
      }
    } else if (key === "sublessons") {
      if (text[i] === "[") {
        draft.sublessons = sublessonsIn(text, i, end < 0 ? text.length : end, finished);
      }
    } else if (end >= 0 && (key === "objective" || key === "misconception")) {
      const value = parsed<string>(text, i, end);
      if (typeof value === "string") draft[key] = value;
    }
    if (end < 0) break;
    i = skipSpace(text, end);
    if (text[i] !== ",") break;
    i = skipSpace(text, i + 1);
  }
  return draft;
}

type Handlers = {
  onLesson: (draft: LessonDraft) => void;
  onReset: () => void;
  onDone: (lesson: Lesson) => void;
  onError: (message: string) => void;
  onSpeed?: (speed: LessonSpeed | null) => void;
};

/** One `event:`/`data:` block, or null for a keepalive or a block with no data. */
function readEvent(block: string): { event: string; data: string } | null {
  let event = "message";
  const data: string[] = [];
  for (const line of block.split("\n")) {
    if (line.startsWith(":")) continue;
    if (line.startsWith("event:")) event = line.slice("event:".length).trim();
    else if (line.startsWith("data:")) data.push(line.slice("data:".length).trimStart());
  }
  return data.length > 0 ? { event, data: data.join("\n") } : null;
}

type Event = { event: string; data: string };

export class StreamHttpError extends Error {
  status: number;

  constructor(status: number) {
    super(`Could not reach the server (${status})`);
    this.status = status;
  }
}

/** The events a streaming endpoint sends, one block at a time. Throws unless the caller aborted. */
export async function* streamEvents(
  token: string,
  path: string,
  body: unknown,
  signal: AbortSignal,
  onOpen?: () => void,
): AsyncGenerator<Event> {
  const res = await fetch(`${API_URL}${path}`, {
    method: "POST",
    headers: { ...auth(token), "Content-Type": "application/json", Accept: "text/event-stream" },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok || !res.body) throw new StreamHttpError(res.status);
  onOpen?.();

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      for (let cut = buffer.indexOf("\n\n"); cut !== -1; cut = buffer.indexOf("\n\n")) {
        const event = readEvent(buffer.slice(0, cut));
        buffer = buffer.slice(cut + 2);
        if (event) yield event;
      }
    }
  } finally {
    void reader.cancel().catch(() => {});
  }
}

/** Drafts the lesson on one topic, reporting the cards as they are written. */
export async function draftLessonStream(
  token: string,
  projectId: string,
  topicId: string,
  goal: string,
  topic: LessonTopic,
  handlers: Handlers,
  signal: AbortSignal,
): Promise<void> {
  let written = "";
  let finished: Finished = new Map();
  // One draft per frame: a lesson arrives in thousands of deltas.
  let frame: number | undefined;
  const flush = () => {
    if (frame === undefined) return;
    cancelAnimationFrame(frame);
    frame = undefined;
    handlers.onLesson(readDraft(written, finished));
  };
  try {
    const body = { project_id: projectId, topic_id: topicId, goal, topic };
    for await (const { event, data } of streamEvents(token, "/api/lessons/stream", body, signal)) {
      if (event === "reset") {
        if (frame !== undefined) cancelAnimationFrame(frame);
        frame = undefined;
      } else if (event === "done" || event === "error") flush();
      if (event === "delta") {
        written += (JSON.parse(data) as { text: string }).text;
        if (typeof requestAnimationFrame !== "function") handlers.onLesson(readDraft(written, finished));
        else
          frame ??= requestAnimationFrame(() => {
            frame = undefined;
            handlers.onLesson(readDraft(written, finished));
          });
      } else if (event === "speed") {
        const raw = JSON.parse(data) as { ttft_ms: number; tokens: number; tok_per_sec?: number };
        handlers.onSpeed?.({
          ttftMs: raw.ttft_ms,
          tokens: raw.tokens,
          ...(raw.tok_per_sec === undefined ? {} : { tokPerSec: raw.tok_per_sec }),
        });
      } else if (event === "reset") {
        written = "";
        finished = new Map();
        handlers.onReset();
        handlers.onSpeed?.(null);
      } else if (event === "done") {
        handlers.onDone(JSON.parse(data) as Lesson);
        return;
      } else if (event === "error") {
        handlers.onError((JSON.parse(data) as { message: string }).message);
        return;
      }
    }
    flush();
    handlers.onError("The lesson stopped before it was finished");
  } catch (error) {
    if (!signal.aborted) {
      flush();
      handlers.onError(error instanceof Error ? error.message : "Request failed");
    }
  } finally {
    if (frame !== undefined) cancelAnimationFrame(frame);
  }
}

export type TopicCompletion = { review_due?: Record<string, string> };

export async function completeTopic(
  token: string,
  projectId: string,
  topicId: string,
  softPass = false,
): Promise<TopicCompletion> {
  const res = await fetch(
    `${API_URL}/api/projects/${projectId}/topics/${encodeURIComponent(topicId)}/complete`,
    {
      method: "POST",
      headers: softPass ? { ...auth(token), "Content-Type": "application/json" } : auth(token),
      ...(softPass ? { body: JSON.stringify({ soft_pass: true }) } : {}),
    },
  );
  if (!res.ok) throw new Error(`Could not complete this topic (${res.status})`);
  return (await res.json()) as TopicCompletion;
}

export type Confidence = "guessing" | "fairly_sure" | "certain";

export async function saveCheckAttempt(
  token: string,
  projectId: string,
  topicId: string,
  body: { section: number; question: number; choice: number; confidence: Confidence },
): Promise<{ correct: boolean }> {
  const res = await fetch(
    `${API_URL}/api/projects/${projectId}/lessons/${encodeURIComponent(topicId)}/checks`,
    {
      method: "POST",
      headers: { ...auth(token), "Content-Type": "application/json" },
      body: JSON.stringify(body),
    },
  );
  if (!res.ok) throw new Error(`Could not save this answer (${res.status})`);
  return (await res.json()) as { correct: boolean };
}

export type ReviewState = "learning" | "solid" | "fading" | "lapsed";

export type ReviewQuestion = {
  topic_id: string;
  title: string;
  section: number;
  index: number;
  question: string;
  options: string[];
  explanation: string;
  answer: number;
  scene?: Scene | null;
};

export type ReviewRecall = { section: number; prompt: string };

export type Preparation = { explanation: string; example: string; why?: string; scene?: Scene | null };

export async function loadPreparation(
  token: string, projectId: string, topicId: string, section: number, signal: AbortSignal,
): Promise<Preparation> {
  const res = await fetch(
    `${API_URL}/api/projects/${projectId}/lessons/${encodeURIComponent(topicId)}/prepare/${section}`,
    { method: "POST", headers: auth(token), signal },
  );
  if (!res.ok) throw new Error("Could not prepare lesson");
  return res.json();
}

export type ReviewTopic = {
  preparation_section?: number | null;
  topic_id: string;
  title: string;
  state: ReviewState;
  due: string | null;
  recall: ReviewRecall | null;
  checks: ReviewQuestion[];
  scene?: Scene | null;
};

export type ReviewQueue = { topics: ReviewTopic[] };

export class ReviewQueueError extends Error {
  status: number;

  constructor(status: number) {
    super(`Could not load the review queue (${status})`);
    this.status = status;
  }
}

export async function loadReviewQueue(
  token: string,
  projectId: string,
  limit = 3,
): Promise<ReviewQueue> {
  const res = await fetch(`${API_URL}/api/projects/${projectId}/review-queue?limit=${limit}`, {
    headers: auth(token),
    cache: "no-store",
  });
  if (!res.ok) throw new ReviewQueueError(res.status);
  return (await res.json()) as ReviewQueue;
}

export type ReviewSubmitBody = {
  due: string | null;
  recall: { section: number; text: string } | null;
  checks: { section: number; question: number; choice: number; confidence: Confidence }[];
};

export type ReviewRating = "again" | "hard" | "good";

export type ReviewSubmitResult = {
  checks: { correct: boolean }[];
  recall: { score: number; ideas: TeachBackIdea[]; followUp: string | null } | null;
  rating: ReviewRating;
  next_due: string;
};

/** 409 means the due time moved since the queue loaded; 502 means grading failed and a retry may work. */
export class ReviewSubmitError extends Error {
  status: number;

  constructor(status: number) {
    super(`Could not submit this review (${status})`);
    this.status = status;
  }
}

export async function submitReview(
  token: string,
  projectId: string,
  topicId: string,
  body: ReviewSubmitBody,
): Promise<ReviewSubmitResult> {
  const res = await fetch(`${API_URL}/api/projects/${projectId}/reviews/${encodeURIComponent(topicId)}`, {
    method: "POST",
    headers: { ...auth(token), "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new ReviewSubmitError(res.status);
  const raw = (await res.json()) as {
    checks: { correct: boolean }[];
    recall: { score: number; ideas: TeachBackIdea[]; follow_up?: string | null } | null;
    rating: ReviewRating;
    next_due: string;
  };
  return {
    checks: raw.checks,
    recall: raw.recall
      ? {
          score: raw.recall.score,
          ideas: raw.recall.ideas,
          followUp: raw.recall.follow_up ?? null,
        }
      : null,
    rating: raw.rating,
    next_due: raw.next_due,
  };
}

export type TeachBackIdea = { idea: string; status: "present" | "missing" | "contradicted" };

export type TeachBackResult = {
  score: number;
  ideas: TeachBackIdea[];
  followUp: string | null;
  session?: Session;
};

export async function gradeTeachBack(
  token: string,
  body: {
    project_id: string;
    topic_id: string;
    section: number;
    text: string;
    peeked: boolean;
  },
  signal?: AbortSignal,
): Promise<TeachBackResult> {
  const res = await fetch(`${API_URL}/api/lessons/teachback`, {
    method: "POST",
    headers: { ...auth(token), "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok) throw new Error(`Could not grade this explanation (${res.status})`);
  const raw = (await res.json()) as {
    score: number;
    ideas: TeachBackIdea[];
    follow_up?: string | null;
    session?: Session;
  };
  return {
    score: raw.score,
    ideas: raw.ideas,
    followUp: raw.follow_up ?? null,
    ...(raw.session ? { session: raw.session } : {}),
  };
}

export type AskCard = "instruction" | "check" | "teachBack";

/** Where a new question lands: a picked part starts a new thread, otherwise this section's latest doubt. */
export function nextAskTarget(
  asks: { id: number; section: number; turns: unknown[] }[],
  section: number,
  picked: boolean,
): { threadId: number; index: number } | null {
  if (picked) return null;
  const latest = [...asks].reverse().find((thread) => thread.section === section);
  return latest ? { threadId: latest.id, index: latest.turns.length } : null;
}

export type AskBody = {
  project_id: string;
  topic_id: string;
  question: string;
  card?: AskCard;
  explain?: boolean;
  section?: number;
  prose?: string;
  history?: { question: string; answer: string }[];
};

/** Asks one question about a part of the lesson, reporting the answer as it is written. */
export async function askLessonStream(
  token: string,
  body: AskBody,
  handlers: {
    onDelta: (text: string) => void;
    onDone: () => void;
    onError: (message: string) => void;
  },
  signal: AbortSignal,
): Promise<void> {
  try {
    for await (const { event, data } of streamEvents(token, "/api/lessons/ask", body, signal)) {
      if (event === "delta") {
        handlers.onDelta((JSON.parse(data) as { text: string }).text);
      } else if (event === "done") {
        handlers.onDone();
        return;
      } else if (event === "error") {
        handlers.onError((JSON.parse(data) as { message: string }).message);
        return;
      }
    }
    handlers.onError("The answer stopped before it was finished");
  } catch (error) {
    if (!signal.aborted) {
      handlers.onError(error instanceof Error ? error.message : "Request failed");
    }
  }
}


export type TutorMessage = { role: "user" | "assistant"; content: string };

export async function loadTutor(
  token: string,
  projectId: string,
  topicId: string,
): Promise<TutorMessage[]> {
  const res = await fetch(
    `${API_URL}/api/projects/${projectId}/topics/${encodeURIComponent(topicId)}/tutor`,
    { headers: auth(token), cache: "no-store" },
  );
  if (!res.ok) throw new Error(`Could not load this lesson (${res.status})`);
  return ((await res.json()) as { messages: TutorMessage[] }).messages;
}

export function tutorNeedsRecap(
  doc: CanvasDoc,
  history: TutorMessage[],
  complete: boolean,
): boolean {
  return (
    history.length > 0 &&
    !complete &&
    doc.phase !== "done" &&
    (doc.teaching_version ?? 0) < TEACHING_VERSION
  );
}

export async function transcribe(token: string, audio: Blob): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 60_000);
  try {
    const res = await fetch(`${API_URL}/api/stt`, {
      method: "POST",
      headers: { ...auth(token), "Content-Type": audio.type || "audio/webm" },
      body: audio,
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(
        res.status === 503 ? "Voice input is not available" : `Could not transcribe (${res.status})`,
      );
    }
    return ((await res.json()) as { text: string }).text;
  } catch (error) {
    if (controller.signal.aborted) throw new Error("Transcription timed out");
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

export async function loadCanvas(token: string, projectId: string, topicId: string): Promise<CanvasDoc> {
  const res = await fetch(
    `${API_URL}/api/projects/${projectId}/topics/${encodeURIComponent(topicId)}/canvas`,
    { headers: auth(token), cache: "no-store" },
  );
  if (!res.ok) throw new Error(`Could not load the board (${res.status})`);
  return (await res.json()) as CanvasDoc;
}

export async function postCanvasOps(
  token: string,
  projectId: string,
  topicId: string,
  ops: CanvasOp[],
): Promise<{ version: number; elements: CanvasElement[]; phase: CanvasPhase; objectives: CanvasObjective[]; teaching_version?: number }> {
  const res = await fetch(
    `${API_URL}/api/projects/${projectId}/topics/${encodeURIComponent(topicId)}/canvas/ops`,
    {
      method: "POST",
      headers: { ...auth(token), "Content-Type": "application/json" },
      body: JSON.stringify({ ops }),
    },
  );
  if (!res.ok) throw new Error(`Could not save the board (${res.status})`);
  return await res.json();
}

export async function tutorStream(
  token: string,
  projectId: string,
  topicId: string,
  message: string,
  handlers: {
    onDelta: (text: string) => void;
    onCanvas?: (ops: CanvasOp[], version: number) => void;
    onState?: (state: CanvasState) => void;
    onDone: (complete: boolean) => void;
    onError: (message: string) => void;
  },
  signal: AbortSignal,
  recap = false,
): Promise<void> {
  try {
    for await (const { event, data } of streamEvents(
      token,
      `/api/projects/${projectId}/topics/${encodeURIComponent(topicId)}/tutor/stream`,
      recap ? { message, recap: true } : { message },
      signal,
    )) {
      const parsed = JSON.parse(data) as {
        text?: string;
        message?: string;
        complete?: boolean;
        version?: number;
        ops?: CanvasOp[];
        phase?: CanvasPhase;
        objectives?: CanvasObjective[];
      };
      if (event === "delta" && parsed.text) {
        handlers.onDelta(parsed.text);
      } else if (event === "canvas" && parsed.ops) {
        handlers.onCanvas?.(parsed.ops, parsed.version ?? 0);
      } else if (event === "state" && parsed.phase && parsed.objectives) {
        handlers.onState?.({
          version: parsed.version,
          phase: parsed.phase,
          objectives: parsed.objectives,
          complete: Boolean(parsed.complete),
        });
      } else if (event === "done") {
        handlers.onDone(Boolean(parsed.complete));
        return;
      } else if (event === "error") {
        handlers.onError(parsed.message ?? "Could not generate a reply");
        return;
      }
    }
    handlers.onError("The reply stopped before it finished");
  } catch (error) {
    if (!signal.aborted) {
      handlers.onError(error instanceof Error ? error.message : "Request failed");
    }
  }
}

export class LessonHttpError extends Error {
  status: number;

  constructor(status: number, what: string) {
    super(`Could not ${what} (${status})`);
    this.status = status;
  }
}

const lessonPath = (projectId: string, topicId: string) =>
  `${API_URL}/api/projects/${projectId}/lessons/${encodeURIComponent(topicId)}`;

async function postJson<T>(token: string, url: string, body: unknown, what: string): Promise<T> {
  const res = await fetch(url, {
    method: "POST",
    headers: { ...auth(token), "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new LessonHttpError(res.status, what);
  return (await res.json()) as T;
}

/** 404 when there is no lesson yet, 422 when the stored lesson predates episodes. */
export async function loadEpisode(token: string, projectId: string, topicId: string): Promise<EpisodeResponse> {
  const res = await fetch(`${lessonPath(projectId, topicId)}/episode`, { headers: auth(token), cache: "no-store" });
  if (!res.ok) throw new LessonHttpError(res.status, "load this lesson");
  return (await res.json()) as EpisodeResponse;
}

export type LessonEventBody = { client_id: string; lesson_rev: string; type: string; payload: Record<string, unknown> };

/** 409 means the lesson changed under the learner; 422 an event the session does not allow now. */
export function postLessonEvent<R = Record<string, unknown>>(
  token: string,
  projectId: string,
  topicId: string,
  body: LessonEventBody,
): Promise<{ session: Session; result?: R }> {
  return postJson(token, `${lessonPath(projectId, topicId)}/events`, body, "save your progress");
}

export type DetourBody = {
  lesson_rev: string;
  index: number;
  beat: number;
  reason: DetourReason;
  level: Rung;
  concept_id?: string;
  wrong_choice?: number;
  missing_idea?: string;
  question?: string;
  heard: [number, number][];
};

export function requestDetour(token: string, projectId: string, topicId: string, body: DetourBody): Promise<Detour> {
  return postJson(token, `${lessonPath(projectId, topicId)}/detour`, body, "find a simpler take");
}

export type ShortGradeResult = {
  correct: boolean;
  ideas: TeachBackIdea[];
  followUp: string | null;
  session: Session;
};

export function gradeShort(
  token: string,
  projectId: string,
  topicId: string,
  body: { index: number; text: string; client_id?: string },
): Promise<ShortGradeResult> {
  return postJson<ShortGradeResult>(
    token,
    `${lessonPath(projectId, topicId)}/short`,
    body,
    "grade your explanation",
  );
}

/** Returns the chunk from storage or generates it, with the grown episode prefix. */
export function loadChunk(
  token: string,
  projectId: string,
  topicId: string,
  chunkId: string,
  rev: string,
): Promise<EpisodeResponse> {
  return postJson(
    token,
    `${lessonPath(projectId, topicId)}/chunks/${encodeURIComponent(chunkId)}`,
    { lesson_rev: rev },
    "write the next part",
  );
}

export function draftLesson(
  token: string,
  projectId: string,
  topicId: string,
  goal: string,
  topic: LessonTopic,
): Promise<Lesson | Episode> {
  return postJson(token, `${API_URL}/api/lessons`, { project_id: projectId, topic_id: topicId, goal, topic }, "write this lesson");
}
