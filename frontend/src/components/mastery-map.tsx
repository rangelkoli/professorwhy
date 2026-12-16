import { Check, MessageSquare } from "lucide-react";
import Link from "next/link";

import { DeleteMasteryNode } from "@/components/delete-mastery-node";
import { GraphCanvas, type CanvasNode } from "@/components/graph-canvas";
import { layered, place } from "@/lib/graph";
import type { MasteryNode } from "@/lib/mastery";

const NODE = { w: 200, h: 68, gapX: 24, gapY: 44 };
const PAD = 20;

type Topic = {
  id: string;
  title: string;
  summary: string;
  requires: string[];
  sourceType?: string;
  sourceId?: string;
  sourceLabel?: string;
  kind?: string;
};

function projectTarget(sourceId?: string) {
  const match = sourceId?.match(/^(\d+):(.+)$/);
  return match ? { projectId: match[1], topicId: match[2] } : null;
}

export function MasteryMap({ nodes = [] }: { nodes?: MasteryNode[] }) {
  const knownIds = new Set(nodes.map((node) => node.id));
  const topics: Topic[] = nodes.map((node) => ({
    id: node.id,
    title: node.title,
    summary: node.summary,
    requires: (node.requires ?? []).filter((ref) => ref !== node.id && knownIds.has(ref)),
    sourceType: node.source_type,
    sourceId: node.source_id,
    sourceLabel: node.source_label,
    kind: node.kind,
  }));

  if (topics.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-border bg-card/50 px-6 py-10 text-center">
        <p className="text-sm text-muted-foreground">
          Finish a topic or add one from Chat and it appears here as part of your mastery map.
        </p>
        <Link
          href="/dashboard/chat"
          className="mt-3 inline-flex text-sm font-medium text-[#5B3FD0] underline-offset-4 hover:underline"
        >
          Open Chat
        </Link>
      </div>
    );
  }

  const ids = topics.map((topic) => topic.id);
  const edges = topics.flatMap((topic) => topic.requires.map((from) => ({ from, to: topic.id })));
  const layout = layered(ids, edges);
  const placed = place(layout, NODE);
  const positions = new Map(placed.nodes.map((node) => [node.id, node]));

  const canvasNodes: CanvasNode[] = topics.flatMap((topic) => {
    const pos = positions.get(topic.id);
    if (!pos) return [];
    const rawId = topic.id.replace(/^chat:/, "");
    const target = topic.sourceType === "project" ? projectTarget(topic.sourceId) : null;
    const secondary =
      topic.sourceLabel || (topic.sourceType === "chat" ? "From chat" : "Knowledge graph");
    const card = (
      <span className="min-w-0 flex-1">
        <span className="line-clamp-2 block text-sm leading-5 font-medium">{topic.title}</span>
        <span className="block truncate text-[11px] text-muted-foreground">{secondary}</span>
      </span>
    );
    const content = (
      <div className="group relative h-full w-full">
        {target ? (
          <Link
            href={`/dashboard/projects/${target.projectId}?topic=${target.topicId}`}
            title={topic.summary ? `${topic.title} · ${topic.summary}` : topic.title}
            className="flex h-full w-full items-center gap-2.5 overflow-hidden rounded-2xl border border-emerald-600/35 bg-card px-3.5 pr-8 shadow-[0_1px_2px_rgba(0,0,0,0.04)] transition-colors hover:bg-muted/40 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
          >
            <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white">
              <Check aria-hidden="true" className="size-3" strokeWidth={2.5} />
            </span>
            {card}
          </Link>
        ) : (
          <div
            title={topic.summary ? `${topic.title} · ${topic.summary}` : topic.title}
            className="flex h-full w-full items-center gap-2.5 overflow-hidden rounded-2xl border border-[#7251FA]/35 bg-card px-3.5 pr-8 shadow-[0_1px_2px_rgba(0,0,0,0.04)]"
          >
            <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-[#7251FA] text-white">
              <MessageSquare aria-hidden="true" className="size-2.5" />
            </span>
            {card}
          </div>
        )}
        <DeleteMasteryNode nodeId={rawId} title={topic.title} />
      </div>
    );
    return [
      {
        id: topic.id,
        x: pos.x + PAD,
        y: pos.y + PAD,
        w: NODE.w,
        h: NODE.h,
        content,
      },
    ];
  });

  return (
    <div className="@container">
      <p className="mb-3 text-xs text-muted-foreground">
        {topics.length} {topics.length === 1 ? "topic" : "topics"} on your mastery map,
        connected by what builds on what.
      </p>
      <div className="rounded-xl bg-[radial-gradient(var(--color-border)_1px,transparent_1px)] [background-size:20px_20px]">
        <GraphCanvas
          width={placed.width + PAD * 2}
          height={placed.height + PAD * 2}
          nodes={canvasNodes}
          edges={edges.map((edge) => ({ ...edge, tone: "done" as const }))}
          idPrefix="mastery"
          scrollHint
        />
      </div>
    </div>
  );
}
