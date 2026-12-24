"use client";

import { AudioLines } from "lucide-react";
import Link from "next/link";

import { CourseCard, CourseGrid, NextLesson, NoCourses, ReviewList, Stats } from "@/components/openui/app-components";
import { AppUi } from "@/components/openui/app-ui";
import { element } from "@/components/openui/element";
import { Button } from "@/components/ui/button";
import type { Project } from "@/lib/projects";
import { dueCount, nextDue } from "@/lib/review";

function progress(project: Project) {
  const remaining = project.topics.filter((topic) => topic.status !== "done");
  const done = project.topics.length - remaining.length;
  // Started first, then not started, then finished.
  const rank = remaining.length === 0 ? 2 : done > 0 ? 0 : 1;
  return { project, done, next: remaining[0], rank, due: dueCount(project.review_due), href: `/dashboard/projects/${project.id}` };
}

type CourseProgress = ReturnType<typeof progress>;

function nextLesson({ project, next, done, href }: CourseProgress) {
  return element(NextLesson, {
    projectId: project.id,
    topicId: next.id,
    course: project.title,
    title: next.title,
    body: next.body,
    href: `${href}?topic=${next.id}`,
    action: done > 0 ? "Continue lesson" : "Start lesson",
    position: project.topics.indexOf(next) + 1,
    done,
    total: project.topics.length,
  });
}

function courseCard({ project, next, done, due, href }: CourseProgress) {
  // Review leads only when the course is finished; mid-course keeps lesson progress primary.
  const [action, actionHref] = next
    ? [done > 0 ? "Continue" : "Start", `${href}?topic=${next.id}`]
    : due > 0
      ? ["Review", `${href}/review`]
      : ["Revisit", href];
  return element(CourseCard, {
    projectId: project.id,
    title: project.title,
    logo: project.logo ?? undefined,
    lessons: project.topics.map((topic) => (topic.status === "done" ? "done" : topic === next ? "current" : "todo")),
    next: next?.title,
    href,
    actionHref,
    action,
    due,
    nextReview: nextDue(project.review_due) ?? undefined,
  });
}

export function Overview({ projects }: { projects: Project[] }) {
  if (projects.length === 0) {
    return (
      <>
        <h1 className="sr-only">Home</h1>
        <AppUi>{[element(NoCourses, {})]}</AppUi>
      </>
    );
  }

  const courses = projects.map(progress).sort((a, b) => a.rank - b.rank);
  const lead = courses.find((course) => course.next);
  const review = courses.filter((course) => course.due > 0);

  return (
    <>
      <h1 className="mb-6 text-3xl font-semibold tracking-tight">{!lead ? "Every lesson done" : lead.done > 0 ? "Pick up where you left off" : "Start your first lesson"}</h1>
      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <AppUi>{[...(lead ? [nextLesson(lead)] : []), element(CourseGrid, {}, courses.map(courseCard))]}</AppUi>
        <aside aria-label="Reviews and progress" className="grid gap-6">
          <AppUi>
            {[
              element(ReviewList, {
                courses: review.map(({ project, due, href }) => ({ title: project.title, due, href: `${href}/review` })),
              }),
              element(Stats, {
                done: courses.reduce((sum, { done }) => sum + done, 0),
                total: courses.reduce((sum, { project }) => sum + project.topics.length, 0),
                projects: courses.length,
              }),
            ]}
          </AppUi>
          <Button asChild variant="outline" size="lg" className="h-11 justify-start bg-card">
            <Link href="/dashboard/live">
              <AudioLines className="text-brand" />
              Ask on the live whiteboard
            </Link>
          </Button>
        </aside>
      </div>
    </>
  );
}
