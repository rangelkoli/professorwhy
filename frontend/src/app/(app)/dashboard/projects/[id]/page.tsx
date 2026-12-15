import { auth } from "@clerk/nextjs/server";
import { ArrowRight, Check, Users } from "lucide-react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { Avatar } from "@/components/classroom/avatar";
import { ProjectChat } from "@/components/project-chat";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Whiteboard } from "@/components/whiteboard";
import { classLooks } from "@/lib/classroom";
import { loadProjects, type Project, type TopicStatus } from "@/lib/projects";

// ponytail: auth() needs the request, so this route can't prerender
export const instant = false;

function TopicMark({ status }: { status: TopicStatus }) {
  if (status === "done") {
    return (
      <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white">
        <Check className="size-3" strokeWidth={2.5} />
      </span>
    );
  }
  if (status === "current") {
    return (
      <span className="flex size-5 shrink-0 items-center justify-center rounded-full border-2 border-[#7251FA]">
        <span className="size-1.5 rounded-full bg-[#7251FA]" />
      </span>
    );
  }
  return (
    <span className="flex size-5 shrink-0 items-center justify-center rounded-full border border-border">
      <span className="size-1.5 rounded-full bg-foreground/25" />
    </span>
  );
}

function ProjectDashboard({ project }: { project: Project }) {
  const total = project.topics.length;
  const completed = project.topics.filter((topic) => topic.status === "done");
  const remaining = project.topics.filter((topic) => topic.status !== "done");
  const done = completed.length;
  const next = remaining[0] ?? project.topics[0];
  const percent = total === 0 ? 0 : Math.round((done / total) * 100);

  return (
    <div className="mx-auto w-full max-w-3xl flex-1">
      <div className="pb-6">
        <h1 className="text-lg font-semibold">{project.title}</h1>
        <p className="text-sm text-muted-foreground">
          {remaining.length === 0
            ? "Every topic is complete."
            : `${remaining.length} of ${total} topics remaining`}
        </p>
      </div>

      <div className="mb-6">
        <div className="mb-1.5 flex items-center justify-between text-sm">
          <span className="font-medium">Progress</span>
          <span className="tabular-nums text-muted-foreground">
            {done} / {total}
          </span>
        </div>
        <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
          <div className="h-full rounded-full bg-emerald-600" style={{ width: `${percent}%` }} />
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Up next</CardTitle>
          <CardDescription>Pick a topic to open it on the whiteboard.</CardDescription>
        </CardHeader>
        <CardContent>
          {remaining.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">
              Nothing left. Every topic is done.
            </p>
          ) : (
            <ul className="-mx-2">
              {remaining.map((topic) => (
                <li key={topic.id}>
                  <Link
                    href={`/dashboard/projects/${project.id}?topic=${topic.id}`}
                    className="flex items-center gap-3 rounded-lg px-2 py-2 hover:bg-muted"
                  >
                    <TopicMark status={topic.status} />
                    <span className="min-w-0 flex-1 truncate text-sm">{topic.title}</span>
                    <ArrowRight className="size-4 shrink-0 text-muted-foreground" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      {next && (
        <Card className="mt-4">
          <CardHeader>
            <CardTitle>Teach it to a class</CardTitle>
            <CardDescription>
              Run “{next.title}” in front of three students. They raise a hand when a point does not land.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="flex -space-x-2">
                {classLooks.map((look, index) => (
                  <span key={index} className="rounded-full ring-2 ring-card">
                    <Avatar look={look} />
                  </span>
                ))}
              </div>
              <span className="text-xs text-muted-foreground">Maya, Theo, Priya</span>
            </div>
            <Button variant="outline" asChild>
              <Link href={`/dashboard/projects/${project.id}/classroom?topic=${next.id}`}>
                Open classroom
                <ArrowRight />
              </Link>
            </Button>
          </CardContent>
        </Card>
      )}

      {completed.length > 0 && (
        <Card className="mt-4">
          <CardHeader>
            <CardTitle>Completed</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="-mx-2">
              {completed.map((topic) => (
                <li key={topic.id} className="flex items-center gap-3 px-2 py-2">
                  <TopicMark status="done" />
                  <span className="min-w-0 flex-1 truncate text-sm text-muted-foreground line-through">
                    {topic.title}
                  </span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}

      {next && (
        <Button asChild className="mt-6">
          <Link href={`/dashboard/projects/${project.id}?topic=${next.id}`}>
            Open whiteboard
            <ArrowRight />
          </Link>
        </Button>
      )}
    </div>
  );
}

export default async function ProjectPage({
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
  const active = typeof topic === "string" ? topic : null;

  if (!active) {
    return <ProjectDashboard project={project} />;
  }

  return (
    <section data-project-canvas className="relative min-h-0 flex-1" aria-labelledby="project-title">
      <h1
        id="project-title"
        className="pointer-events-none absolute top-4 left-4 z-10 max-w-[calc(100%-2rem)] truncate rounded-lg border bg-background px-3 py-2 text-sm font-semibold shadow-xs"
      >
        {project.title}
      </h1>
      <Button
        asChild
        size="sm"
        variant="outline"
        className="absolute top-4 right-4 z-10 bg-background/90 backdrop-blur-sm"
      >
        <Link href={`/dashboard/projects/${project.id}/classroom?topic=${active}`}>
          <Users />
          Teach to a class
        </Link>
      </Button>
      <Whiteboard key={`${project.id}:${active}`} steps={project.topics} active={active} />
      <ProjectChat />
    </section>
  );
}
