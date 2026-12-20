"use client";

import { X } from "lucide-react";

import { ProjectNotes } from "@/components/project-notes";
import { Button } from "@/components/ui/button";

export function ProjectNotesDrawer({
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
  return (
    <aside
      aria-label="Notes"
      className="topic-notes pointer-events-auto absolute inset-y-0 right-0 z-30 flex w-full flex-col border-l border-border bg-card shadow-2xl sm:relative sm:inset-auto sm:z-auto sm:w-[480px] sm:shrink-0 sm:shadow-none"
      onKeyDown={(event) => {
        if (event.key === "Escape" && !document.getElementById("bn-suggestion-menu")) {
          event.stopPropagation();
          onClose();
        }
      }}
    >
      <header className="flex items-start justify-between gap-3 border-b border-border px-5 py-4">
        <div className="min-w-0">
          <p className="text-xs font-medium tracking-wide text-muted-foreground">Notes</p>
          <h2 className="truncate text-base font-semibold">{title}</h2>
        </div>
        <Button variant="ghost" size="icon" aria-label="Close notes" onClick={onClose}>
          <X aria-hidden="true" />
        </Button>
      </header>
      <ProjectNotes key={projectId} projectId={projectId} topicId={topicId} flush />
    </aside>
  );
}
