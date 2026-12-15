import { Check, Network } from "lucide-react";
import Link from "next/link";

import { GraphCanvas, type CanvasNode } from "@/components/graph-canvas";
import { layered, place, roadmapGraph } from "@/lib/graph";
import type { Project, Topic, TopicStatus } from "@/lib/projects";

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

const NODE = { w: 200, h: 64, gapX: 24, gapY: 40 };
const PAD_X = 24;
const PAD_Y = 36;
const LOOP =
  "M 9 3 C 40 -2, 88 -3, 97 9 C 102 32, 102 78, 95 93 C 72 102, 22 102, 4 94 C -2 74, -3 22, 3 8 C 5 3, 10 1, 17 0";

const STATUS_CLASS: Record<TopicStatus, string> = {
  done: "border-emerald-600/35",
  current: "border-border",
  todo: "border-border",
};

const STATUS_LABEL: Record<TopicStatus, string> = {
  done: "Done",
  current: "Up next",
  todo: "Later",
};

function TopicNode({
  projectId,
  topic,
  status,
  buildsOn,
  step,
}: {
  projectId: string;
  topic: Topic;
  status: TopicStatus;
  buildsOn: number[];
  step?: number;
}) {
  return (
    <div
      className={`relative flex h-full w-full items-center rounded-2xl border bg-card shadow-[0_1px_2px_rgba(0,0,0,0.04)] transition-colors hover:bg-muted/40 ${STATUS_CLASS[status]}`}
    >
      {status === "current" && (
        <>
          <svg
            aria-hidden="true"
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            className="pointer-events-none absolute -top-2 -left-2 h-[calc(100%+16px)] w-[calc(100%+16px)] overflow-visible"
          >
            <path
              d={LOOP}
              fill="none"
              stroke="#7251FA"
              strokeWidth={2.25}
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
            />
          </svg>
          <span
            aria-hidden="true"
            className="absolute -top-7 left-3 font-marker text-xs leading-5 font-semibold text-[#5B3FD0]"
          >
            Up next
          </span>
        </>
      )}
      <Link
        href={`/dashboard/projects/${projectId}?topic=${topic.id}`}
        aria-current={status === "current" ? "step" : undefined}
        className="flex h-full min-w-0 flex-1 items-center gap-2.5 rounded-l-2xl pl-3.5 pr-2 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
      >
        {step !== undefined && (
          <span aria-hidden="true" className="text-xs text-muted-foreground tabular-nums">
            {String(step).padStart(2, "0")}
          </span>
        )}
        <TopicMark status={status} />
        <span
          title={topic.title}
          className={`line-clamp-2 min-w-0 break-words flex-1 text-sm leading-5 font-medium ${status === "todo" ? "text-foreground/80" : ""}`}
        >
          {topic.title}
        </span>
        <span className="sr-only">
          , {STATUS_LABEL[status]}
          {buildsOn.length > 0 && `, builds on ${buildsOn.join(", ")}`}
        </span>
      </Link>
      <Link
        href={`/dashboard/projects/${projectId}?concepts=${topic.id}`}
        aria-label={`Concept map for ${topic.title}`}
        title="Concept map"
        className="mr-2 flex size-8 shrink-0 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
      >
        <Network aria-hidden="true" className="size-4" />
      </Link>
    </div>
  );
}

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
  const buildsOnOf = (topic: Topic) =>
    [...new Set(topic.requires ?? [])]
      .map((ref) => position.get(ref))
      .filter((value): value is number => value !== undefined && value < position.get(topic.id)!)
      .sort((a, b) => a - b);

  const skips = edges.some((edge) => {
    const from = layout.get(edge.from)?.layer ?? 0;
    const to = layout.get(edge.to)?.layer ?? 0;
    return to - from !== 1;
  });

  if (!skips && [...layout.values()].every((pos) => pos.slot === 0)) {
    const ordered = project.topics
      .filter((topic) => layout.has(topic.id))
      .sort((a, b) => layout.get(a.id)!.layer - layout.get(b.id)!.layer);
    return (
      <ol className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-x-4 gap-y-6 pt-6">
        {ordered.map((topic, index) => (
          <li key={topic.id} className="h-16">
            <TopicNode
              projectId={project.id}
              topic={topic}
              status={statusOf(topic.id)}
              buildsOn={buildsOnOf(topic)}
              step={index + 1}
            />
          </li>
        ))}
      </ol>
    );
  }

  const positions = new Map(placed.nodes.map((node) => [node.id, node]));
  const nodes: CanvasNode[] = project.topics.flatMap((topic) => {
    const pos = positions.get(topic.id);
    if (!pos) return [];
    return [
      {
        id: topic.id,
        x: pos.x + PAD_X,
        y: pos.y + PAD_Y,
        w: NODE.w,
        h: NODE.h,
        content: (
          <TopicNode
            projectId={project.id}
            topic={topic}
            status={statusOf(topic.id)}
            buildsOn={buildsOnOf(topic)}
          />
        ),
      },
    ];
  });

  const canvasEdges = edges.map((edge) => ({
    ...edge,
    tone: byId.get(edge.from)?.status === "done" ? ("done" as const) : undefined,
    insetStart: edge.from === current?.id ? 8 : undefined,
    insetEnd: edge.to === current?.id ? 8 : undefined,
  }));

  return (
    <div className="@container">
      <div className="rounded-xl bg-[radial-gradient(var(--color-border)_1px,transparent_1px)] [background-size:20px_20px]">
        <GraphCanvas
          width={placed.width + PAD_X * 2}
          height={placed.height + PAD_Y + 16}
          nodes={nodes}
          edges={canvasEdges}
          idPrefix="roadmap"
          scrollHint
        />
      </div>
    </div>
  );
}
