"use client";

import { useAuth } from "@clerk/nextjs";
import { ArrowUp } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";

import { roadmapFor } from "@/lib/roadmaps";

const SUGGESTIONS = ["Photosynthesis", "TCP handshakes", "Bayes' theorem"];
const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

export function NewProject() {
  const router = useRouter();
  const { getToken } = useAuth();
  const [topic, setTopic] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const textarea = useRef<HTMLTextAreaElement>(null);

  async function createProject() {
    const value = topic.trim();
    if (!value || saving) return;
    setSaving(true);
    setError(null);
    try {
      const token = await getToken();
      if (!token) throw new Error("Not authenticated");
      const res = await fetch(`${API_URL}/api/projects`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          title: value,
          goal: `Learn ${value}`,
          roadmap: roadmapFor(value),
        }),
      });
      if (!res.ok) throw new Error(`Could not create project (${res.status})`);
      const project: { id: string } = await res.json();
      router.push(`/dashboard/projects/${project.id}`);
      router.refresh();
    } catch {
      setError("Could not create the project. Try again.");
      setSaving(false);
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col items-center justify-center pb-16">
      <div className="w-full max-w-xl">
        <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
          New project
        </p>
        <h1 className="mt-3 text-balance text-3xl font-semibold tracking-tight md:text-4xl">
          What do you want to learn?
        </h1>
        <p className="mt-3 text-pretty text-sm text-muted-foreground">
          Name one topic. professorwhy turns it into a path you can work
          through, in order.
        </p>

        <form
          onSubmit={(event) => {
            event.preventDefault();
            void createProject();
          }}
          className="mt-8 rounded-3xl border border-border bg-card p-2 shadow-[0_2px_10px_rgba(0,0,0,0.04)] transition-[border-color,box-shadow] focus-within:border-foreground/25 focus-within:shadow-[0_4px_20px_rgba(0,0,0,0.06)]"
        >
          <textarea
            ref={textarea}
            value={topic}
            onChange={(event) => setTopic(event.target.value)}
            onKeyDown={(event) => {
              if (
                event.key === "Enter" &&
                !event.shiftKey &&
                !event.nativeEvent.isComposing
              ) {
                event.preventDefault();
                event.currentTarget.form?.requestSubmit();
              }
            }}
            autoFocus
            placeholder="e.g. how DNS resolves a domain name"
            aria-label="Topic to learn"
            className="field-sizing-content max-h-[30dvh] min-h-14 w-full resize-none bg-transparent px-3 pt-2 pb-1 font-marker text-base leading-6 outline-none [scrollbar-width:thin] placeholder:text-muted-foreground/70 md:text-sm"
          />
          <div className="flex items-center justify-between gap-2 px-0.5 pb-0.5">
            <span className="pl-2 text-xs text-muted-foreground/70">
              Enter to start
            </span>
            <button
              type="submit"
              aria-label="Create project"
              disabled={!topic.trim() || saving}
              className="flex size-8 items-center justify-center rounded-full bg-primary text-primary-foreground transition-[background-color,transform] hover:opacity-90 active:scale-95 disabled:bg-muted disabled:text-muted-foreground/60 disabled:active:scale-100"
            >
              <ArrowUp className="size-4" />
            </button>
          </div>
        </form>

        {error && (
          <p role="alert" className="mt-3 text-sm text-destructive">
            {error}
          </p>
        )}

        <div className="mt-4 flex flex-wrap gap-2">
          {SUGGESTIONS.map((suggestion) => (
            <button
              key={suggestion}
              type="button"
              onClick={() => {
                setTopic(suggestion);
                textarea.current?.focus();
              }}
              className="rounded-full border border-border px-3 py-1 text-xs text-muted-foreground transition-colors hover:border-foreground/25 hover:text-foreground"
            >
              {suggestion}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
