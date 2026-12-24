"use client";

import { useAuth } from "@clerk/nextjs";
import { LoaderCircle } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import { GraphCanvas, type CanvasNode } from "@/components/graph-canvas";
import { layered, place, postGraph, type Idea, type TopicGraph } from "@/lib/graph";
import type { Depth } from "@/lib/probe";

type State =
  | { kind: "loading" }
  | { kind: "no-lesson" }
  | { kind: "error" }
  | { kind: "ready"; graph: TopicGraph };

const NODE = { w: 176, h: 64, gapX: 24, gapY: 44 };

const KIND_CLASS: Record<Idea["kind"], string> = {
  claim: "border-border bg-card",
  concept: "border-border bg-muted",
  misconception: "border-dashed border-destructive/50 bg-card",
};

const KIND_LABEL: Partial<Record<Idea["kind"], string>> = {
  misconception: "Common mistake",
};

function initialState(graph: TopicGraph | "no-lesson" | "error" | undefined): State {
  if (graph === undefined) return { kind: "loading" };
  if (graph === "no-lesson" || graph === "error") return { kind: graph };
  return { kind: "ready", graph };
}

export function KnowledgeGraph({
  projectId,
  topicId,
  topicTitle,
  graph,
  known = false,
  depth = "standard",
}: {
  projectId: string;
  topicId: string;
  topicTitle: string;
  graph?: TopicGraph | "no-lesson" | "error";
  known?: boolean;
  depth?: Depth;
}) {
  const { getToken } = useAuth();
  const [state, setState] = useState<State>(() => initialState(graph));
  const [attempt, setAttempt] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  const detailRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (selected) detailRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [selected]);

  useEffect(() => {
    if (graph !== undefined) return;
    let cancelled = false;
    (async () => {
      try {
        const token = await getToken();
        if (!token) throw new Error("Not authenticated");
        const result = await postGraph(token, projectId, topicId);
        if (cancelled) return;
        setState(result === "no-lesson" ? { kind: "no-lesson" } : { kind: "ready", graph: result });
      } catch {
        if (!cancelled) setState({ kind: "error" });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [attempt, getToken, graph, projectId, topicId]);

  if (state.kind === "loading") {
    return (
      <p role="status" className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
        <LoaderCircle aria-hidden="true" className="size-4 shrink-0 motion-safe:animate-spin" />
        Mapping this lesson&apos;s ideas. This takes a few seconds.
      </p>
    );
  }

  if (state.kind === "no-lesson") {
    return (
      <div className="rounded-2xl border border-dashed border-border bg-card/50 px-6 py-8 text-center">
        <p className="text-sm text-muted-foreground">
          {known
            ? "You marked this topic done without saving a lesson. Open the whiteboard to write one; its concept map appears once it's saved."
            : "This topic has no lesson yet. Open the whiteboard to write it; its concept map appears once it's saved."}
        </p>
        <Link
          href={`/dashboard/projects/${projectId}?topic=${topicId}`}
          className="mt-3 inline-flex rounded-sm text-sm font-medium text-brand underline-offset-4 hover:underline focus-visible:ring-3 focus-visible:ring-ring focus-visible:outline-none"
        >
          Open whiteboard
        </Link>
      </div>
    );
  }

  if (state.kind === "error") {
    return (
      <div className="rounded-2xl border border-dashed border-border bg-card/50 px-6 py-8 text-center">
        <p role="alert" className="text-sm text-destructive">
          Could not map this lesson.
        </p>
        <button
          type="button"
          onClick={() => {
            setState({ kind: "loading" });
            setAttempt((value) => value + 1);
          }}
          className="mt-3 inline-flex rounded-sm text-sm font-medium text-brand underline-offset-4 hover:underline focus-visible:ring-3 focus-visible:ring-ring focus-visible:outline-none"
        >
          Try again
        </button>
      </div>
    );
  }

  const { graph: ready } = state;
  const layout = layered(
    ready.ideas.map((idea) => idea.id),
    ready.links,
  );
  const placed = place(layout, NODE, 3);
  const byId = new Map(ready.ideas.map((idea) => [idea.id, idea]));
  const outgoing = (id: string) => ready.links.filter((link) => link.from === id);
  const labelOf = (id: string) => byId.get(id)?.label ?? id;

  const positions = new Map(placed.nodes.map((node) => [node.id, node]));
  const nodes: CanvasNode[] = ready.ideas.flatMap((idea) => {
    const pos = positions.get(idea.id);
    if (!pos) return [];
    const { x, y } = pos;
    const id = idea.id;
    const links = outgoing(id);
    const active = selected === id;
    return [
      {
        id,
        x,
        y,
        w: NODE.w,
        h: NODE.h,
        content: (
          <button
            type="button"
            aria-pressed={active}
            onClick={() => setSelected(active ? null : id)}
            className={`flex h-full w-full flex-col items-center justify-center gap-0.5 rounded-2xl border px-2 text-center text-xs leading-4 font-medium transition-colors hover:border-foreground/25 focus-visible:ring-3 focus-visible:ring-ring focus-visible:outline-none ${
              KIND_CLASS[idea.kind]
            } ${active ? "border-solid border-foreground/60 bg-card ring-3 ring-foreground/10" : ""}`}
          >
            {KIND_LABEL[idea.kind] && (
              <span className="text-[10px] leading-none font-normal text-destructive">
                {KIND_LABEL[idea.kind]}
              </span>
            )}
            <span className="line-clamp-2">{idea.label}</span>
            {links.length > 0 && (
              <span className="sr-only">
                {links.map((link) => `${link.relation} ${labelOf(link.to)}`).join(". ")}
              </span>
            )}
          </button>
        ),
      },
    ];
  });

  const edges = ready.links.map((link) => ({
    from: link.from,
    to: link.to,
    label: link.relation,
  }));

  const picked = selected ? byId.get(selected) : undefined;
  const pickedLinks = picked ? outgoing(picked.id) : [];

  return (
    <>
      <p className="mb-3 text-xs text-muted-foreground">
        Ideas from {topicTitle}. Pick a node to read its summary and links.
      </p>
      <GraphCanvas
        width={placed.width}
        height={placed.height}
        nodes={nodes}
        edges={edges}
        idPrefix={`topic-${topicId}`}
        scrollHint
      />
      <div aria-live="polite">
        {picked && (
          <div ref={detailRef} className="mx-auto mt-4 max-w-md rounded-2xl border border-border bg-card p-4">
            {KIND_LABEL[picked.kind] && (
              <p className="text-[10px] font-medium text-destructive">{KIND_LABEL[picked.kind]}</p>
            )}
            <p className="text-sm font-medium">{picked.label}</p>
            <p className="mt-1 text-sm text-muted-foreground">{picked.summary}</p>
            {picked.parts.length > 0 && (
              <p className="mt-2 text-xs text-muted-foreground">
                {depth === "in_depth"
                  ? "Covered across this lesson"
                  : `From part ${picked.parts.map((part) => part + 1).join(", ")}`}
              </p>
            )}
            {pickedLinks.length > 0 && (
              <ul className="mt-2 space-y-1 text-xs text-muted-foreground">
                {pickedLinks.map((link, index) => (
                  <li key={`${link.to}-${index}`}>
                    {link.relation} <em>{labelOf(link.to)}</em>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </>
  );
}
