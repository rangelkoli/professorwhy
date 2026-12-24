import { auth } from "@clerk/nextjs/server";
import type { Metadata } from "next";
import { ArrowRight, BookOpen, Check, RotateCcw } from "lucide-react";
import { io } from "next/cache";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ViewTransition } from "react";

import { ProjectCalendar } from "@/components/project-calendar";
import { ProjectLesson, ProjectRoadmap } from "@/components/project-home";
import { ProjectIllustration } from "@/components/project-illustration";
import { ProjectLogo } from "@/components/project-logo";
import { BehindBanner, ProjectSchedule } from "@/components/project-schedule";
import { KnowledgeGraph, LessonStage, WarmLessonView } from "@/components/project-views";
import type { SheetProject } from "@/components/lesson-topics-sheet";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { loadProjects, type Project } from "@/lib/projects";
import { host, sourcesOf } from "@/lib/probe";
import { dueCount, isDue } from "@/lib/review";
import { loadRevision, type RevisionSummary } from "@/lib/revision";
import { isoDay, parseSchedule, schedulePlan } from "@/lib/schedule";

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

async function loadRevisionSafe(projectId: string): Promise<RevisionSummary | null> {
  try {
    const { getToken } = await auth();
    const token = await getToken();
    if (!token) return null;
    return await loadRevision(token, projectId);
  } catch {
    return null;
  }
}

const focusRing = "focus-visible:ring-3 focus-visible:ring-ring focus-visible:outline-none";

function RevisionCard({
  projectId,
  revision,
  primary,
}: {
  projectId: string;
  revision: RevisionSummary | null;
  primary: boolean;
}) {
  const href = `/dashboard/projects/${projectId}/review`;
  const percent = revision && revision.taught > 0 ? Math.round((revision.solid / revision.taught) * 100) : 0;
  const viewLink = (
    <Link href={href} className={`mt-3 inline-flex items-center gap-1 text-sm font-medium text-brand hover:underline ${focusRing}`}>
      View revision
      <ArrowRight className="size-3.5" aria-hidden />
    </Link>
  );

  return (
    <section aria-labelledby="revision-label" className="rounded-2xl bg-card p-4 ring-1 ring-foreground/10">
      <div className="flex items-center justify-between gap-2">
        <h2 id="revision-label" className="flex items-center gap-2 text-lg font-semibold">
          <RotateCcw className="size-4 text-success" aria-hidden />
          Revision
        </h2>
        {revision && revision.taught > 0 && (
          <span className="text-xs text-muted-foreground tabular-nums">{percent}% solid</span>
        )}
      </div>
      {revision === null ? (
        viewLink
      ) : revision.taught === 0 ? (
        <>
          <p className="mt-2 text-sm text-muted-foreground">
            No topics taught yet. Finished topics come back here for spaced review.
          </p>
          {viewLink}
        </>
      ) : (
        <>
          <p className="mt-3 flex items-baseline gap-2">
            {revision.dueNow > 0 ? (
              <>
                <span className="text-2xl font-semibold tracking-tight tabular-nums">{revision.dueNow}</span>
                <span className="text-sm font-medium text-brand">due now</span>
              </>
            ) : revision.left === 0 ? (
              <span className="text-sm font-medium">All caught up</span>
            ) : (
              <span className="text-sm font-medium">No reviews due</span>
            )}
          </p>
          <Progress
            value={percent}
            aria-label={`${percent}% of taught lessons are solid`}
            className="mt-3 h-1.5 *:data-[slot=progress-indicator]:bg-success"
          />
          <p className="mt-1.5 text-xs text-muted-foreground tabular-nums">
            {revision.solid} revised · {revision.left} left
          </p>
          {revision.dueNow > 0 ? (
            <Button asChild size="lg" variant={primary ? "default" : "outline"} className="mt-4 w-full">
              <Link href={href}>
                Start revision
                <ArrowRight />
              </Link>
            </Button>
          ) : (
            viewLink
          )}
        </>
      )}
    </section>
  );
}

function Tabs({ projectId, concepts, current }: { projectId: string; concepts: string | null; current?: string }) {
  const tab = (on: boolean) =>
    `rounded-full px-3 py-1.5 font-medium transition-colors ${focusRing} ${
      on ? "bg-card text-foreground shadow-sm ring-1 ring-foreground/10" : "text-muted-foreground hover:text-foreground"
    }`;
  const conceptsTarget = concepts ?? current;
  return (
    <nav
      aria-label="Project view"
      className="inline-flex shrink-0 self-start rounded-full bg-muted/60 p-1 text-xs sm:self-auto"
    >
      <Link href={`/dashboard/projects/${projectId}`} aria-current={concepts ? undefined : "page"} className={tab(!concepts)}>
        Roadmap
      </Link>
      {conceptsTarget && (
        <Link
          href={`/dashboard/projects/${projectId}?concepts=${conceptsTarget}`}
          aria-current={concepts ? "page" : undefined}
          className={tab(Boolean(concepts))}
        >
          Concepts
        </Link>
      )}
      <Link href={`/dashboard/projects/${projectId}/review`} className={tab(false)}>
        Revision
      </Link>
    </nav>
  );
}

async function ProjectDashboard({
  project,
  concepts,
  revisionLoad,
}: {
  project: Project;
  concepts: string | null;
  revisionLoad: Promise<RevisionSummary | null>;
}) {
  const total = project.topics.length;
  const remaining = project.topics.filter((topic) => topic.status !== "done");
  const done = total - remaining.length;
  const current = remaining[0] ?? project.topics[0];
  const active = concepts ? project.topics.find((topic) => topic.id === concepts) : undefined;
  const percent = total === 0 ? 0 : Math.round((done / total) * 100);
  const today = isoDay(new Date());
  const schedule = parseSchedule(project.schedule);
  const plan = schedulePlan(project.topics, schedule, today);
  const revision = await revisionLoad;
  return (
    <div className="@container mx-auto w-full min-w-0 max-w-6xl flex-1">
      <WarmLessonView />
      <header className="flex flex-col gap-4 pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h1 className="flex items-center gap-3 text-3xl font-semibold tracking-tight text-balance">
            <ProjectIllustration
              projectId={project.id}
              alt=""
              className="size-10 shrink-0 overflow-hidden rounded-xl border border-border/60 bg-muted/40"
              fallback={
                <span className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-border/60 bg-muted/40">
                  <ProjectLogo
                    projectId={project.id}
                    title={project.title}
                    logo={project.logo}
                    className="size-6"
                  />
                </span>
              }
            />
            {project.title}
          </h1>
          {project.goal && project.goal !== project.title && (
            <p className="mt-1.5 line-clamp-1 text-sm text-muted-foreground">{project.goal}</p>
          )}
          {total > 0 && (
            <div className="mt-3 flex items-center gap-3">
              <Progress
                value={percent}
                aria-label={`${done} of ${total} lessons done`}
                className="h-1.5 w-40 sm:w-56 *:data-[slot=progress-indicator]:bg-success"
              />
              <p className="text-sm text-muted-foreground tabular-nums">
                <span className="font-medium text-foreground">{done}</span> of {total} done · {percent}%
              </p>
            </div>
          )}
        </div>
        <Tabs projectId={project.id} concepts={concepts} current={current?.id} />
      </header>

      <div className="grid items-start gap-6 @5xl:grid-cols-[minmax(0,1fr)_320px]">
        {active ? (
          <Card className="min-w-0 rounded-2xl">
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
                      className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs transition-colors ${focusRing} ${
                        on
                          ? "border-brand bg-brand-solid font-medium text-white"
                          : "border-border text-muted-foreground hover:border-foreground/25 hover:text-foreground"
                      }`}
                    >
                      {topic.status === "done" && (
                        <Check className={`size-3 ${on ? "" : "text-success"}`} strokeWidth={3} aria-label="Done" />
                      )}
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
                  graph={active.status === "todo" ? "no-lesson" : undefined}
                  known={active.status === "done"}
                  depth={project.depth}
                />
              </div>
              <RoadmapSources topics={project.topics} />
            </CardContent>
          </Card>
        ) : (
          <div className="flex min-w-0 flex-col gap-4">
            <ProjectLesson project={project} plan={plan} today={today} />

            <BehindBanner
              projectId={project.id}
              topics={project.topics}
              schedule={schedule}
              today={today}
              behind={plan.behind}
            />

            <ProjectRoadmap project={project} plan={plan} today={today} />
          </div>
        )}

        <aside className="grid items-start justify-items-stretch gap-4 @xl:grid-cols-[repeat(auto-fit,minmax(260px,1fr))] @5xl:flex @5xl:flex-col @5xl:items-stretch @5xl:sticky @5xl:top-5 @5xl:-m-1 @5xl:p-1 @5xl:max-h-[calc(100dvh-2.5rem)] @5xl:overflow-y-auto @5xl:[scrollbar-width:thin]">
          {active && (
            <section aria-labelledby="focus-label" className="rounded-2xl bg-card p-4 ring-1 ring-brand/30">
              <p id="focus-label" className="text-xs font-medium text-brand">
                Selected topic
              </p>
              <div className="mt-3">
                <ProjectIllustration
                  projectId={project.id}
                  topicId={active.id}
                  alt=""
                  className="size-16 overflow-hidden rounded-2xl border border-border/60 bg-muted/40"
                  fallback={
                    <span className="flex size-16 items-center justify-center rounded-2xl border border-border/60 bg-muted/40 text-muted-foreground">
                      <BookOpen className="size-6" aria-hidden="true" />
                    </span>
                  }
                />
              </div>
              <p className="mt-2 font-heading text-lg leading-snug font-semibold">{active.title}</p>
              <p className="mt-1 text-xs text-muted-foreground tabular-nums">
                Topic {project.topics.indexOf(active) + 1} of {total}
              </p>
              <Button asChild size="lg" className="mt-4 w-full">
                <Link href={`/dashboard/projects/${project.id}?topic=${active.id}`}>
                  Open lesson
                  <ArrowRight />
                </Link>
              </Button>
            </section>
          )}
          <RevisionCard projectId={project.id} revision={revision} primary={remaining.length === 0} />
          <ProjectSchedule
            projectId={project.id}
            topics={project.topics}
            schedule={schedule}
            plan={plan}
            today={today}
          />
          <section aria-label="Calendar" className="rounded-2xl bg-card p-4 ring-1 ring-foreground/10">
            <ProjectCalendar projectId={project.id} plan={plan} reviewDue={project.review_due} today={today} />
          </section>
        </aside>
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
  // The revision summary needs only the route id, so it loads alongside the project list.
  const revisionLoad = active ? null : loadRevisionSafe(id);

  const projects = await loadProjects();
  const project = projects.find((item) => item.id === id);
  if (!project) notFound();

  if (active) {
    const opened = project.topics.find((item) => item.id === active);
    if (!opened) notFound();
    const index = project.topics.indexOf(opened);
    const preceding = project.topics[index - 1];
    const following = project.topics[index + 1];
    const projectSummary: SheetProject = {
      id: project.id,
      title: project.title,
      done: project.topics.filter((item) => item.status === "done").length,
      total: project.topics.length,
      reviewDue: dueCount(project.review_due),
      topics: project.topics.map((item) => ({
        id: item.id,
        title: item.title,
        status: item.status === "done" ? "done" : item.id === opened.id ? "current" : "todo",
      })),
    };
    const projectList: SheetProject[] = projects.map((item) => ({
      id: item.id,
      title: item.title,
      done: item.topics.filter((topicItem) => topicItem.status === "done").length,
      total: item.topics.length,
      reviewDue: dueCount(item.review_due),
      topics: item.topics.map((topicItem) => ({
        id: topicItem.id,
        title: topicItem.title,
        status:
          topicItem.status === "done"
            ? "done"
            : topicItem.id === (item.topics.find((candidate) => candidate.status !== "done")?.id ?? "")
              ? "current"
              : "todo",
      })),
    }));

    return (
      <ViewTransition key={opened.id} name="lesson" share="auto" enter="auto" default="none">
        <section data-project-canvas className="relative min-h-0 flex-1">
          <LessonStage
            key={`${project.id}:${opened.id}`}
            projectId={project.id}
            topicId={opened.id}
            goal={project.goal || project.title}
            reviewDue={Object.entries(project.review_due ?? {}).filter(
              // A minute of slack covers clock skew between this server and the API's.
              ([topicId, due]) => topicId !== opened.id && isDue(due, undefined, 60_000),
            ).length}
            topicIndex={index}
            topicTotal={project.topics.length}
            projectSummary={projectSummary}
            projectList={projectList}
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

  return <ProjectDashboard project={project} concepts={concept} revisionLoad={revisionLoad ?? loadRevisionSafe(id)} />;
}
