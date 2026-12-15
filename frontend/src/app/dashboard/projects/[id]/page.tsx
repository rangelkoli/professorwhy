import { auth } from "@clerk/nextjs/server";
import { notFound, redirect } from "next/navigation";

import { Whiteboard } from "@/components/whiteboard";

// ponytail: auth() needs the request, so this route can't prerender
export const instant = false;

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

type Topic = { id: string; title: string; body: string; status: string };
type Project = { id: string; title: string; topics: Topic[] };

export default async function ProjectPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ topic?: string | string[] }>;
}) {
  const { userId, getToken } = await auth();
  if (!userId) redirect("/sign-in");

  const token = await getToken();
  const res = await fetch(`${API_URL}/api/projects`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Could not load projects (${res.status})`);

  const { id } = await params;
  const { projects }: { projects: Project[] } = await res.json();
  const project = projects.find((item) => item.id === id);
  if (!project) notFound();

  const { topic } = await searchParams;
  const active = typeof topic === "string" ? topic : null;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-8">
      <div>
        <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
          Project
        </p>
        <h1 className="mt-2 text-balance text-3xl font-semibold tracking-tight">
          {project.title}
        </h1>
        <p className="mt-2 max-w-lg text-pretty text-sm text-muted-foreground">
          A {project.topics.length}-part path. Work through it in order, or jump
          to the part that is unclear.
        </p>
      </div>

      <Whiteboard steps={project.topics} active={active} />
    </div>
  );
}
