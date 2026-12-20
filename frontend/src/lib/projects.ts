import { auth } from "@clerk/nextjs/server";
import { cache } from "react";

import type { Lesson } from "@/lib/lessons";
import type { Depth, Source } from "@/lib/probe";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

export type TopicStatus = "done" | "current" | "todo";
export type Topic = {
  id: string;
  title: string;
  body: string;
  status: TopicStatus;
  requires: string[];
  sources?: Source[];
};
export type Project = {
  id: string;
  title: string;
  goal: string;
  topics: Topic[];
  logo?: string | null;
  depth?: Depth;
  review_due?: Record<string, string>;
  schedule?: { target_date: string; days: number[] } | null;
};

// ponytail: the sidebar and the page render in one pass, so they share a single request
export const loadProjects = cache(async (): Promise<Project[]> => {
  const { getToken } = await auth();
  const token = await getToken();
  if (!token) return [];

  const request = () =>
    fetch(`${API_URL}/api/projects`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    });
  let res = await request();
  // The API answers 503 when its first database connection after idle fails; the next attempt reconnects.
  if (res.status === 503) res = await request();
  if (!res.ok) throw new Error(`Could not load projects (${res.status})`);

  const data: { projects: Project[] } = await res.json();
  return data.projects;
});

export async function loadLesson(projectId: string, topicId: string): Promise<Lesson | null> {
  const { getToken } = await auth();
  const token = await getToken();
  if (!token) return null;

  const res = await fetch(
    `${API_URL}/api/projects/${projectId}/lessons/${encodeURIComponent(topicId)}`,
    {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    },
  );
  if (!res.ok) return null;

  return (await res.json()) as Lesson;
}
