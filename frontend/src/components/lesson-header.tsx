"use client";

import { ArrowLeft, List, NotebookPen, Settings } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "cn";

import { preloadNoteEditor } from "@/components/project-notes";

export function LessonHeader({
  title,
  topicsOpen,
  onTopics,
  reviewDue = 0,
  notesOpen,
  onNotes,
  settingsOpen,
  onSettings,
  error,
  onDismissError,
  rail,
  action,
}: {
  title: string;
  topicsOpen: boolean;
  onTopics: () => void;
  reviewDue?: number;
  notesOpen?: boolean;
  /** Omitted when notes live somewhere else (the live lesson's side panel). */
  onNotes?: () => void;
  settingsOpen: boolean;
  onSettings: () => void;
  error?: string | null;
  onDismissError?: () => void;
  /** Live lesson progress: segments as bars, checks as dots. */
  rail?: { label: string; steps: { dot: boolean; state?: "done" | "now" }[] };
  /** Primary step forward (Continue / Back to the lesson). */
  action?: ReactNode;
}) {
  const topicsTitle =
    reviewDue > 0
      ? `Topics and lesson outline (T). ${reviewDue} review${reviewDue === 1 ? "" : "s"} due`
      : "Topics and lesson outline (T)";

  return (
    <header className="lesson-header">
      <Link
        href="/dashboard"
        className="lesson-topics-btn"
        aria-label="Back to dashboard"
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
        <span>Dashboard</span>
      </Link>
      <button
        type="button"
        className="lesson-topics-btn"
        onClick={onTopics}
        aria-expanded={topicsOpen}
        aria-label={topicsTitle}
        title={topicsTitle}
      >
        <List aria-hidden="true" className="size-4" />
        <span>Topics</span>
        {reviewDue > 0 && (
          <span className="lesson-topics-dot" aria-hidden="true" />
        )}
      </button>
      <h1>{title}</h1>
      <span className="flex-1" aria-hidden="true" />
      {rail && (
        <div
          className="lesson-rail"
          role="img"
          aria-label={`Lesson progress: ${rail.label}`}
        >
          {rail.steps.map((step, index) => (
            <i
              key={index}
              className={cn(
                step.dot && "is-dot",
                step.state && `is-${step.state}`,
              )}
            />
          ))}
          <span>{rail.label}</span>
        </div>
      )}
      {action}
      {error && (
        <div className="lesson-alert" role="alert">
          <span>{error}</span>
          {onDismissError && (
            <button
              type="button"
              className="lesson-alert-dismiss"
              onClick={onDismissError}
            >
              Dismiss
            </button>
          )}
        </div>
      )}
      {onNotes && (
        <button
          type="button"
          className="lesson-icon-btn"
          onClick={onNotes}
          onPointerEnter={preloadNoteEditor}
          onFocus={preloadNoteEditor}
          aria-expanded={notesOpen}
          aria-label="Notes"
          title="Notes"
        >
          <NotebookPen aria-hidden="true" className="size-4" />
        </button>
      )}
      <button
        type="button"
        className="lesson-icon-btn"
        onClick={onSettings}
        aria-expanded={settingsOpen}
        aria-label="Lesson settings"
        title="Lesson settings: speed, captions, voice"
      >
        <Settings aria-hidden="true" className="size-4" />
      </button>
    </header>
  );
}
