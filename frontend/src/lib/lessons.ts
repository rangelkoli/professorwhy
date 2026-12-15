import type { Scene } from "@/lib/scene";

export type LessonPart = { prose: string; scene?: Scene; teachBack?: string };
export type LessonCheck = { question: string; options: string[]; explanation: string; answer: number };
export type Lesson = {
  objective: string;
  misconception: string;
  parts: LessonPart[];
  check: LessonCheck[];
};

export type LessonTopic = { title: string; objective: string; known: boolean };

/** The lesson as far as it has been written: only values the model has finished. */
export type LessonDraft = {
  objective?: string;
  misconception?: string;
  parts: LessonPart[];
  check: LessonCheck[];
};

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

/** The complete elements of the array whose `[` is at `start`. */
function elements<T>(text: string, start: number, end: number): T[] {
  const items: T[] = [];
  for (let i = skipSpace(text, start + 1); i < end && text[i] === "{"; ) {
    const itemEnd = valueEnd(text, i);
    if (itemEnd < 0) break;
    const item = parsed<T>(text, i, itemEnd);
    if (item !== undefined) items.push(item);
    i = skipSpace(text, itemEnd);
    if (text[i] !== ",") break;
    i = skipSpace(text, i + 1);
  }
  return items;
}

/**
 * Reads a lesson out of the text written so far. Only finished values count: a string once its quote
 * closes, a part or check once its closing brace arrives. Safe to call at any split point.
 */
export function readDraft(text: string): LessonDraft {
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
        const items = elements(text, i, end < 0 ? text.length : end);
        if (key === "parts") draft.parts = items as LessonPart[];
        else draft.check = items as LessonCheck[];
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
  const fail = (error: unknown) => {
    if (!signal.aborted) {
      handlers.onError(error instanceof Error ? error.message : "Request failed");
    }
  };

  let res: Response;
  try {
    res = await fetch(`${API_URL}/api/lessons/stream`, {
      method: "POST",
      headers: { ...auth(token), "Content-Type": "application/json", Accept: "text/event-stream" },
      body: JSON.stringify({ project_id: projectId, topic_id: topicId, goal, topic }),
      signal,
    });
  } catch (error) {
    fail(error);
    return;
  }
  if (!res.ok || !res.body) {
    handlers.onError(`Could not draft the lesson (${res.status})`);
    return;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let written = "";

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      for (let cut = buffer.indexOf("\n\n"); cut !== -1; cut = buffer.indexOf("\n\n")) {
        const event = readEvent(buffer.slice(0, cut));
        buffer = buffer.slice(cut + 2);
        if (!event) continue;
        if (event.event === "delta") {
          written += (JSON.parse(event.data) as { text: string }).text;
          handlers.onLesson(readDraft(written));
        } else if (event.event === "reset") {
          written = "";
          handlers.onReset();
        } else if (event.event === "done") {
          handlers.onDone(JSON.parse(event.data) as Lesson);
          return;
        } else if (event.event === "error") {
          handlers.onError((JSON.parse(event.data) as { message: string }).message);
          return;
        }
      }
    }
    fail(new Error("The lesson stopped before it was finished"));
  } catch (error) {
    fail(error);
  } finally {
    void reader.cancel().catch(() => {});
  }
}
