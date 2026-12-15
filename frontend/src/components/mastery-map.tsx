import { Check, MessageSquare } from "lucide-react";
import Link from "next/link";

import { DeleteMasteryNode } from "@/components/delete-mastery-node";
import { GraphCanvas, type CanvasNode } from "@/components/graph-canvas";
import { layered, place } from "@/lib/graph";
import type { MasteryNode } from "@/lib/mastery";
import type { Project } from "@/lib/projects";

const NODE = { w: 200, h: 68, gapX: 24, gapY: 44 };
const PAD = 20;

type MasteredTopic = {
  id: string;
  topicId: string;
  projectId: string;
  title: string;
  projectTitle: string;
  requires: string[];
  source: "project" | "chat";
  rawId?: string;
  summary?: string;
};

function masteredTopics(projects: Project[], nodes: MasteryNode[]): MasteredTopic[] {
  const projectTopics = projects.flatMap((project) => {
    const done = project.topics.filter((topic) => topic.status === "done");
    return done.map((topic) => ({
      id: `${project.id}:${topic.id}`,
      topicId: topic.id,
      projectId: project.id,
      title: topic.title,
      projectTitle: project.title,
      requires: (topic.requires ?? []).map((ref) => `${project.id}:${ref}`),
      source: "project" as const,
    }));
  });
  const chatTopics = nodes.map((node) => ({
    id: node.id,
    topicId: "",
    projectId: "",
    title: node.title,
    projectTitle: "From chat",
    requires: node.requires,
    source: "chat" as const,
    rawId: node.id.replace(/^chat:/, ""),
    summary: node.summary,
  }));
  return [...projectTopics, ...chatTopics];
}

export function MasteryMap({
  projects,
  nodes = [],
}: {
  projects: Project[];
  nodes?: MasteryNode[];
}) {
  const all = masteredTopics(projects, nodes);
  const knownIds = new Set(all.map((topic) => topic.id));
  const mastered = all.map((topic) => ({
    ...topic,
    requires: topic.requires.filter((ref) => ref !== topic.id && knownIds.has(ref)),
  }));
  if (mastered.length === 0) {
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

  const ids = mastered.map((topic) => topic.id);
  const edges = mastered.flatMap((topic) => topic.requires.map((from) => ({ from, to: topic.id })));
  const layout = layered(ids, edges);
  const placed = place(layout, NODE);
  const positions = new Map(placed.nodes.map((node) => [node.id, node]));

  const canvasNodes: CanvasNode[] = mastered.flatMap((topic) => {
    const pos = positions.get(topic.id);
    if (!pos) return [];
    const content =
      topic.source === "chat" ? (
        <div className="group relative h-full w-full">
          <div
            title={topic.summary ? `${topic.title} · ${topic.summary}` : topic.title}
            className="flex h-full w-full items-center gap-2.5 rounded-2xl border border-[#7251FA]/35 bg-card px-3.5 pr-8 shadow-[0_1px_2px_rgba(0,0,0,0.04)]"
          >
            <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-[#7251FA] text-white">
              <MessageSquare aria-hidden="true" className="size-2.5" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="line-clamp-2 block text-sm leading-5 font-medium">
                {topic.title}
              </span>
              <span className="block truncate text-[11px] text-muted-foreground">
                From chat
              </span>
            </span>
          </div>
          <DeleteMasteryNode nodeId={topic.rawId!} title={topic.title} />
        </div>
      ) : (
        <Link
          href={`/dashboard/projects/${topic.projectId}?topic=${topic.topicId}`}
          title={`${topic.title} · ${topic.projectTitle}`}
          className="flex h-full w-full items-center gap-2.5 rounded-2xl border border-emerald-600/35 bg-card px-3.5 shadow-[0_1px_2px_rgba(0,0,0,0.04)] transition-colors hover:bg-muted/40 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
        >
          <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white">
            <Check aria-hidden="true" className="size-3" strokeWidth={2.5} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="line-clamp-2 block text-sm leading-5 font-medium">
              {topic.title}
            </span>
            <span className="block truncate text-[11px] text-muted-foreground">
              {topic.projectTitle}
            </span>
          </span>
        </Link>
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
        {mastered.length} {mastered.length === 1 ? "topic" : "topics"} on your mastery map,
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
