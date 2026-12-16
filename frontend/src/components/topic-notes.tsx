"use client";

import { useAuth } from "@clerk/nextjs";
import type { Block } from "@blocknote/core";
import { X } from "lucide-react";
import dynamic from "next/dynamic";
import { useEffect, useState } from "react";

import type { SaveStatus } from "@/components/topic-notes-editor";
import { Button } from "@/components/ui/button";
import { loadNote } from "@/lib/notes";

const TopicNotesEditor = dynamic(() => import("@/components/topic-notes-editor"), { ssr: false });

type Load =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "ready"; token: string; blocks: Block[] };

export function TopicNotes({
  projectId,
  topicId,
  title,
  onClose,
}: {
  projectId: string;
  topicId: string;
  title: string;
  onClose: () => void;
}) {
  const { getToken } = useAuth();
  const [load, setLoad] = useState<Load>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [save, setSave] = useState<SaveStatus>("saved");
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoad({ kind: "loading" });
    (async () => {
      try {
        const token = await getToken();
        if (!token) throw new Error("Sign in to take notes");
        const blocks = await loadNote(token, projectId, topicId);
        if (!cancelled) setLoad({ kind: "ready", token, blocks });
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
  }, [getToken, projectId, topicId, attempt]);

  return (
    <aside
      aria-label="Notes"
      className="topic-notes pointer-events-auto absolute inset-y-0 right-0 z-30 flex w-full flex-col border-l border-border bg-card shadow-2xl sm:w-[480px]"
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.stopPropagation();
          onClose();
        }
      }}
    >
      <header className="flex items-start justify-between gap-3 border-b border-border px-5 py-4">
        <div className="min-w-0">
          <p className="text-xs font-medium tracking-wide text-muted-foreground">Notes</p>
          <h2 className="truncate text-base font-semibold">{title}</h2>
          {load.kind === "ready" && (
            <p role="status" className="mt-0.5 text-xs text-muted-foreground">
              {save === "saved" ? (
                "Saved"
              ) : save === "saving" ? (
                "Saving…"
              ) : (
                <>
                  Couldn&apos;t save.{" "}
                  <button
                    type="button"
                    className="underline hover:text-foreground"
                    onClick={() => setRetry((n) => n + 1)}
                  >
                    Retry
                  </button>
                </>
              )}
            </p>
          )}
        </div>
        <Button variant="ghost" size="icon" aria-label="Close notes" onClick={onClose}>
          <X aria-hidden="true" />
        </Button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {load.kind === "loading" ? (
          <div className="flex flex-col gap-3 px-5 py-4" aria-hidden="true">
            <div className="h-4 w-2/3 animate-pulse rounded bg-muted" />
            <div className="h-4 w-full animate-pulse rounded bg-muted" />
            <div className="h-4 w-4/5 animate-pulse rounded bg-muted" />
          </div>
        ) : load.kind === "error" ? (
          <div className="flex flex-col items-start gap-3 px-5 py-4">
            <p className="text-sm text-muted-foreground">{load.message}</p>
            <Button size="sm" variant="outline" onClick={() => setAttempt((n) => n + 1)}>
              Try again
            </Button>
          </div>
        ) : (
          <TopicNotesEditor
            token={load.token}
            projectId={projectId}
            topicId={topicId}
            blocks={load.blocks}
            retry={retry}
            onStatus={setSave}
          />
        )}
      </div>
    </aside>
  );
}
