import { TEACHING_VERSION } from "./canvas.ts";
import { fetchRetrying503 } from "./utils.ts";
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

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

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

export async function loadPreQuestion(
  token: string,
  projectId: string,
  topicId: string,
): Promise<ReviewQuestion | null> {
  const res = await fetch(
    `${API_URL}/api/projects/${projectId}/pre-question?topic_id=${encodeURIComponent(topicId)}`,
    { headers: auth(token), cache: "no-store" },
  );
  if (!res.ok) throw new Error(`Could not load the pre-question (${res.status})`);
  const data = (await res.json()) as { pre_question: ReviewQuestion | null };
  return data.pre_question;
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
  const res = await fetchRetrying503(`${lessonPath(projectId, topicId)}/episode`, { headers: auth(token), cache: "no-store" });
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
