"use client";

import { useAuth } from "@clerk/nextjs";
import type { Block } from "@blocknote/core";
import { CircleAlert } from "lucide-react";
import dynamic from "next/dynamic";
import { useEffect, useState, type ReactNode } from "react";

import type { SaveStatus } from "@/components/project-note-editor";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { loadProjectNote } from "@/lib/notes";

export const loadNoteEditor = () => import("@/components/project-note-editor");
export const preloadNoteEditor = () => void loadNoteEditor().catch(() => {});
const ProjectNoteEditor = dynamic(loadNoteEditor, { ssr: false });

type Load =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "ready"; blocks: Block[] };

const dot: Record<SaveStatus | "loading", string> = {
  loading: "bg-muted-foreground/40",
  saved: "bg-emerald-600",
  saving: "bg-[#7251FA] motion-safe:animate-pulse",
  error: "bg-destructive",
};

const label: Record<SaveStatus | "loading", string> = {
  loading: "Loading notes…",
  saved: "Saved",
  saving: "Saving…",
  error: "Couldn't save.",
};

export function ProjectNotes({
  projectId,
  heading,
  flush = false,
}: {
  projectId: string;
  heading?: ReactNode;
  flush?: boolean;
}) {
  const { getToken } = useAuth();
  const [load, setLoad] = useState<Load>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [save, setSave] = useState<SaveStatus>("saved");
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let cancelled = false;
    preloadNoteEditor();
    (async () => {
      try {
        const token = await getToken();
        if (!token) throw new Error("Sign in to take notes");
        const blocks = await loadProjectNote(token, projectId);
        if (!cancelled) setLoad({ kind: "ready", blocks });
      } catch (error) {
        if (!cancelled) {
          setLoad({
            kind: "error",
            message: error instanceof Error ? error.message : "Could not load notes",
          });
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [getToken, projectId, attempt]);

  const state = load.kind === "ready" ? save : "loading";
  const pad = flush ? "px-5" : "px-5 sm:px-14";

  return (
    <section
      aria-label="Project note"
      className={
        flush
          ? "topic-notes flex min-h-0 flex-1 flex-col"
          : "topic-notes overflow-hidden rounded-xl bg-card ring-1 ring-foreground/10"
      }
    >
      {heading}
      {load.kind !== "error" && (
        <div className="flex min-h-10 shrink-0 items-center justify-between gap-3 border-b border-border px-5 text-xs text-muted-foreground">
          <div className="flex items-center gap-2">
            <span aria-hidden="true" className={`size-1.5 rounded-full ${dot[state]}`} />
            <span>{label[state]}</span>
            {state === "error" && (
              <button
                type="button"
                className="rounded-sm font-medium text-foreground underline underline-offset-2 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
                onClick={() => setRetry((n) => n + 1)}
              >
                Retry
              </button>
            )}
            <span role="alert" className="sr-only">
              {state === "error" ? "Couldn't save your notes. Use Retry to try again." : ""}
            </span>
          </div>
          {load.kind === "ready" && (
            <p className="hidden items-center gap-1.5 sm:flex">
              <kbd className="rounded border border-border bg-muted/60 px-1.5 font-mono text-[11px] leading-4 text-foreground">
                /
              </kbd>
              for blocks
            </p>
          )}
        </div>
      )}

      {load.kind === "loading" ? (
        <div className={`flex flex-col gap-7 py-6 ${pad}`} aria-hidden="true">
          {["w-2/5", "w-1/3", "w-1/2"].map((width, index) => (
            <div key={index} className="flex flex-col gap-2.5">
              <Skeleton className={`h-5 ${width}`} />
              <Skeleton className="h-3.5 w-11/12" />
              <Skeleton className="h-3.5 w-3/4" />
            </div>
          ))}
        </div>
      ) : load.kind === "error" ? (
        <div role="alert" className={`flex flex-col items-start gap-3 py-8 ${pad}`}>
          <p className="flex items-center gap-2 text-sm font-medium">
            <CircleAlert aria-hidden="true" className="size-4 text-destructive" />
            Couldn&apos;t open these notes
          </p>
          <p className="text-sm text-muted-foreground">{load.message}</p>
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setLoad({ kind: "loading" });
              setAttempt((n) => n + 1);
            }}
          >
            Try again
          </Button>
        </div>
      ) : (
        <div className={flush ? "min-h-0 flex-1 overflow-y-auto" : undefined}>
          <ProjectNoteEditor
            projectId={projectId}
            blocks={load.blocks}
            retry={retry}
            onStatus={setSave}
          />
        </div>
      )}
    </section>
  );
}
