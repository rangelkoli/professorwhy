import { ArrowRight, Plus } from "lucide-react";
import Link from "next/link";

import { DeleteProject } from "@/components/delete-project";
import { DueLabel } from "@/components/due-label";
import { ProjectIllustration } from "@/components/project-illustration";
import { ProjectLogo } from "@/components/project-logo";
import type { Project, Topic } from "@/lib/projects";
import { dueCount, nextDue } from "@/lib/review";

function ProgressRing({ percent }: { percent: number }) {
  const radius = 6.5;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(100, percent));
  const offset = circumference - (clamped / 100) * circumference;

  return (
    <svg
      viewBox="0 0 16 16"
      aria-hidden="true"
      className="size-4 shrink-0 -rotate-90"
    >
      <circle
        cx="8"
        cy="8"
        r={radius}
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        className="text-muted"
      />
      {clamped > 0 && (
        <circle
          cx="8"
          cy="8"
          r={radius}
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          className="text-brand"
        />
      )}
    </svg>
  );
}

function projectRank(project: Project) {
  const done = project.topics.filter((topic) => topic.status === "done").length;
  const remaining = project.topics.length - done;
  if (done > 0 && remaining > 0) return 0;
  if (remaining > 0) return 1;
  return 2;
}

function segmentTone(topic: Topic, isCurrent: boolean) {
  if (topic.status === "done") return "bg-emerald-600";
  if (isCurrent) return "bg-brand-solid";
  return "bg-muted";
}

export function Overview({ projects }: { projects: Project[] }) {
  const totalTopics = projects.reduce((sum, project) => sum + project.topics.length, 0);
  const doneTopics = projects.reduce(
    (sum, project) => sum + project.topics.filter((topic) => topic.status === "done").length,
    0,
  );
  const percent = totalTopics === 0 ? 0 : Math.round((doneTopics / totalTopics) * 100);
  const totalDue = projects.reduce((sum, project) => sum + dueCount(project.review_due), 0);
  const ordered = [...projects].sort((a, b) => projectRank(a) - projectRank(b));

  return (
    <section aria-labelledby="overview-heading">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <p className="text-[11px] font-medium tracking-wider text-muted-foreground uppercase">
            Home
          </p>
          <h1
            id="overview-heading"
            className="mt-0.5 text-2xl font-semibold tracking-tight"
          >
            Overview
          </h1>
          <p className="mt-0.5 text-sm text-muted-foreground">
            Everything you&apos;re learning, in one place.
          </p>
        </div>

        <div className="inline-flex items-center gap-2 self-start rounded-full border border-border bg-card px-3 py-1.5 text-xs whitespace-nowrap text-muted-foreground shadow-[0_1px_2px_rgba(0,0,0,0.03)]">
          <ProgressRing percent={percent} />
          <span className="font-medium text-foreground tabular-nums">
            {percent}% complete
          </span>
          <span aria-hidden="true" className="text-border">
            ·
          </span>
          <span className="tabular-nums">
            {doneTopics} of {totalTopics} {totalTopics === 1 ? "topic" : "topics"}
          </span>
        </div>
      </div>

      <div className="mt-6 grid grid-cols-1 divide-y divide-border/70 rounded-2xl border border-border bg-muted/35 sm:grid-cols-3 sm:divide-x sm:divide-y-0">
        <div className="px-5 py-3.5">
          <div className="text-lg font-semibold tabular-nums">{projects.length}</div>
          <div className="text-xs text-muted-foreground">
            {projects.length === 1 ? "Project" : "Projects"}
          </div>
        </div>
        <div className="px-5 py-3.5">
          <div className="text-lg font-semibold tabular-nums">
            {doneTopics} / {totalTopics}
          </div>
          <div className="text-xs text-muted-foreground">Topics done</div>
        </div>
        <div className="px-5 py-3.5">
          <div className="flex items-center gap-3">
            <span className="text-lg font-semibold tabular-nums">{percent}%</span>
            <div
              aria-hidden="true"
              className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted"
            >
              <div
                className="h-full rounded-full bg-emerald-600 transition-[width]"
                style={{ width: `${percent}%` }}
              />
            </div>
          </div>
          <div className="text-xs text-muted-foreground">Mastery</div>
        </div>
      </div>

      <div className="mt-7 mb-3 flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-sm font-semibold">
          Your projects
          {totalDue > 0 && (
            <span className="rounded-full bg-brand/10 px-2 py-0.5 text-[11px] font-medium text-brand tabular-nums">
              {totalDue} due for revision
            </span>
          )}
        </h2>
        {projects.length > 0 && (
          <Link
            href="/dashboard/new"
            className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
          >
            <Plus className="size-3.5" />
            New project
          </Link>
        )}
      </div>

      {ordered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-card/50 px-6 py-10 text-center">
          <p className="text-sm text-muted-foreground">
            No learning paths yet. Name any topic to turn it into a step-by-step whiteboard.
          </p>
          <Link
            href="/dashboard/new"
            className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-brand-solid px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-brand-solid-hover"
          >
            <Plus className="size-3.5" />
            Start your first project
          </Link>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-2">
          {ordered.map((project) => {
            const total = project.topics.length;
            const done = project.topics.filter((topic) => topic.status === "done").length;
            const remaining = project.topics.filter((topic) => topic.status !== "done");
            const next = remaining[0] ?? null;
            const isActive = done > 0 && remaining.length > 0;
            const isComplete = total > 0 && remaining.length === 0;
            const due = dueCount(project.review_due);
            const upcoming = nextDue(project.review_due);
            const reviewHref = `/dashboard/projects/${project.id}/review`;
            // Review leads only when the course is finished; mid-course keeps lesson progress primary.
            const reviewFirst = due > 0 && isComplete;
            const actionHref = reviewFirst
              ? reviewHref
              : next
                ? `/dashboard/projects/${project.id}?topic=${next.id}`
                : `/dashboard/projects/${project.id}`;
            const actionLabel = reviewFirst
              ? "Review"
              : isComplete
                ? "Revisit"
                : isActive
                  ? "Continue"
                  : "Start";

            return (
              <div
                key={project.id}
                className="flex flex-col rounded-2xl border border-border bg-card p-4 shadow-[0_1px_3px_rgba(0,0,0,0.03)] transition-[border-color,box-shadow] hover:border-foreground/20 hover:shadow-[0_4px_14px_rgba(0,0,0,0.05)]"
              >
                <div className="flex min-w-0 items-start gap-3">
                  <ProjectIllustration
                    projectId={project.id}
                    alt=""
                    className="size-11 shrink-0 overflow-hidden rounded-xl border border-border/60 bg-muted/40"
                    fallback={
                      <span className="flex size-11 shrink-0 items-center justify-center rounded-xl border border-border/60 bg-muted/40">
                        <ProjectLogo
                          projectId={project.id}
                          title={project.title}
                          logo={project.logo}
                          className="size-5"
                        />
                      </span>
                    }
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="min-w-0 flex-1">
                        <Link
                          href={`/dashboard/projects/${project.id}`}
                          className="group flex min-w-0 items-center gap-2"
                        >
                          {isActive && (
                            <span
                              aria-hidden="true"
                              className="size-2 shrink-0 rounded-full bg-brand-solid"
                            />
                          )}
                          {isComplete && (
                            <span
                              aria-hidden="true"
                              className="size-2 shrink-0 rounded-full bg-emerald-600"
                            />
                          )}
                          <span
                            title={project.title}
                            className="line-clamp-2 text-[15px] font-semibold tracking-tight transition-colors group-hover:text-brand"
                          >
                            {project.title}
                          </span>
                        </Link>
                      </h3>
                      <span className="flex shrink-0 items-center gap-1.5">
                        {due > 0 && (
                          <Link
                            href={reviewHref}
                            aria-label={`Review ${due} due ${due === 1 ? "topic" : "topics"} in ${project.title}`}
                            className="rounded-full bg-brand/10 px-2.5 py-0.5 text-[11px] font-medium tabular-nums text-brand transition-colors hover:bg-brand/20 focus-visible:ring-3 focus-visible:ring-ring focus-visible:outline-none"
                          >
                            {due} due
                          </Link>
                        )}
                        <span className="rounded-full border border-border bg-muted/40 px-2.5 py-0.5 text-[11px] font-medium tabular-nums text-muted-foreground">
                          {done}/{total} {total === 1 ? "topic" : "topics"}
                        </span>
                      </span>
                    </div>

                    {total > 0 && (
                      <div aria-hidden="true" className="mt-3.5 flex gap-1.5">
                        {project.topics.map((topic) => (
                          <span
                            key={topic.id}
                            className={`h-1.5 flex-1 rounded-full ${segmentTone(
                              topic,
                              next?.id === topic.id,
                            )}`}
                          />
                        ))}
                      </div>
                    )}

                    <p className="mt-2.5 truncate text-xs text-muted-foreground">
                      {next ? `Next up: ${next.title}` : "Every topic complete"}
                    </p>
                    {due === 0 && upcoming !== null && (
                      <p className="mt-1 truncate text-xs text-muted-foreground">
                        Revision: <DueLabel due={upcoming} />
                      </p>
                    )}
                  </div>
                </div>

                <div className="mt-4 flex items-center justify-between gap-2 border-t border-border/60 pt-3">
                  <DeleteProject projectId={project.id} title={project.title} />
                  <Link
                    href={actionHref}
                    className="group inline-flex items-center gap-1 text-xs font-medium text-brand transition-colors hover:text-brand-hover"
                  >
                    {actionLabel}
                    <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" />
                  </Link>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
