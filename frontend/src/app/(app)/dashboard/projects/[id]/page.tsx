import { auth } from "@clerk/nextjs/server";
import type { Metadata } from "next";
import { ArrowRight } from "lucide-react";
import { io } from "next/cache";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ViewTransition } from "react";

import { DueLabel } from "@/components/due-label";
import { ProjectLogo } from "@/components/project-logo";
import { KnowledgeGraph, LessonStage, RoadmapMap, WarmLessonView } from "@/components/project-views";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { loadProjects, type Project } from "@/lib/projects";
import { host, sourcesOf } from "@/lib/probe";
import { dueCount, isDue, nextDue } from "@/lib/review";

// ponytail: auth() needs the request, so this route can't prerender
export const instant = false;

function RoadmapSources({ topics }: { topics: Project["topics"] }) {
  const sources = sourcesOf(topics);
  if (sources.length === 0) return null;
  return (
    <details className="mt-4 rounded-xl border border-border bg-card px-4 py-3 text-sm">
      <summary className="cursor-pointer font-medium focus-visible:ring-3 focus-visible:ring-ring focus-visible:outline-none">
        Sources <span className="text-muted-foreground tabular-nums">· {sources.length}</span>
      </summary>
      <ul className="mt-3 space-y-2">
        {sources.map((source) => (
          <li key={source.url} className="min-w-0">
            <a
              href={source.url}
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium break-words underline-offset-2 hover:underline focus-visible:ring-3 focus-visible:ring-ring focus-visible:outline-none"
            >
              {source.title}
            </a>
            <span className="ml-2 text-xs text-muted-foreground">
              {host(source.url)} · {source.topic}
            </span>
          </li>
        ))}
      </ul>
    </details>
  );
}

function ProjectDashboard({ project, concepts }: { project: Project; concepts: string | null }) {
  const total = project.topics.length;
  const remaining = project.topics.filter((topic) => topic.status !== "done");
  const done = total - remaining.length;
  const current = remaining[0] ?? project.topics[0];
  const active = concepts ? project.topics.find((topic) => topic.id === concepts) : undefined;
  const percent = total === 0 ? 0 : Math.round((done / total) * 100);
  const focus = active ?? current;
  const due = dueCount(project.review_due);
  const upcoming = nextDue(project.review_due);
  const tab = (on: boolean) =>
    `rounded-full px-3 py-1 font-medium transition-colors focus-visible:ring-3 focus-visible:ring-ring focus-visible:outline-none ${
      on
        ? "bg-card text-foreground shadow-[0_1px_2px_rgba(0,0,0,0.04)]"
        : "text-muted-foreground hover:text-foreground"
    }`;

  return (
    <div className="@container mx-auto w-full min-w-0 max-w-6xl flex-1">
      <WarmLessonView />
      <div className="flex flex-col gap-3 pb-6 sm:flex-row sm:items-center sm:justify-between">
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
        <nav
          aria-label="Project view"
          className="inline-flex shrink-0 self-start rounded-full border border-border bg-muted/40 p-0.5 text-xs sm:self-auto"
        >
          <Link
            href={`/dashboard/projects/${project.id}`}
            aria-current={concepts ? undefined : "page"}
            className={tab(!concepts)}
          >
            Roadmap
          </Link>
          <Link
            href={`/dashboard/projects/${project.id}?concepts=${concepts ?? current?.id}`}
            aria-current={concepts ? "page" : undefined}
            className={tab(Boolean(concepts))}
          >
            Concepts
          </Link>
        </nav>
      </div>

      <div className="grid items-start gap-6 @5xl:grid-cols-[minmax(0,1fr)_304px]">
        <aside className="grid items-start justify-items-stretch gap-4 @xl:grid-cols-[repeat(auto-fit,minmax(220px,1fr))] @5xl:flex @5xl:flex-col @5xl:items-stretch @5xl:sticky @5xl:top-6 @5xl:order-last">
          {active || remaining.length > 0 ? (
            focus && (
              <section
                aria-labelledby="focus-label"
                className="rounded-xl bg-card p-4 ring-1 ring-foreground/10"
              >
                <p id="focus-label" className="text-xs font-medium text-[#5B3FD0]">
                  {active ? "Selected topic" : "Up next"}
                </p>
                <p className="mt-1.5 font-marker text-lg leading-snug">{focus.title}</p>
                <p className="mt-1 text-xs text-muted-foreground tabular-nums">
                  Topic {project.topics.indexOf(focus) + 1} of {total}
                </p>
                <Button
                  asChild
                  size="lg"
                  className="mt-4 w-full bg-[#5B3FD0] text-white hover:bg-[#7251FA]"
                >
                  <Link href={`/dashboard/projects/${project.id}?topic=${focus.id}`}>
                    Open lesson
                    <ArrowRight />
                  </Link>
                </Button>
              </section>
            )
          ) : (
            project.topics[0] && (
              <section
                aria-labelledby="focus-label"
                className="rounded-xl bg-card p-4 ring-1 ring-foreground/10"
              >
                <p id="focus-label" className="font-marker text-lg leading-snug">
                  All done
                </p>
                <p className="mt-1 text-sm text-muted-foreground">
                  You finished all {total} topics in this roadmap.
                </p>
                <Button asChild variant="outline" size="lg" className="mt-4 w-full">
                  <Link href={`/dashboard/projects/${project.id}?topic=${project.topics[0].id}`}>
                    Revisit from the start
                  </Link>
                </Button>
              </section>
            )
          )}
          {(due > 0 || upcoming !== null) && (
            <section
              aria-labelledby="revision-label"
              className="rounded-xl bg-card p-4 ring-1 ring-foreground/10"
            >
              <p id="revision-label" className="text-xs font-medium text-[#5B3FD0]">
                Revision
              </p>
              <p className="mt-1.5 font-marker text-lg leading-snug">
                {due > 0 ? `${due} ${due === 1 ? "topic" : "topics"} due` : "Nothing due yet"}
              </p>
              <p className="mt-1 text-xs text-muted-foreground tabular-nums">
                {due > 0
                  ? due === 1
                    ? "Retrieve it before it fades. "
                    : "Retrieve them before they fade. "
                  : "Next revision: "}
                {due === 0 && <DueLabel due={upcoming} />}
              </p>
              {due > 0 && (
                <Button
                  asChild
                  size="lg"
                  className="mt-4 w-full bg-[#5B3FD0] text-white hover:bg-[#7251FA]"
                >
                  <Link href={`/dashboard/projects/${project.id}/review`}>
                    Start revision
                    <ArrowRight />
                  </Link>
                </Button>
              )}
            </section>
          )}
          <section aria-label="Progress" className="rounded-xl bg-card p-4 ring-1 ring-foreground/10">
            <p className="flex items-center justify-between gap-3 text-sm">
              <span className="font-medium">{done} done</span>
              <span className="text-muted-foreground tabular-nums">{remaining.length} left</span>
            </p>
            <div aria-hidden="true" className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-muted">
              <div className="h-full rounded-full bg-emerald-600" style={{ width: `${percent}%` }} />
            </div>
          </section>
        </aside>

        <Card className="min-w-0">
          {active ? (
            <CardContent className="min-w-0">
              <p className="mb-3 text-sm text-muted-foreground">
                Pick a topic to see the ideas its lesson teaches.
              </p>
              <div className="flex max-h-28 flex-wrap gap-1.5 overflow-y-auto pr-1 [scrollbar-width:thin]">
                {project.topics.map((topic) => {
                  const on = topic.id === active.id;
                  return (
                    <Link
                      key={topic.id}
                      href={`/dashboard/projects/${project.id}?concepts=${topic.id}`}
                      aria-current={on ? "page" : undefined}
                      className={`rounded-full border px-3 py-1 text-xs transition-colors focus-visible:ring-3 focus-visible:ring-ring focus-visible:outline-none ${
                        on
                          ? "border-[#5B3FD0] bg-[#5B3FD0] font-medium text-white"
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
                  known={active.status === "done"}
                  depth={project.depth}
                />
              </div>
            </CardContent>
          ) : (
            <CardContent className="min-w-0">
              <RoadmapMap project={project} />
              <RoadmapSources topics={project.topics} />
            </CardContent>
          )}
        </Card>
      </div>
    </div>
  );
}

export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ topic?: string | string[]; concepts?: string | string[] }>;
}): Promise<Metadata> {
  const [{ id }, { topic }] = await Promise.all([params, searchParams]);
  const active = typeof topic === "string" ? topic : null;
  try {
    const projects = await loadProjects();
    const project = projects.find((item) => item.id === id);
    if (!project) return {};
    const opened = active ? project.topics.find((item) => item.id === active) : undefined;
    return { title: opened ? `${opened.title} · ${project.title}` : project.title };
  } catch {
    return {};
  }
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
  await io();
  const active = typeof topic === "string" ? topic : null;

  const projects = await loadProjects();
  const project = projects.find((item) => item.id === id);
  if (!project) notFound();

  if (active) {
    const opened = project.topics.find((item) => item.id === active);
    if (!opened) notFound();
    const index = project.topics.indexOf(opened);
    const preceding = project.topics[index - 1];
    const following = project.topics[index + 1];

    return (
      <ViewTransition key={opened.id} name="lesson" share="auto" enter="auto" default="none">
        <section data-project-canvas className="relative min-h-0 flex-1">
          <LessonStage
            key={`${project.id}:${opened.id}`}
            projectId={project.id}
            topicId={opened.id}
            reviewDue={Object.entries(project.review_due ?? {}).some(
              // A minute of slack covers clock skew between this server and the API's.
              ([topicId, due]) => topicId !== opened.id && isDue(due, undefined, 60_000),
            )}
            prevHref={preceding && `/dashboard/projects/${project.id}?topic=${preceding.id}`}
            nextHref={following && `/dashboard/projects/${project.id}?topic=${following.id}`}
            prevTitle={preceding?.title}
            nextTitle={following?.title}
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
