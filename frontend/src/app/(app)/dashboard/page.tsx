import type { Metadata } from "next";
import { auth } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";

import { Chat } from "@/components/chat";
import { Overview } from "@/components/overview";
import { loadProjects, type Project } from "@/lib/projects";

export const metadata: Metadata = { title: "Home" };

// ponytail: auth() needs the request, so this route can't prerender
export const instant = false;

function buildSuggestions(projects: Project[]): string[] {
  if (projects.length === 0) {
    return [
      "Why is the sky blue?",
      "Walk me through how DNS works",
      "Explain photosynthesis simply",
    ];
  }

  const prompts: string[] = [];
  const started = projects.find((project) =>
    project.topics.some((topic) => topic.status === "done"),
  );
  const first = started ?? projects[0];
  const second = projects.find((project) => project.id !== first.id);

  if (first) {
    prompts.push(`Walk me through ${first.title}`);
  }
  if (second) {
    prompts.push(`Explain ${second.title} simply`);
  } else if (first) {
    const nextTopic = first.topics.find((topic) => topic.status !== "done");
    if (nextTopic) prompts.push(`Why does "${nextTopic.title}" matter?`);
  }

  prompts.push(
    started ? "Quiz me on what I've finished" : "Help me pick what to learn next",
  );

  return prompts.slice(0, 3);
}

export default async function DashboardPage() {
  const { userId } = await auth();
  if (!userId) redirect("/sign-in");

  const projects = await loadProjects().catch(() => []);

  return (
    <Chat
      key={userId}
      header={<Overview projects={projects} />}
      suggestions={buildSuggestions(projects)}
    />
  );
}
