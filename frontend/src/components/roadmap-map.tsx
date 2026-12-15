import { Check, Network } from "lucide-react";
import Link from "next/link";

import { GraphCanvas, type CanvasNode } from "@/components/graph-canvas";
import { layered, place, roadmapGraph } from "@/lib/graph";
import type { Project, TopicStatus } from "@/lib/projects";

export function TopicMark({ status }: { status: TopicStatus }) {
  if (status === "done") {
    return (
      <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white">
        <Check className="size-3" strokeWidth={2.5} />
      </span>
    );
  }
  if (status === "current") {
    return (
      <span className="flex size-5 shrink-0 items-center justify-center rounded-full border-2 border-[#7251FA]">
        <span className="size-1.5 rounded-full bg-[#7251FA]" />
      </span>
    );
  }
  return (
    <span className="flex size-5 shrink-0 items-center justify-center rounded-full border border-border">
      <span className="size-1.5 rounded-full bg-foreground/25" />
    </span>
  );
}

const NODE = { w: 208, h: 64, gapX: 24, gapY: 40 };

const STATUS_CLASS: Record<TopicStatus, string> = {
  done: "border-emerald-600/40 bg-emerald-50/40",
  current: "border-[#7251FA] bg-card ring-3 ring-[#7251FA]/15",
  todo: "border-border bg-card",
};

export function RoadmapMap({ project }: { project: Project }) {
  const { ids, edges } = roadmapGraph(project.topics);
  const layout = layered(ids, edges);
  const placed = place(layout, NODE);
  const byId = new Map(project.topics.map((topic) => [topic.id, topic]));
  const position = new Map(project.topics.map((topic, index) => [topic.id, index + 1]));
  const current =
    project.topics.find((topic) => topic.status === "current") ??
    project.topics.find((topic) => topic.status !== "done");
  const statusOf = (id: string): TopicStatus => {
    const topic = byId.get(id);
    if (!topic) return "todo";
    if (topic.status === "done") return "done";
    return topic.id === current?.id ? "current" : "todo";
  };

  const positions = new Map(placed.nodes.map((node) => [node.id, node]));
  const nodes: CanvasNode[] = project.topics.flatMap((topic) => {
    const pos = positions.get(topic.id);
    if (!pos) return [];
    const { x, y } = pos;
    const id = topic.id;
    const status = statusOf(id);
    const buildsOn = [...new Set(topic.requires ?? [])]
      .map((ref) => position.get(ref))
      .filter((value): value is number => value !== undefined && value < position.get(id)!)
      .sort((a, b) => a - b);
    return [
      {
        id,
        x,
        y,
        w: NODE.w,
        h: NODE.h,
        content: (
          <>
            <Link
              href={`/dashboard/projects/${project.id}?topic=${topic.id}`}
              className={`flex h-full w-full items-center rounded-2xl border px-3 py-2 shadow-[0_1px_3px_rgba(0,0,0,0.03)] transition-colors hover:border-foreground/20 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none ${STATUS_CLASS[status]}`}
            >
              <span className="flex min-w-0 items-center gap-2 pr-7">
                <TopicMark status={status} />
                <span
                  title={topic.title}
                  className="line-clamp-2 min-w-0 flex-1 text-sm leading-5 font-medium"
                >
                  {topic.title}
                </span>
              </span>
              {buildsOn.length > 0 && (
                <span className="sr-only">Builds on {buildsOn.join(", ")}</span>
              )}
            </Link>
            <Link
              href={`/dashboard/projects/${project.id}?concepts=${topic.id}`}
              aria-label={`Concept map for ${topic.title}`}
              className="absolute top-1 right-1 flex size-8 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
            >
              <Network aria-hidden="true" className="size-4" />
            </Link>
          </>
        ),
      },
    ];
  });

  const canvasEdges = edges.map((edge) => ({
    ...edge,
    tone: byId.get(edge.from)?.status === "done" ? ("done" as const) : undefined,
  }));

  const skips = edges.some((edge) => {
    const from = layout.get(edge.from)?.layer ?? 0;
    const to = layout.get(edge.to)?.layer ?? 0;
    return to <= from || to - from > 1;
  });

  return (
    <>
      {(placed.width > 360 || skips) && (
        <p className="mb-2 text-xs text-muted-foreground md:hidden">
          Scroll sideways to see the whole map.
        </p>
      )}
      <GraphCanvas
        width={placed.width}
        height={placed.height}
        nodes={nodes}
        edges={canvasEdges}
        idPrefix="roadmap"
      />
    </>
  );
}
