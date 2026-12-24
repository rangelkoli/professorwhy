import "./devtools-off";

import { defineComponent } from "@openuidev/react-lang";
import { ArrowRight, BookOpen, CalendarDays, Check, CheckCircle2, ChevronRight, Plus, RotateCcw } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { z } from "zod";

import { DeleteProject } from "@/components/delete-project";
import { DueLabel } from "@/components/due-label";
import { ProjectIllustration } from "@/components/project-illustration";
import { ProjectLogo } from "@/components/project-logo";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Item, ItemActions, ItemContent, ItemMedia, ItemTitle } from "@/components/ui/item";
import { Progress } from "@/components/ui/progress";

const status = z.enum(["done", "current", "todo"]);
type Status = z.infer<typeof status>;

const FOCUS = "rounded-sm focus-visible:ring-3 focus-visible:ring-ring focus-visible:outline-none";

function Art({ projectId, topicId, className, icon }: { projectId: string; topicId?: string; className: string; icon: ReactNode }) {
  const frame = `flex shrink-0 items-center justify-center overflow-hidden ${className}`;
  return (
    <ProjectIllustration
      projectId={projectId}
      topicId={topicId}
      alt=""
      className={frame}
      fallback={
        <span aria-hidden="true" className={frame}>
          {icon}
        </span>
      }
    />
  );
}

export const Stack = defineComponent({
  name: "Stack",
  description: "Blocks stacked top to bottom.",
  props: z.object({ children: z.array(z.any()) }),
  component: ({ props, renderNode }) => <div className="grid gap-6">{renderNode(props.children)}</div>,
});

export const NextLesson = defineComponent({
  name: "NextLesson",
  description: "The one lesson to open now, on a board.",
  props: z.object({
    projectId: z.string(),
    topicId: z.string(),
    course: z.string(),
    title: z.string(),
    body: z.string(),
    href: z.string(),
    action: z.string(),
    position: z.number(),
    done: z.number(),
    total: z.number(),
    planned: z.string().optional(),
    overdue: z.boolean().optional(),
  }),
  component: ({ props }) => (
    <section
      aria-labelledby="next-lesson"
      className="@container overflow-hidden rounded-2xl bg-board text-board-foreground"
    >
      <div className="grid @2xl:grid-cols-[minmax(0,1fr)_15rem]">
        <div className="flex min-w-0 flex-col p-6 @2xl:p-8">
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-board-muted">
            <span className="min-w-0 truncate font-medium text-board-foreground">{props.course}</span>
            <span className="tabular-nums">
              Lesson {props.position} of {props.total}
            </span>
            {props.planned && (
              <span className={`inline-flex items-center gap-1.5 ${props.overdue ? "font-medium text-sun" : ""}`}>
                <CalendarDays className="size-3.5" aria-hidden />
                {props.planned}
              </span>
            )}
          </p>
          <h2 id="next-lesson" className="mt-3 font-marker! text-3xl leading-tight font-semibold text-balance @2xl:text-4xl">
            {props.title}
          </h2>
          {props.body && props.body !== props.title && (
            <p className="mt-3 line-clamp-3 max-w-prose text-pretty text-board-muted">{props.body}</p>
          )}
          <div className="mt-auto flex flex-wrap items-center gap-x-5 gap-y-3 pt-7">
            <Button asChild size="lg" className="h-11 bg-sun px-5 text-base text-[#0a2550] hover:bg-sun/85">
              <Link href={props.href}>
                {props.action}
                <ArrowRight />
              </Link>
            </Button>
            <div className="flex min-w-40 flex-1 items-center gap-3 text-sm text-board-muted tabular-nums">
              <Progress
                value={(props.done / props.total) * 100}
                aria-label={`${props.course}: ${props.done} of ${props.total} lessons done`}
                className="h-1.5 max-w-44 bg-board-line *:data-[slot=progress-indicator]:bg-board-foreground"
              />
              {props.done} done
            </div>
          </div>
        </div>
        <div className="hidden items-center justify-center border-l border-board-line p-6 @2xl:flex">
          <Art
            projectId={props.projectId}
            topicId={props.topicId}
            className="size-44 text-board-foreground"
            icon={<span aria-hidden className="font-marker text-9xl leading-none text-board-muted">{props.position}</span>}
          />
        </div>
      </div>
    </section>
  ),
});

export const FinishedCourse = defineComponent({
  name: "FinishedCourse",
  description: "Shown in place of the next lesson once every lesson is done.",
  props: z.object({ total: z.number(), href: z.string() }),
  component: ({ props }) => (
    <section aria-labelledby="next-lesson" className="rounded-2xl bg-board p-6 text-board-foreground sm:p-8">
      <h2 id="next-lesson" className="flex items-center gap-3 font-marker! text-3xl font-semibold">
        <CheckCircle2 className="size-7 shrink-0 text-sun" aria-hidden />
        Course finished
      </h2>
      <p className="mt-2 text-board-muted">
        You finished {props.total === 1 ? "the only lesson" : `all ${props.total} lessons`}. Reviews keep them fresh.
      </p>
      <Button asChild size="lg" variant="outline" className="mt-6 border-board-line bg-transparent text-board-foreground hover:bg-board-line hover:text-board-foreground dark:bg-transparent">
        <Link href={props.href}>Revisit from the start</Link>
      </Button>
    </section>
  ),
});

const SEGMENT: Record<Status, string> = { done: "bg-success", current: "bg-brand-solid", todo: "bg-muted" };

export const CourseCard = defineComponent({
  name: "CourseCard",
  description: "One course with its lesson progress, next lesson and review state.",
  props: z.object({
    projectId: z.string(),
    title: z.string(),
    logo: z.string().optional(),
    lessons: z.array(status),
    next: z.string().optional(),
    href: z.string(),
    actionHref: z.string(),
    action: z.string(),
    due: z.number(),
    nextReview: z.string().optional(),
  }),
  component: ({ props }) => {
    const done = props.lessons.filter((lesson) => lesson === "done").length;
    const total = props.lessons.length;
    return (
      // OpenUI keys children by position, so without this a deleted card hands its state to the next one.
      <Card key={props.projectId} className="h-full rounded-2xl transition-shadow hover:shadow-md">
        <CardHeader className="has-data-[slot=card-action]:grid-cols-[1fr_auto]">
          <div className="flex min-w-0 items-center gap-3">
            <Art
              projectId={props.projectId}
              className="size-11 rounded-lg bg-muted text-foreground"
              icon={<ProjectLogo projectId={props.projectId} title={props.title} logo={props.logo} className="size-5" />}
            />
            <div className="min-w-0">
              <CardTitle className="text-lg leading-tight font-semibold">
                <h3>
                  <Link href={props.href} title={props.title} className={`line-clamp-2 hover:text-brand ${FOCUS}`}>
                    {props.title}
                  </Link>
                </h3>
              </CardTitle>
              <CardDescription className="tabular-nums">
                {done} of {total} {total === 1 ? "lesson" : "lessons"} done
              </CardDescription>
            </div>
          </div>
          {props.due > 0 && (
            <CardAction>
              <Badge asChild className="bg-sun text-[#0a2550] [a]:hover:bg-sun/80">
                <Link
                  href={`${props.href}/review`}
                  aria-label={`Review ${props.due} due ${props.due === 1 ? "topic" : "topics"} in ${props.title}`}
                >
                  {props.due} due
                </Link>
              </Badge>
            </CardAction>
          )}
        </CardHeader>
        <CardContent className="flex-1">
          <div aria-hidden="true" className="flex gap-1">
            {props.lessons.map((lesson, i) => (
              <span key={i} className={`h-1.5 flex-1 rounded-full ${SEGMENT[lesson]}`} />
            ))}
          </div>
          <p className="mt-3 truncate text-muted-foreground">{props.next ? `Next: ${props.next}` : "Every lesson done"}</p>
          {props.due === 0 && props.nextReview && (
            <p className="mt-0.5 truncate text-muted-foreground">
              Review: <DueLabel due={props.nextReview} />
            </p>
          )}
        </CardContent>
        <CardFooter className="justify-between py-2">
          <DeleteProject projectId={props.projectId} title={props.title} />
          <Button asChild variant="ghost" className="text-brand hover:text-brand">
            <Link href={props.actionHref} aria-label={`${props.action} ${props.title}`}>
              {props.action}
              <ArrowRight />
            </Link>
          </Button>
        </CardFooter>
      </Card>
    );
  },
});

export const CourseGrid = defineComponent({
  name: "CourseGrid",
  description: "Every course, with a link to start another.",
  props: z.object({ children: z.array(CourseCard.ref) }),
  component: ({ props, renderNode }) => (
    <section aria-labelledby="courses" className="@container">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 id="courses" className="text-lg font-semibold">
          Your projects
        </h2>
        <Button asChild variant="outline">
          <Link href="/dashboard/new">
            <Plus />
            New project
          </Link>
        </Button>
      </div>
      <div className="grid gap-4 @xl:grid-cols-2">{renderNode(props.children)}</div>
    </section>
  ),
});

export const NoCourses = defineComponent({
  name: "NoCourses",
  description: "The first screen of a new account.",
  props: z.object({}),
  component: () => (
    <Empty className="rounded-2xl bg-board px-6 py-16 text-board-foreground">
      <EmptyHeader className="max-w-md">
        <EmptyTitle className="font-marker text-3xl font-semibold">What do you want to understand?</EmptyTitle>
        <EmptyDescription className="text-base text-board-muted">
          Name any topic. A few questions find out what you already know, then the lessons start from there.
        </EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button asChild size="lg" className="h-11 bg-sun px-5 text-base text-[#0a2550] hover:bg-sun/85">
          <Link href="/dashboard/new">
            Start your first project
            <ArrowRight />
          </Link>
        </Button>
      </EmptyContent>
    </Empty>
  ),
});

export const ReviewList = defineComponent({
  name: "ReviewList",
  description: "Courses with lessons due for review.",
  props: z.object({ courses: z.array(z.object({ title: z.string(), due: z.number(), href: z.string() })) }),
  component: ({ props: { courses } }) => (
    <Card className="rounded-2xl">
      <CardHeader>
        <CardTitle className="text-lg font-semibold">
          <h2>Due for review</h2>
        </CardTitle>
        {courses.length === 0 && <CardDescription>Nothing due. Finished lessons come back here before you forget them.</CardDescription>}
      </CardHeader>
      {courses.length > 0 && (
        <CardContent className="grid gap-1 px-2">
          {courses.map((course) => (
            <Item key={course.href} asChild size="sm">
              <Link href={course.href}>
                <ItemMedia variant="icon">
                  <RotateCcw className="text-brand" aria-hidden />
                </ItemMedia>
                <ItemContent className="min-w-0">
                  <ItemTitle>{course.title}</ItemTitle>
                </ItemContent>
                <ItemActions>
                  <Badge className="bg-sun text-[#0a2550] tabular-nums">{course.due} due</Badge>
                </ItemActions>
              </Link>
            </Item>
          ))}
        </CardContent>
      )}
    </Card>
  ),
});

export const Stats = defineComponent({
  name: "Stats",
  description: "Progress across every course.",
  props: z.object({ done: z.number(), total: z.number(), projects: z.number() }),
  component: ({ props: { done, total, projects } }) => (
    <Card className="rounded-2xl">
      <CardHeader>
        <CardTitle className="text-lg font-semibold">
          <h2>Progress</h2>
        </CardTitle>
      </CardHeader>
      <CardContent>
        <p className="flex items-baseline gap-2 tabular-nums">
          <span className="font-heading text-3xl font-semibold">{done}</span>
          <span className="text-muted-foreground">
            of {total} lessons across {projects} {projects === 1 ? "project" : "projects"}
          </span>
        </p>
        <Progress
          value={total === 0 ? 0 : (done / total) * 100}
          aria-label={`${done} of ${total} lessons done`}
          className="mt-3 h-2 *:data-[slot=progress-indicator]:bg-success"
        />
      </CardContent>
    </Card>
  ),
});

function StepMark({ state, number }: { state: Status; number: number }) {
  if (state === "done") {
    return (
      <span className="flex size-7 items-center justify-center rounded-full bg-success text-card">
        <Check className="size-4" strokeWidth={3} />
      </span>
    );
  }
  return (
    <span
      className={`flex size-7 items-center justify-center rounded-full text-xs font-semibold tabular-nums ${
        state === "current" ? "bg-brand-solid text-white" : "bg-muted text-muted-foreground"
      }`}
    >
      {number}
    </span>
  );
}

export const Roadmap = defineComponent({
  name: "Roadmap",
  description: "Every lesson in order.",
  props: z.object({
    projectId: z.string(),
    note: z.string(),
    steps: z.array(
      z.object({
        id: z.string(),
        title: z.string(),
        body: z.string(),
        href: z.string(),
        state: status,
        planned: z.string(),
        overdue: z.boolean(),
      }),
    ),
  }),
  component: ({ props: { projectId, note, steps } }) => (
    <Card className="gap-2 rounded-2xl">
      <CardHeader>
        <CardTitle className="text-lg font-semibold">
          <h2>Roadmap</h2>
        </CardTitle>
        <CardAction className="text-sm text-muted-foreground tabular-nums">{note}</CardAction>
      </CardHeader>
      <CardContent className="px-2">
        {steps.length === 0 && <p className="px-2 text-muted-foreground">No lessons yet.</p>}
        <ol>
          {steps.map((step, i) => (
            <li key={step.id} className="relative">
              {i < steps.length - 1 && (
                <span
                  aria-hidden="true"
                  className={`absolute top-1/2 left-6.5 h-full w-px -translate-x-1/2 ${step.state === "done" ? "bg-success" : "bg-border"}`}
                />
              )}
              <Item
                asChild
                size="sm"
                className={`relative flex-nowrap gap-3 ${step.state === "current" ? "bg-brand/8" : ""}`}
              >
                <Link href={step.href} aria-current={step.state === "current" ? "step" : undefined}>
                  <span aria-hidden="true" className="shrink-0">
                    <StepMark state={step.state} number={i + 1} />
                  </span>
                  <Art
                    projectId={projectId}
                    topicId={step.id}
                    className="size-10 rounded-lg bg-muted text-foreground"
                    icon={<BookOpen className="size-4 text-muted-foreground" />}
                  />
                  <ItemContent className="min-w-0 gap-0">
                    <span className="sr-only">
                      Lesson {i + 1}
                      {step.state === "done" ? ", done" : step.state === "current" ? ", up next" : ""}:
                    </span>
                    <span className={`truncate ${step.state === "current" ? "font-semibold" : "font-medium"}`}>{step.title}</span>
                    {step.body && step.body !== step.title && (
                      <span className="hidden truncate text-muted-foreground sm:block">{step.body}</span>
                    )}
                  </ItemContent>
                  <ItemActions className="text-xs tabular-nums">
                    {step.state === "done" ? (
                      <span className="font-medium text-success">Done</span>
                    ) : (
                      <span className={step.overdue ? "font-medium text-destructive" : "text-muted-foreground"}>
                        {step.overdue ? "Overdue, " : ""}
                        {step.planned}
                      </span>
                    )}
                    <ChevronRight aria-hidden className="size-4 text-muted-foreground" />
                  </ItemActions>
                </Link>
              </Item>
            </li>
          ))}
        </ol>
      </CardContent>
    </Card>
  ),
});
