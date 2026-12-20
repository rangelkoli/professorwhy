import { auth } from "@clerk/nextjs/server";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { loadProjects } from "@/lib/projects";
import { loadRevision, type RevisionSummary } from "@/lib/revision";

import { ReviewClient } from "./review-client";

// ponytail: auth() needs the request, so this route can't prerender
export const instant = false;

export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ topic?: string | string[] }>;
}): Promise<Metadata> {
  const [{ id }] = await Promise.all([params, searchParams]);
  try {
    const projects = await loadProjects();
    const project = projects.find((item) => item.id === id);
    return { title: project ? `Review · ${project.title}` : "Review" };
  } catch {
    return { title: "Review" };
  }
}

export default async function ReviewPage({ params }: { params: Promise<{ id: string }> }) {
  const { userId } = await auth();
  if (!userId) redirect("/sign-in");
  const { id } = await params;
  if (!/^\d+$/.test(id)) notFound();
  const projects = await loadProjects();
  const project = projects.find((item) => item.id === id);
  if (!project) notFound();
  let revision: RevisionSummary | null = null;
  try {
    const { getToken } = await auth();
    const token = await getToken();
    if (token) revision = await loadRevision(token, id);
  } catch {
    revision = null;
  }
  return <ReviewClient id={id} projectTitle={project.title} revision={revision} initialNow={new Date().toISOString()} />;
}
