import { auth } from "@clerk/nextjs/server";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { loadProjects } from "@/lib/projects";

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
  if (!projects.some((project) => project.id === id)) notFound();
  return <ReviewClient id={id} />;
}
