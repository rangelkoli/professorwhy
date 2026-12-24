"use client";

import { FinishedCourse, NextLesson, Roadmap } from "@/components/openui/app-components";
import { AppUi } from "@/components/openui/app-ui";
import { element } from "@/components/openui/element";
import { shortDay } from "@/components/project-dates";
import type { Project } from "@/lib/projects";
import type { SchedulePlan } from "@/lib/schedule";

type Props = { project: Project; plan: SchedulePlan; today: string };

const lessonHref = (project: Project, topicId: string) => `/dashboard/projects/${project.id}?topic=${topicId}`;

export function ProjectLesson({ project, plan, today }: Props) {
  const next = plan.entries.find((entry) => entry.status !== "done");
  const topic = project.topics.find((item) => item.id === next?.topicId);
  const first = project.topics[0];
  if (!first) return null;
  if (!next || !topic) {
    return <AppUi>{[element(FinishedCourse, { total: project.topics.length, href: lessonHref(project, first.id) })]}</AppUi>;
  }
  const planned = next.planned === today ? "Planned today" : next.planned && `Planned ${shortDay(next.planned)}`;
  return (
    <AppUi>
      {[
        element(NextLesson, {
          projectId: project.id,
          topicId: topic.id,
          course: "Up next",
          title: topic.title,
          body: topic.body,
          href: lessonHref(project, topic.id),
          action: "Open lesson",
          position: next.index + 1,
          done: project.topics.length - plan.remaining,
          total: project.topics.length,
          planned: planned ? `${planned}${next.behind ? ", overdue" : ""}` : undefined,
          overdue: next.behind,
        }),
      ]}
    </AppUi>
  );
}

export function ProjectRoadmap({ project, plan, today }: Props) {
  const next = plan.entries.find((entry) => entry.status !== "done");
  const target = project.schedule?.target_date;
  return (
    <AppUi>
      {[
        element(Roadmap, {
          projectId: project.id,
          note: target ? `Finish by ${shortDay(target)}` : `${plan.remaining} left`,
          steps: plan.entries.map((entry) => ({
            id: entry.topicId,
            title: entry.title,
            body: project.topics[entry.index]?.body ?? "",
            href: lessonHref(project, entry.topicId),
            state: entry.status === "done" ? "done" : entry === next ? "current" : "todo",
            planned: entry.planned ? (entry.planned === today ? "Today" : shortDay(entry.planned)) : "",
            overdue: entry.behind,
          })),
        }),
      ]}
    </AppUi>
  );
}
