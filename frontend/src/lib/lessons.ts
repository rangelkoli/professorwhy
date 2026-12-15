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

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

export async function storedLesson(
  token: string,
  projectId: string,
  topicId: string,
): Promise<Lesson | null> {
  const res = await fetch(`${API_URL}/api/projects/${projectId}/lessons/${topicId}`, {
    headers: auth(token),
    cache: "no-store",
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Could not load the lesson (${res.status})`);
  return (await res.json()) as Lesson;
}

export async function draftLesson(
  token: string,
  projectId: string,
  topicId: string,
  goal: string,
  topic: LessonTopic,
): Promise<Lesson> {
  const res = await fetch(`${API_URL}/api/lessons`, {
    method: "POST",
    headers: { ...auth(token), "Content-Type": "application/json" },
    body: JSON.stringify({ project_id: projectId, topic_id: topicId, goal, topic }),
  });
  if (!res.ok) throw new Error(`Could not draft the lesson (${res.status})`);
  return (await res.json()) as Lesson;
}
