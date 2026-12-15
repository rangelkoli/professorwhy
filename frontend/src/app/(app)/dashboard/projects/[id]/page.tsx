import { auth } from "@clerk/nextjs/server";
import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ViewTransition } from "react";

import { KnowledgeGraph } from "@/components/knowledge-graph";
import { LessonStage } from "@/components/lesson-stage";
import { ProjectLogo } from "@/components/project-logo";
import { RoadmapMap } from "@/components/roadmap-map";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { loadLesson, loadProjects, type Project } from "@/lib/projects";

// ponytail: auth() needs the request, so this route can't prerender
export const instant = false;

function ProjectDashboard({ project, concepts }: { project: Project; concepts: string | null }) {
  const total = project.topics.length;
  const remaining = project.topics.filter((topic) => topic.status !== "done");
  const done = total - remaining.length;
  const current =
    project.topics.find((topic) => topic.status === "current") ??
    remaining[0] ??
    project.topics[0];
  const active = concepts ? project.topics.find((topic) => topic.id === concepts) : undefined;
  const percent = total === 0 ? 0 : Math.round((done / total) * 100);
  const openTopic = active?.id ?? current?.id;

  return (
    <div className="mx-auto w-full min-w-0 max-w-3xl flex-1">
      <div className="flex flex-col gap-3 pb-6 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-lg font-semibold">
            <ProjectLogo
              projectId={project.id}
              title={project.title}
              logo={project.logo}
              className="size-6"
              draw
            />
            {project.title}
          </h1>
          <p className="text-sm text-muted-foreground">
            {remaining.length === 0
              ? "Every topic is complete."
              : `${remaining.length} of ${total} topics remaining`}
          </p>
        </div>
        <nav
          aria-label="Project view"
          className="inline-flex shrink-0 self-start rounded-full border border-border bg-muted/40 p-0.5 text-xs"
        >
          <Link
            href={`/dashboard/projects/${project.id}`}
            aria-current={concepts ? undefined : "page"}
            className={`rounded-full px-3 py-1 font-medium transition-colors ${
              concepts
                ? "text-muted-foreground hover:text-foreground"
                : "bg-card text-foreground shadow-[0_1px_2px_rgba(0,0,0,0.04)]"
            }`}
          >
            Roadmap
          </Link>
          <Link
            href={`/dashboard/projects/${project.id}?concepts=${concepts ?? current?.id}`}
            aria-current={concepts ? "page" : undefined}
            className={`rounded-full px-3 py-1 font-medium transition-colors ${
              concepts
                ? "bg-card text-foreground shadow-[0_1px_2px_rgba(0,0,0,0.04)]"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            Concepts
          </Link>
        </nav>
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
          <CardTitle>{concepts ? "Concept map" : "Roadmap"}</CardTitle>
          <CardDescription>
            {concepts
              ? "Pick a topic to see the ideas its lesson teaches."
              : "Arrows point from what a topic builds on. Pick one to open its whiteboard."}
          </CardDescription>
        </CardHeader>
        <CardContent className="min-w-0">
          {active ? (
            <>
              <div className="flex flex-wrap gap-1.5">
                {project.topics.map((topic) => {
                  const on = topic.id === active.id;
                  return (
                    <Link
                      key={topic.id}
                      href={`/dashboard/projects/${project.id}?concepts=${topic.id}`}
                      aria-current={on ? "page" : undefined}
                      className={`rounded-full border px-3 py-1 text-xs transition-colors ${
                        on
                          ? "border-[#7251FA] bg-[#7251FA] font-medium text-white"
                          : "border-border text-muted-foreground hover:border-foreground/25 hover:text-foreground"
                      }`}
                    >
                      {topic.title}
                    </Link>
                  );
                })}
              </div>
              <div className="mt-4">
                <KnowledgeGraph
                  key={active.id}
                  projectId={project.id}
                  topicId={active.id}
                  topicTitle={active.title}
                  depth={project.depth}
                />
              </div>
            </>
          ) : (
            <RoadmapMap project={project} />
          )}
        </CardContent>
      </Card>

      {openTopic && (
        <Button asChild className="mt-6">
          <Link href={`/dashboard/projects/${project.id}?topic=${openTopic}`}>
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
  searchParams: Promise<{ topic?: string | string[]; concepts?: string | string[] }>;
}) {
  const { userId } = await auth();
  if (!userId) redirect("/sign-in");

  const [{ id }, { topic, concepts }] = await Promise.all([params, searchParams]);
  const active = typeof topic === "string" ? topic : null;

  const [projects, stored] = await Promise.all([
    loadProjects(),
    active ? loadLesson(id, active) : null,
  ]);
  const project = projects.find((item) => item.id === id);
  if (!project) notFound();

  if (active) {
    const opened = project.topics.find((item) => item.id === active);
    if (!opened) notFound();

    return (
      <ViewTransition key={opened.id} name="lesson" share="auto" enter="auto" default="none">
        <section data-project-canvas className="relative min-h-0 flex-1">
          <LessonStage
            key={`${project.id}:${opened.id}`}
            projectId={project.id}
            topicId={opened.id}
            goal={project.goal || project.title}
            lesson={stored ?? undefined}
            depth={project.depth}
            topic={{
              title: opened.title,
              objective: opened.body || opened.title,
              known: opened.status === "done",
            }}
          />
        </section>
      </ViewTransition>
    );
  }

  const concept = typeof concepts === "string" ? concepts : null;
  if (concept && !project.topics.some((item) => item.id === concept)) notFound();

  return <ProjectDashboard project={project} concepts={concept} />;
}
