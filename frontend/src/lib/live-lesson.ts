import type { ChatMessage } from "./live.ts";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

export type LiveLessonState = {
  lessonRev: string;
  messages: ChatMessage[];
  board: unknown | null;
  version: number;
};

/** The board (or lesson revision) changed on the server since the version we saved from. */
export class LiveConflict extends Error {
  constructor() {
    super("The lesson board changed elsewhere");
    this.name = "LiveConflict";
  }
}

const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
const lessonPath = (projectId: string, topicId: string) =>
  `${API_URL}/api/projects/${encodeURIComponent(projectId)}/lessons/${encodeURIComponent(topicId)}/live`;

export function liveTurnUrl(projectId: string, topicId: string): string {
  return `${lessonPath(projectId, topicId)}/turn`;
}

export async function loadLiveLesson(
  token: string,
  projectId: string,
  topicId: string,
): Promise<LiveLessonState> {
  const res = await fetch(lessonPath(projectId, topicId), { headers: auth(token) });
  if (!res.ok) throw new Error(`Could not load the live lesson (${res.status})`);
  const data = (await res.json()) as Record<string, unknown>;
  return {
    lessonRev: typeof data.lesson_rev === "string" ? data.lesson_rev : "",
    messages: Array.isArray(data.messages) ? (data.messages as ChatMessage[]) : [],
    board: data.board ?? null,
    version: Number(data.version) || 0,
  };
}

export async function saveLiveBoard(
  token: string,
  projectId: string,
  topicId: string,
  body: { lessonRev: string; version: number; board: unknown; summary: string },
): Promise<number> {
  const res = await fetch(`${lessonPath(projectId, topicId)}/board`, {
    method: "PUT",
    headers: { ...auth(token), "Content-Type": "application/json" },
    body: JSON.stringify({
      lesson_rev: body.lessonRev,
      version: body.version,
      board: body.board,
      summary: body.summary,
    }),
  });
  if (res.status === 409) throw new LiveConflict();
  if (!res.ok) throw new Error(`Could not save the board (${res.status})`);
  const data = (await res.json()) as { version?: unknown };
  return Number(data.version) || 0;
}

/** The text of an add_note call, from streamed args or stored JSON-string arguments. */
export function noteText(args: unknown): string | null {
  let value = args;
  if (typeof value === "string") {
    try {
      value = JSON.parse(value);
    } catch {
      return null;
    }
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const text = (value as Record<string, unknown>).text;
  return typeof text === "string" && text.trim() ? text.trim() : null;
}

/** Tutor notes in order, rebuilt from stored assistant tool calls. */
export function tutorNotes(messages: ChatMessage[]): string[] {
  const notes: string[] = [];
  for (const message of messages) {
    if (message.role !== "assistant" || !Array.isArray(message.tool_calls)) continue;
    for (const call of message.tool_calls) {
      const fn = (call as { function?: { name?: unknown; arguments?: unknown } } | null)?.function;
      if (fn?.name !== "add_note") continue;
      const text = noteText(fn.arguments);
      if (text) notes.push(text);
    }
  }
  return notes;
}
