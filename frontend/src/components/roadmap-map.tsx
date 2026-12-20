"use client";

import {
  Background,
  BackgroundVariant,
  Controls,
  Handle,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useNodesInitialized,
  useNodesState,
  useReactFlow,
  type Edge,
  type EdgeProps,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import "@xyflow/react/style.css";
import { BookOpen, Check, Network } from "lucide-react";
import Link from "next/link";
import { memo, useEffect, useRef } from "react";

import { ProjectIllustration } from "@/components/project-illustration";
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
      <span className="flex size-5 shrink-0 items-center justify-center rounded-full border-2 border-brand">
        <span className="size-1.5 rounded-full bg-brand-solid" />
      </span>
    );
  }
  return (
    <span className="flex size-5 shrink-0 items-center justify-center rounded-full border border-border">
      <span className="size-1.5 rounded-full bg-foreground/25" />
    </span>
  );
}

const NODE = { w: 248, h: 76, gapX: 28, gapY: 44 };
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
  todo: "Not started",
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
              stroke="var(--brand)"
              strokeWidth={2.25}
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
            />
          </svg>
          <span
            aria-hidden="true"
            className="absolute -top-7 left-3 font-marker text-xs leading-5 font-semibold text-brand"
          >
            Up next
          </span>
        </>
      )}
      <Link
        href={`/dashboard/projects/${projectId}?topic=${topic.id}`}
        aria-current={status === "current" ? "step" : undefined}
        className="flex h-full min-w-0 flex-1 items-center gap-2.5 rounded-l-2xl py-2 pl-3 pr-1.5 focus-visible:ring-3 focus-visible:ring-ring focus-visible:outline-none"
      >
        <span className="relative shrink-0">
          <ProjectIllustration
            projectId={projectId}
            topicId={topic.id}
            alt=""
            className="size-11 overflow-hidden rounded-xl border border-border/50 bg-muted/35"
            fallback={
              <span className="flex size-11 items-center justify-center rounded-xl border border-border/50 bg-muted/35 text-muted-foreground">
                <BookOpen className="size-4" aria-hidden="true" />
              </span>
            }
          />
          <span className="absolute -right-1.5 -bottom-1.5 rounded-full bg-card p-0.5 shadow-[0_1px_2px_rgba(0,0,0,0.08)]">
            <TopicMark status={status} />
          </span>
        </span>
        <span className="min-w-0 flex-1">
          {step !== undefined && (
            <span aria-hidden="true" className="block text-[11px] leading-4 text-muted-foreground tabular-nums">
              {String(step).padStart(2, "0")}
            </span>
          )}
          <span
            title={topic.title}
            className={`line-clamp-2 min-w-0 break-words text-sm leading-5 font-medium ${status === "todo" ? "text-foreground/80" : ""}`}
          >
            {topic.title}
          </span>
          <span className="sr-only">
            , {STATUS_LABEL[status]}
            {buildsOn.length > 0 && `, builds on ${buildsOn.join(", ")}`}
          </span>
        </span>
      </Link>
      <Link
        href={`/dashboard/projects/${projectId}?concepts=${topic.id}`}
        aria-label={`Concept map for ${topic.title}`}
        title="Concept map"
        className="mr-2 flex size-8 shrink-0 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring focus-visible:outline-none"
      >
        <Network aria-hidden="true" className="size-4" />
      </Link>
    </div>
  );
}

type TopicData = {
  projectId: string;
  topic: Topic;
  status: TopicStatus;
  buildsOn: number[];
};
type TopicFlowNode = Node<TopicData, "topic">;
type RoadmapEdgeData = { tone?: "done"; insetStart?: number; insetEnd?: number };
type RoadmapFlowEdge = Edge<RoadmapEdgeData, "roadmap">;

const TopicFlow = memo(function TopicFlow({ data }: NodeProps<TopicFlowNode>) {
  return (
    <div className="h-full w-full">
      <Handle type="target" position={Position.Top} isConnectable={false} className="opacity-0!" />
      <TopicNode
        projectId={data.projectId}
        topic={data.topic}
        status={data.status}
        buildsOn={data.buildsOn}
      />
      <Handle type="source" position={Position.Bottom} isConnectable={false} className="opacity-0!" />
    </div>
  );
});

const RoadmapEdge = memo(function RoadmapEdge({
  sourceX,
  sourceY,
  targetX,
  targetY,
  data,
}: EdgeProps<RoadmapFlowEdge>) {
  const sx = sourceX;
  const sy = sourceY + (data?.insetStart ?? 0);
  const tx = targetX;
  const ty = targetY - (data?.insetEnd ?? 0);
  const vertical = ty > sy;
  const cx = vertical ? tx : (sx + tx) / 2;
  const cy = vertical ? (sy + ty) / 2 : ty;
  const path = vertical
    ? `M ${sx} ${sy} C ${sx} ${cy} ${cx} ${cy} ${tx} ${ty}`
    : `M ${sx} ${sy} C ${cx} ${sy} ${cx} ${ty} ${tx} ${ty}`;
  const angle = Math.atan2(ty - cy, tx - cx);
  const backX = tx - 6 * Math.cos(angle);
  const backY = ty - 6 * Math.sin(angle);
  const wingX = 3 * Math.sin(angle);
  const wingY = -3 * Math.cos(angle);
  const arrow = `${tx},${ty} ${backX + wingX},${backY + wingY} ${backX - wingX},${backY - wingY}`;
  const done = data?.tone === "done";
  return (
    <g style={{ pointerEvents: "none" }}>
      <path
        d={path}
        fill="none"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
        className={done ? "stroke-emerald-600/70" : "stroke-foreground/30"}
      />
      <polygon points={arrow} className={done ? "fill-emerald-600/70" : "fill-foreground/40"} />
    </g>
  );
});

const nodeTypes = { topic: TopicFlow };
const edgeTypes = { roadmap: RoadmapEdge };

function RoadmapCanvas({
  nodes: initialNodes,
  edges,
  focusId,
}: {
  nodes: TopicFlowNode[];
  edges: RoadmapFlowEdge[];
  focusId?: string;
}) {
  const [nodes, , onNodesChange] = useNodesState(initialNodes);
  const flow = useReactFlow();
  const initialized = useNodesInitialized();
  const fitted = useRef(false);
  const fitOptions = {
    padding: { top: 48, right: 56, bottom: 24, left: 24 },
    maxZoom: 0.85,
  };
  useEffect(() => {
    if (!initialized || fitted.current) return;
    const focus = initialNodes.find((node) => node.id === focusId) ?? initialNodes[0];
    if (!focus) return;
    fitted.current = true;
    void flow.fitView({ ...fitOptions, duration: 0 });
    // ponytail: initial framing only; resize keeps the user's pan and zoom.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialized, flow]);
  return (
    <div className="h-[70dvh] max-h-[760px] min-h-96 w-full overflow-hidden rounded-xl border border-border">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        onNodesChange={onNodesChange}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        minZoom={0.2}
        maxZoom={1.5}
        fitViewOptions={fitOptions}
        preventScrolling={false}
        zoomOnScroll={false}
        zoomOnPinch
        zoomOnDoubleClick={false}
        panActivationKeyCode={null}
        nodesConnectable={false}
        nodesFocusable={false}
        edgesFocusable={false}
        elementsSelectable={false}
      >
        <Background variant={BackgroundVariant.Dots} gap={20} size={1} color="var(--color-border)" />
        <Controls showInteractive={false} position="top-right" fitViewOptions={fitOptions} />
      </ReactFlow>
    </div>
  );
}

export function RoadmapMap({ project }: { project: Project }) {
  const { ids, edges } = roadmapGraph(project.topics);
  const layout = layered(ids, edges);
  const placed = place(layout, NODE);
  const byId = new Map(project.topics.map((topic) => [topic.id, topic]));
  const position = new Map(project.topics.map((topic, index) => [topic.id, index + 1]));
  const current = project.topics.find((topic) => topic.status !== "done");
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

  const positions = new Map(placed.nodes.map((node) => [node.id, node]));
  const nodes: TopicFlowNode[] = project.topics.flatMap((topic) => {
    const pos = positions.get(topic.id);
    if (!pos) return [];
    return [
      {
        id: topic.id,
        type: "topic",
        position: { x: pos.x + PAD_X, y: pos.y + PAD_Y },
        width: NODE.w,
        height: NODE.h,
        data: {
          projectId: project.id,
          topic,
          status: statusOf(topic.id),
          buildsOn: buildsOnOf(topic),
        },
      },
    ];
  });

  const canvasEdges: RoadmapFlowEdge[] = edges.map((edge) => ({
    id: `${edge.from}-${edge.to}`,
    source: edge.from,
    target: edge.to,
    type: "roadmap",
    data: {
      tone: byId.get(edge.from)?.status === "done" ? "done" : undefined,
      insetStart: edge.from === current?.id ? 8 : undefined,
      insetEnd: edge.to === current?.id ? 8 : undefined,
    },
  }));

  const signature = project.topics.map((topic) => `${topic.id}:${topic.status}`).join(",");

  return (
    <ReactFlowProvider key={signature}>
      <RoadmapCanvas nodes={nodes} edges={canvasEdges} focusId={current?.id} />
    </ReactFlowProvider>
  );
}
