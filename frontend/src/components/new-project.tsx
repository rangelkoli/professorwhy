"use client";

import { ArrowUp, BookOpen, ListChecks, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Whiteboard } from "@/components/whiteboard";
import { roadmapFor } from "@/lib/roadmaps";

const SUGGESTIONS = ["Photosynthesis", "TCP handshakes", "Bayes' theorem"];

export function NewProject({ created }: { created: string | null }) {
  const router = useRouter();
  const [topic, setTopic] = useState("");
  const textarea = useRef<HTMLTextAreaElement>(null);

  if (created) {
    const steps = roadmapFor(created);

    return (
      <div className="flex min-h-0 flex-1 flex-col gap-8">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
              Project
            </p>
            <h1
              tabIndex={-1}
              autoFocus
              className="mt-2 text-balance text-3xl font-semibold tracking-tight outline-none"
            >
              {created}
            </h1>
            <p className="mt-2 max-w-lg text-pretty text-sm text-muted-foreground">
              A {steps.length}-part path, built from your question. Work through
              it in order, or jump to the part that is unclear.
            </p>
          </div>
          <Button asChild variant="ghost" size="icon">
            <Link href="/dashboard/new" aria-label="Start another project">
              <X />
            </Link>
          </Button>
        </div>

        <Whiteboard steps={steps} />

        {/* ponytail: mock, no handlers until a project exists */}
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button">
            <BookOpen />
            Start with “{steps[0].title}”
          </Button>
          <Button type="button" variant="outline">
            <ListChecks />
            Take the quiz first
          </Button>
        </div>
      </div>
    );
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
            const value = topic.trim();
            if (value)
              router.push(`/dashboard/new?topic=${encodeURIComponent(value)}`);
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
              disabled={!topic.trim()}
              className="flex size-8 items-center justify-center rounded-full bg-primary text-primary-foreground transition-[background-color,transform] hover:opacity-90 active:scale-95 disabled:bg-muted disabled:text-muted-foreground/60 disabled:active:scale-100"
            >
              <ArrowUp className="size-4" />
            </button>
          </div>
        </form>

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
