"use client";

import { UserAvatar, useClerk } from "@clerk/nextjs";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  LayoutDashboard,
  ListChecks,
  LogOut,
  MessageSquare,
  Network,
  Plus,
  RotateCcw,
  X,
} from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { Fragment, useEffect, useRef, useSyncExternalStore } from "react";

import { cn } from "@/lib/utils";

export type SheetLessonTopic = {
  id: string;
  title: string;
  status: "done" | "current" | "upcoming";
};

export type SheetProject = {
  id: string;
  title: string;
  done: number;
  total: number;
  reviewDue: number;
  topics: { id: string; title: string; status: "done" | "current" | "todo" }[];
};

const FOCUSABLE =
  'a[href], button:not([disabled]), input, select, textarea, [tabindex]:not([tabindex="-1"])';

export function LessonTopicsSheet({
  open,
  onClose,
  lessonTitle,
  lessonIndex,
  lessonTotal,
  topics,
  steps,
  current,
  onSeek,
  onReplay,
  onPrevStep,
  onNextStep,
  prevHref,
  prevTitle,
  nextHref,
  nextTitle,
  project,
  projects,
}: {
  open: boolean;
  onClose: () => void;
  lessonTitle: string;
  lessonIndex: number;
  lessonTotal: number;
  topics: SheetLessonTopic[];
  steps?: { index: number; beat: number; text: string }[];
  current?: { index: number; beat: number };
  onSeek?: (index: number, beat: number) => void;
  onReplay?: () => void;
  onPrevStep?: () => void;
  onNextStep?: () => void;
  prevHref?: string;
  prevTitle?: string;
  nextHref?: string;
  nextTitle?: string;
  project: SheetProject;
  projects: SheetProject[];
}) {
  const { openUserProfile, signOut } = useClerk();
  const sheetRef = useRef<HTMLElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  const mounted = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open) return;
    openerRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    sheetRef.current?.querySelector<HTMLElement>(FOCUSABLE)?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (event.key !== "Tab") return;
      const sheet = sheetRef.current;
      if (!sheet) return;
      const items = Array.from(
        sheet.querySelectorAll<HTMLElement>(FOCUSABLE),
      ).filter((el) => el.offsetParent !== null);
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      openerRef.current?.focus();
    };
  }, [open]);

  if (!open) return null;

  const otherProjects = projects.filter((item) => item.id !== project.id);

  return (
    <>
      <div className="lesson-scrim" aria-hidden="true" onClick={onClose} />
      <aside
        ref={sheetRef}
        className="lesson-sheet"
        role="dialog"
        aria-modal="true"
        aria-label="Topics and lesson outline"
      >
        <div className="lesson-sheet-brand">
          <Image src="/logo.svg" alt="" width={24} height={24} />
          <span>professorwhy</span>
          <button
            type="button"
            className="lesson-icon-btn"
            onClick={onClose}
            aria-label="Close"
            title="Close (Esc)"
          >
            <X aria-hidden="true" className="size-4" />
          </button>
        </div>

        <div className="lesson-sheet-sec">
          <h2>
            {lessonTitle}
            <small>
              Lesson {lessonIndex + 1} of {lessonTotal} · this lesson has{" "}
              {topics.length} topic{topics.length === 1 ? "" : "s"}
            </small>
          </h2>
          <ol className="lesson-outline" aria-label="Lesson structure">
            {topics.map((topic, index) => (
              <Fragment key={topic.id}>
                <li className={cn("lesson-outline-row", `is-${topic.status}`)}>
                  {topic.status === "done" ? (
                    <Check aria-hidden="true" className="size-3.5" />
                  ) : (
                    <b>{index + 1}</b>
                  )}
                  <span>{topic.title}</span>
                  <small>
                    {topic.status === "done"
                      ? "done"
                      : topic.status === "current"
                        ? "current topic"
                        : "upcoming"}
                  </small>
                </li>
                {topic.status === "current" && steps?.length ? (
                  <li className="lesson-steps">
                    {steps.map((step) => {
                      const isCurrent =
                        current?.index === step.index &&
                        current?.beat === step.beat;
                      return (
                        <button
                          key={`${step.index}-${step.beat}`}
                          type="button"
                          className={cn(
                            "lesson-step-row",
                            isCurrent && "is-current",
                          )}
                          aria-current={isCurrent ? "step" : undefined}
                          disabled={!onSeek}
                          onClick={() => {
                            onSeek?.(step.index, step.beat);
                            onClose();
                          }}
                        >
                          <span className="lesson-step-n">{step.beat + 1}</span>
                          <span>{step.text}</span>
                        </button>
                      );
                    })}
                  </li>
                ) : null}
              </Fragment>
            ))}
          </ol>

          <div className="lesson-sheet-row">
            <button
              type="button"
              className="lesson-sheet-btn"
              onClick={onReplay}
              disabled={!onReplay}
              aria-label="Replay this part"
              title="Replay this part"
            >
              <RotateCcw aria-hidden="true" className="size-4" />
              Replay this part
            </button>
            <button
              type="button"
              className="lesson-sheet-btn"
              onClick={onPrevStep}
              disabled={!onPrevStep}
              aria-label="Previous step"
              title="Previous step (←)"
            >
              <ChevronLeft aria-hidden="true" className="size-4" />
            </button>
            <button
              type="button"
              className="lesson-sheet-btn"
              onClick={onNextStep}
              disabled={!onNextStep}
              aria-label="Next step"
              title="Next step (→)"
            >
              <ChevronRight aria-hidden="true" className="size-4" />
            </button>
          </div>

          {(prevHref || nextHref) && (
            <div className="lesson-sheet-lessons">
              {prevHref ? (
                <Link
                  href={prevHref}
                  className="lesson-sheet-link"
                  title={prevTitle ? `Previous lesson: ${prevTitle}` : "Previous lesson"}
                >
                  <ChevronLeft aria-hidden="true" className="size-3.5" />
                  <span>{prevTitle ?? "Previous lesson"}</span>
                </Link>
              ) : null}
              {nextHref ? (
                <Link
                  href={nextHref}
                  className="lesson-sheet-link"
                  title={nextTitle ? `Next lesson: ${nextTitle}` : "Next lesson"}
                >
                  <span>{nextTitle ?? "Next lesson"}</span>
                  <ChevronRight aria-hidden="true" className="size-3.5" />
                </Link>
              ) : null}
            </div>
          )}
        </div>

        <div className="lesson-proj">
          <div className="lesson-proj-head">
            <strong>{project.title}</strong>
            <span>
              {project.done} of {project.total} done
            </span>
          </div>
          <div className="lesson-pbar" aria-hidden="true">
            {Array.from({ length: project.total }, (_, index) => (
              <i
                key={index}
                className={cn(
                  index < project.done && "is-done",
                  index === project.done && "is-current",
                )}
              />
            ))}
          </div>
          <ol className="lesson-topics-list" aria-label="Topics">
            {project.topics.map((topic, index) => (
              <li key={topic.id}>
                <Link
                  href={`/dashboard/projects/${project.id}?topic=${topic.id}`}
                  className={cn("lesson-topic-row", `is-${topic.status}`)}
                  title={topic.title}
                  aria-current={topic.status === "current" ? "page" : undefined}
                >
                  <span className="lesson-topic-n">{index + 1}</span>
                  <span className="lesson-topic-t">{topic.title}</span>
                  <span className="lesson-topic-s" aria-hidden="true">
                    {topic.status === "done" ? (
                      <Check className="size-3.5" />
                    ) : (
                      <i />
                    )}
                  </span>
                </Link>
              </li>
            ))}
            <li>
              <Link
                href={`/dashboard/projects/${project.id}/review`}
                className="lesson-topic-row lesson-review-row"
              >
                <ListChecks aria-hidden="true" className="size-4" />
                <span className="lesson-topic-t">Review quiz</span>
                {project.reviewDue > 0 && (
                  <span
                    className="lesson-badge"
                    title={`${project.reviewDue} topic${project.reviewDue === 1 ? "" : "s"} due for review`}
                  >
                    {project.reviewDue}
                  </span>
                )}
              </Link>
            </li>
          </ol>
        </div>

        {otherProjects.length > 0 && (
          <div className="lesson-sheet-others">
            {otherProjects.map((item) => (
              <Link
                key={item.id}
                href={`/dashboard/projects/${item.id}`}
                className="lesson-topic-row"
                title={item.title}
              >
                <span className="lesson-topic-t">{item.title}</span>
                <span className="lesson-topic-n">
                  {item.done}/{item.total}
                </span>
                {item.reviewDue > 0 && (
                  <span className="lesson-badge">{item.reviewDue}</span>
                )}
              </Link>
            ))}
          </div>
        )}

        <nav className="lesson-sheet-nav" aria-label="Dashboard">
          <Link href="/dashboard" className="lesson-navi">
            <LayoutDashboard aria-hidden="true" className="size-4" />
            Dashboard
          </Link>
          <Link href="/dashboard/new" className="lesson-navi is-new">
            <Plus aria-hidden="true" className="size-4" />
            New project
          </Link>
          <Link href="/dashboard/knowledge" className="lesson-navi">
            <Network aria-hidden="true" className="size-4" />
            All You Need to Know
          </Link>
          <Link href="/dashboard/chat" className="lesson-navi">
            <MessageSquare aria-hidden="true" className="size-4" />
            Chat
          </Link>
        </nav>

        <div className="lesson-sheet-foot">
          <button
            type="button"
            className="lesson-navi"
            onClick={() => openUserProfile()}
            aria-label="Open account settings"
          >
            {mounted ? (
              <UserAvatar appearance={{ elements: { avatarBox: "size-6!" } }} />
            ) : (
              <span aria-hidden="true" className="size-6 shrink-0 rounded-full bg-muted" />
            )}
            <span>Account</span>
          </button>
          <button
            type="button"
            className="lesson-icon-btn"
            onClick={() => signOut({ redirectUrl: "/" })}
            aria-label="Sign out"
            title="Sign out"
          >
            <LogOut aria-hidden="true" className="size-4" />
          </button>
        </div>
      </aside>
    </>
  );
}
