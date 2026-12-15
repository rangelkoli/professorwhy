import { auth } from "@clerk/nextjs/server";
import { notFound, redirect } from "next/navigation";

import { Classroom } from "@/components/classroom";
import { loadProjects } from "@/lib/projects";

// ponytail: auth() needs the request, so this route can't prerender
export const instant = false;

export const metadata = { title: "Classroom" };

export default async function ClassroomPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ topic?: string | string[] }>;
}) {
  const { userId } = await auth();
  if (!userId) redirect("/sign-in");

  const [{ id }, projects] = await Promise.all([params, loadProjects()]);
  const project = projects.find((item) => item.id === id);
  if (!project) notFound();

  const { topic } = await searchParams;
  const requested = typeof topic === "string" ? topic : null;
  const active =
    project.topics.find((item) => item.id === requested) ??
    project.topics.find((item) => item.status === "current") ??
    project.topics[0];
  if (!active) notFound();

  return (
    <section
      data-project-canvas
      className="flex min-h-0 flex-1 flex-col overflow-y-auto bg-[#fbf7ef] lg:overflow-hidden"
    >
      <Classroom
        projectId={project.id}
        projectTitle={project.title}
        topic={{ id: active.id, title: active.title, body: active.body }}
      />
    </section>
  );
}
