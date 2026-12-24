import { auth } from "@clerk/nextjs/server";
import type { Metadata } from "next";
import { ArrowRight, BookOpen, CalendarDays, Check, CheckCircle2, ChevronRight, RotateCcw } from "lucide-react";
import { io } from "next/cache";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ViewTransition } from "react";

import { ProjectCalendar } from "@/components/project-calendar";
import { shortDay } from "@/components/project-dates";
import { ProjectIllustration } from "@/components/project-illustration";
import { ProjectLogo } from "@/components/project-logo";
import { BehindBanner, ProjectSchedule } from "@/components/project-schedule";
import { KnowledgeGraph, LessonStage, WarmLessonView } from "@/components/project-views";
import type { SheetProject } from "@/components/lesson-topics-sheet";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { loadProjects, type Project } from "@/lib/projects";
import { host, sourcesOf } from "@/lib/probe";
import { dueCount, isDue } from "@/lib/review";
import { loadRevision, type RevisionSummary } from "@/lib/revision";
import { isoDay, parseSchedule, schedulePlan, type PlannedEntry } from "@/lib/schedule";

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

function plannedText(planned: string, today: string): string {
  return planned === today ? "Planned today" : `Planned ${shortDay(planned)}`;
}

const focusRing = "focus-visible:ring-3 focus-visible:ring-ring focus-visible:outline-none";
const brandButton = "bg-brand-solid text-white hover:bg-brand-solid-hover";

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
        <h2 id="revision-label" className="flex items-center gap-2 text-sm font-semibold">
          <RotateCcw className="size-4 text-emerald-600 dark:text-emerald-400" aria-hidden />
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
          <div aria-hidden="true" className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-muted">
            <div className="h-full rounded-full bg-emerald-600" style={{ width: `${percent}%` }} />
          </div>
          <p className="mt-1.5 text-xs text-muted-foreground tabular-nums">
            {revision.solid} revised · {revision.left} left
          </p>
          {revision.dueNow > 0 ? (
            <Button asChild size="lg" variant={primary ? "default" : "outline"} className={`mt-4 w-full ${primary ? brandButton : ""}`}>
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

function RoadmapNode({ entry, isCurrent }: { entry: PlannedEntry; isCurrent: boolean }) {
  if (entry.status === "done") {
    return (
      <span className="flex size-6 items-center justify-center rounded-full bg-emerald-600 text-white">
        <Check className="size-3.5" strokeWidth={3} aria-hidden />
      </span>
    );
  }
  if (isCurrent) {
    return (
      <span className="flex size-6 items-center justify-center rounded-full bg-card ring-2 ring-brand">
        <span className="size-2.5 rounded-full bg-brand-solid" />
      </span>
    );
  }
  return (
    <span className="flex size-6 items-center justify-center rounded-full bg-card text-[11px] font-medium text-muted-foreground tabular-nums ring-1 ring-border">
      {entry.index + 1}
    </span>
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
  const nextEntry = plan.entries.find((entry) => entry.status !== "done");
  const entries = plan.entries;
  // A connector reads as "travelled" when it joins a finished topic to the next finished or current one.
  const travelled = (i: number) =>
    entries[i]?.status === "done" &&
    (entries[i + 1]?.status === "done" || entries[i + 1]?.topicId === nextEntry?.topicId);

  return (
    <div className="@container mx-auto w-full min-w-0 max-w-6xl flex-1">
      <WarmLessonView />
      <header className="flex flex-col gap-4 pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h1 className="flex items-center gap-3 text-2xl font-semibold tracking-tight text-balance">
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
              <div aria-hidden="true" className="flex w-40 gap-1 sm:w-56">
                {entries.map((entry) => (
                  <span
                    key={entry.topicId}
                    className={`h-1.5 flex-1 rounded-full transition-colors ${
                      entry.status === "done"
                        ? "bg-emerald-600"
                        : entry.topicId === nextEntry?.topicId
                          ? "bg-brand-solid"
                          : "bg-muted"
                    }`}
                  />
                ))}
              </div>
              <p className="text-xs text-muted-foreground tabular-nums">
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
                        <Check className={`size-3 ${on ? "" : "text-emerald-600"}`} strokeWidth={3} aria-label="Done" />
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
            {remaining.length > 0 && current && nextEntry ? (
              <section
                aria-labelledby="focus-label"
                className="rounded-2xl bg-card p-5 ring-1 ring-brand/30 sm:p-6"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs tabular-nums">
                    <span
                      id="focus-label"
                      className="rounded-full bg-brand/12 px-2.5 py-1 font-semibold text-brand"
                    >
                      Up next
                    </span>
                    <span className="text-muted-foreground">
                      Topic {nextEntry.index + 1} of {total}
                    </span>
                  </p>
                  {nextEntry.planned && (
                    <p
                      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium tabular-nums ${
                        nextEntry.behind
                          ? "bg-red-500/10 text-red-700 dark:text-red-400"
                          : "bg-muted text-muted-foreground"
                      }`}
                    >
                      <CalendarDays className="size-3.5" aria-hidden />
                      {plannedText(nextEntry.planned, today)}
                      {nextEntry.behind ? " · Overdue" : ""}
                    </p>
                  )}
                </div>
                <div className="mt-4 flex min-w-0 flex-col gap-5 @2xl:flex-row @2xl:items-center">
                  <ProjectIllustration
                    projectId={project.id}
                    topicId={current.id}
                    alt=""
                    className="size-20 shrink-0 overflow-hidden rounded-2xl border border-border/60 bg-muted/40 @2xl:size-28"
                    fallback={
                      <span className="flex size-20 shrink-0 items-center justify-center rounded-2xl border border-border/60 bg-muted/40 text-muted-foreground @2xl:size-28">
                        <BookOpen className="size-7" aria-hidden="true" />
                      </span>
                    }
                  />
                  <div className="min-w-0 flex-1">
                    <p className="font-marker text-2xl leading-tight text-balance @2xl:text-[28px]">{current.title}</p>
                    {current.body && current.body !== current.title && (
                      <p className="mt-2 line-clamp-2 max-w-prose text-sm text-pretty text-muted-foreground">
                        {current.body}
                      </p>
                    )}
                    <Button asChild size="lg" className={`mt-4 h-10 w-full px-5 @2xl:w-auto ${brandButton}`}>
                      <Link href={`/dashboard/projects/${project.id}?topic=${current.id}`}>
                        Open lesson
                        <ArrowRight />
                      </Link>
                    </Button>
                  </div>
                </div>
              </section>
            ) : (
              project.topics[0] && (
                <section
                  aria-labelledby="focus-label"
                  className="flex flex-col gap-4 rounded-2xl bg-card p-5 ring-1 ring-emerald-600/25 sm:p-6 @2xl:flex-row @2xl:items-center @2xl:justify-between"
                >
                  <div className="flex items-start gap-3">
                    <CheckCircle2 className="mt-1 size-6 shrink-0 text-emerald-600" aria-hidden />
                    <div>
                      <p id="focus-label" className="font-marker text-2xl leading-tight">
                        All done
                      </p>
                      <p className="mt-1 text-sm text-muted-foreground">
                        You finished all {total} topics in this roadmap.
                      </p>
                    </div>
                  </div>
                  <Button asChild variant="outline" size="lg" className="w-full @2xl:w-auto">
                    <Link href={`/dashboard/projects/${project.id}?topic=${project.topics[0].id}`}>
                      Revisit from the start
                    </Link>
                  </Button>
                </section>
              )
            )}

            <BehindBanner
              projectId={project.id}
              topics={project.topics}
              schedule={schedule}
              today={today}
              behind={plan.behind}
            />

            <section aria-labelledby="roadmap-label" className="rounded-2xl bg-card p-2 ring-1 ring-foreground/10 sm:p-3">
              <div className="flex items-baseline justify-between gap-3 px-3 pt-3 pb-3">
                <h2 id="roadmap-label" className="text-sm font-semibold">
                  Roadmap
                </h2>
                <p className="text-xs text-muted-foreground tabular-nums">
                  {schedule ? `Finish by ${shortDay(schedule.target_date)}` : `${remaining.length} left`}
                </p>
              </div>
              {entries.length === 0 ? (
                <p className="px-3 pb-3 text-sm text-muted-foreground">No topics yet.</p>
              ) : (
                <ol>
                  {entries.map((entry, i) => {
                    const isDone = entry.status === "done";
                    const isCurrent = !isDone && entry.topicId === nextEntry?.topicId;
                    return (
                      <li key={entry.topicId}>
                        <Link
                          href={`/dashboard/projects/${project.id}?topic=${entry.topicId}`}
                          aria-current={isCurrent ? "step" : undefined}
                          className={`group grid grid-cols-[24px_minmax(0,1fr)_auto] items-center gap-x-3 rounded-xl px-3 transition-colors ${focusRing} ${
                            isCurrent ? "bg-brand/[0.08] ring-1 ring-brand/20 hover:bg-brand/12" : "hover:bg-muted/60"
                          }`}
                        >
                          <span aria-hidden="true" className="flex flex-col items-center self-stretch">
                            <span className={`w-px flex-1 ${i === 0 ? "" : travelled(i - 1) ? "bg-emerald-600" : "bg-border"}`} />
                            <RoadmapNode entry={entry} isCurrent={isCurrent} />
                            <span
                              className={`w-px flex-1 ${i === entries.length - 1 ? "" : travelled(i) ? "bg-emerald-600" : "bg-border"}`}
                            />
                          </span>
                          <span className="min-w-0 py-2">
                            <span className="sr-only">
                              Topic {entry.index + 1}
                              {isDone ? ", done" : isCurrent ? ", up next" : ""}:{" "}
                            </span>
                            <span className="flex min-w-0 items-center gap-2.5">
                              <ProjectIllustration
                                projectId={project.id}
                                topicId={entry.topicId}
                                alt=""
                                className="size-8 shrink-0 overflow-hidden rounded-lg border border-border/50 bg-muted/35"
                                fallback={
                                  <span className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-border/50 bg-muted/35 text-muted-foreground">
                                    <BookOpen className="size-3.5" aria-hidden="true" />
                                  </span>
                                }
                              />
                              <span
                                className={`min-w-0 flex-1 truncate text-sm ${
                                  isDone
                                    ? "text-muted-foreground"
                                    : isCurrent
                                      ? "font-semibold text-foreground"
                                      : "font-medium text-foreground/85"
                                }`}
                              >
                                {entry.title}
                              </span>
                            </span>
                          </span>
                          <span className="flex items-center gap-2 text-xs tabular-nums">
                            {isDone ? (
                              <span className="text-emerald-700 dark:text-emerald-400">Done</span>
                            ) : entry.planned ? (
                              <span
                                className={
                                  entry.behind ? "font-medium text-red-600 dark:text-red-400" : "text-muted-foreground"
                                }
                              >
                                {entry.behind ? "Overdue · " : ""}
                                {entry.planned === today ? "Today" : shortDay(entry.planned)}
                              </span>
                            ) : null}
                            <ChevronRight
                              aria-hidden
                              className="size-4 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
                            />
                          </span>
                        </Link>
                      </li>
                    );
                  })}
                </ol>
              )}
            </section>
          </div>
        )}

        <aside className="grid items-start justify-items-stretch gap-4 @xl:grid-cols-[repeat(auto-fit,minmax(260px,1fr))] @5xl:flex @5xl:flex-col @5xl:items-stretch @5xl:sticky @5xl:top-6 @5xl:max-h-[calc(100dvh-3rem)] @5xl:overflow-y-auto @5xl:[scrollbar-width:thin]">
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
              <p className="mt-2 font-marker text-lg leading-snug">{active.title}</p>
              <p className="mt-1 text-xs text-muted-foreground tabular-nums">
                Topic {project.topics.indexOf(active) + 1} of {total}
              </p>
              <Button asChild size="lg" className={`mt-4 w-full ${brandButton}`}>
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
