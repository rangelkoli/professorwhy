export type Relation =
  | "leads to"
  | "requires"
  | "is a"
  | "part of"
  | "example of"
  | "contrasts with";
export type Idea = {
  id: string;
  kind: "concept" | "claim" | "misconception";
  label: string;
  summary: string;
  parts: number[];
};
export type Link = { from: string; to: string; relation: Relation };
export type TopicGraph = { ideas: Idea[]; links: Link[] };

export type Position = { layer: number; slot: number };

export function layered(ids: string[], edges: { from: string; to: string }[]): Map<string, Position> {
  const index = new Map(ids.map((id, i) => [id, i]));
  const known = edges.filter((edge) => index.has(edge.from) && index.has(edge.to) && edge.from !== edge.to);
  const indegree = new Map(ids.map((id) => [id, 0]));
  const next = new Map(ids.map((id) => [id, [] as string[]]));
  for (const { from, to } of known) {
    next.get(from)!.push(to);
    indegree.set(to, indegree.get(to)! + 1);
  }

  const layer = new Map<string, number>();
  const queue = ids.filter((id) => indegree.get(id) === 0);
  for (const id of queue) layer.set(id, 0);
  for (let head = 0; head < queue.length; head++) {
    const from = queue[head];
    for (const to of next.get(from)!) {
      layer.set(to, Math.max(layer.get(to) ?? 0, layer.get(from)! + 1));
      const left = indegree.get(to)! - 1;
      indegree.set(to, left);
      if (left === 0) queue.push(to);
    }
  }

  for (const id of ids) {
    if (layer.has(id)) continue;
    const placed = known
      .filter((edge) => edge.to === id && layer.has(edge.from))
      .map((edge) => layer.get(edge.from)!);
    layer.set(id, placed.length ? Math.max(...placed) + 1 : 0);
  }

  let layerCount = 0;
  for (const value of layer.values()) layerCount = Math.max(layerCount, value + 1);
  const groups: string[][] = Array.from({ length: layerCount }, () => []);
  for (const id of ids) groups[layer.get(id)!].push(id);

  const slot = new Map<string, number>();
  for (const group of groups) group.forEach((id, i) => slot.set(id, i));
  const ordered = groups.map((group, l) => {
    if (l === 0) return group;
    const scored = group.map((id) => {
      const preds = known.filter((edge) => edge.to === id).map((edge) => slot.get(edge.from)!);
      const mean = preds.length ? preds.reduce((sum, value) => sum + value, 0) / preds.length : Infinity;
      return { id, mean, index: index.get(id)! };
    });
    scored.sort((a, b) => a.mean - b.mean || a.index - b.index);
    scored.forEach(({ id }, i) => slot.set(id, i));
    return scored.map(({ id }) => id);
  });

  const out = new Map<string, Position>();
  ordered.forEach((group, l) => group.forEach((id, s) => out.set(id, { layer: l, slot: s })));
  return new Map(ids.map((id) => [id, out.get(id)!]));
}

export function place(
  layout: Map<string, Position>,
  size: { w: number; h: number; gapX: number; gapY: number },
  maxCols = Infinity,
): { nodes: { id: string; x: number; y: number }[]; width: number; height: number } {
  const { w, h, gapX, gapY } = size;
  let layerCount = 0;
  for (const { layer } of layout.values()) layerCount = Math.max(layerCount, layer + 1);
  const layers: { id: string; slot: number }[][] = Array.from({ length: layerCount }, () => []);
  for (const [id, { layer, slot }] of layout) layers[layer].push({ id, slot });
  for (const group of layers) group.sort((a, b) => a.slot - b.slot);

  const rows: { id: string; slot: number }[][] = [];
  for (const group of layers) {
    for (let index = 0; index < group.length; index += maxCols) {
      rows.push(group.slice(index, index + maxCols));
    }
  }

  const rowWidth = (count: number) => count * w + Math.max(0, count - 1) * gapX;
  const width = rows.reduce((max, group) => Math.max(max, rowWidth(group.length)), 0);
  const nodes: { id: string; x: number; y: number }[] = [];
  rows.forEach((group, row) => {
    const x0 = (width - rowWidth(group.length)) / 2;
    group.forEach(({ id }, slot) => {
      nodes.push({ id, x: x0 + slot * (w + gapX), y: row * (h + gapY) });
    });
  });
  const height = rows.length * h + Math.max(0, rows.length - 1) * gapY;
  return { nodes, width, height };
}

export function roadmapGraph(topics: { id: string; requires?: string[] }[]): {
  ids: string[];
  edges: { from: string; to: string }[];
} {
  const ids = topics.map((topic) => topic.id);
  const known = new Set(ids);
  const edges: { from: string; to: string }[] = [];
  for (const topic of topics) {
    for (const from of new Set(topic.requires ?? [])) {
      if (known.has(from) && from !== topic.id) edges.push({ from, to: topic.id });
    }
  }
  return { ids, edges };
}

type Rect = { x: number; y: number; w: number; h: number };

export function edgeRoute(a: Rect, b: Rect, all: Rect[], lane = 0) {
  const right = Math.max(...all.map((node) => node.x + node.w)) + 24 + lane * 3;
  if (b.y <= a.y) {
    const x1 = a.x + a.w / 2;
    const x2 = b.x + b.w / 2;
    const top1 = a.y - 16;
    const top2 = b.y - 16;
    const entry = top2 - 16;
    return {
      path: `M ${x1} ${a.y} C ${x1} ${top1} ${right} ${top1} ${right} ${top1 - 16} L ${right} ${entry} C ${right} ${top2} ${x2} ${top2} ${x2} ${b.y}`,
      label: { x: right + 4, y: (a.y + b.y) / 2 - 20 + lane * 12, anchor: "start" as const },
      side: true,
    };
  }
  const x1 = a.x + a.w / 2;
  const y1 = a.y + a.h;
  const x2 = b.x + b.w / 2;
  const y2 = b.y;
  const between = all.filter((node) => node !== a && node !== b && node.y > a.y && node.y + node.h <= b.y);
  const blocked = between.some(
    (node) => Math.max(x1, x2) >= node.x && Math.min(x1, x2) <= node.x + node.w,
  );
  if (blocked) {
    const down = y1 + 24;
    const up = y2 - 24;
    return {
      path: `M ${x1} ${y1} C ${x1} ${down} ${right} ${down} ${right} ${down + 24} L ${right} ${up - 24} C ${right} ${up} ${x2} ${up} ${x2} ${y2}`,
      label: { x: right + 4, y: (y1 + y2) / 2 + lane * 12, anchor: "start" as const },
      side: true,
    };
  }
  const mid = (y1 + y2) / 2;
  return {
    path: `M ${x1} ${y1} C ${x1} ${mid} ${x2} ${mid} ${x2} ${y2}`,
    label: { x: (x1 + x2) / 2, y: mid, anchor: "middle" as const },
    side: false,
  };
}

const RELATIONS: Relation[] = [
  "leads to",
  "requires",
  "is a",
  "part of",
  "example of",
  "contrasts with",
];
const KINDS = ["concept", "claim", "misconception"];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function graphFrom(value: unknown): TopicGraph {
  if (!isRecord(value) || !Array.isArray(value.ideas) || !Array.isArray(value.links)) {
    throw new Error("Invalid graph");
  }
  if (value.ideas.length < 3 || value.ideas.length > 30 || value.links.length > 48) {
    throw new Error("Invalid graph size");
  }
  const ideas = value.ideas.map((idea) => {
    if (
      !isRecord(idea) ||
      typeof idea.id !== "string" ||
      typeof idea.label !== "string" ||
      typeof idea.summary !== "string" ||
      !KINDS.includes(idea.kind as string) ||
      !Array.isArray(idea.parts) ||
      !idea.parts.every((part) => Number.isInteger(part) && (part as number) >= 0)
    ) {
      throw new Error("Invalid idea");
    }
    return {
      id: idea.id,
      kind: idea.kind as Idea["kind"],
      label: idea.label,
      summary: idea.summary,
      parts: idea.parts as number[],
    };
  });
  const ids = new Set(ideas.map((idea) => idea.id));
  if (ids.size !== ideas.length) throw new Error("Invalid idea ids");
  const links = value.links.map((link) => {
    if (
      !isRecord(link) ||
      typeof link.from !== "string" ||
      typeof link.to !== "string" ||
      !RELATIONS.includes(link.relation as Relation) ||
      !ids.has(link.from) ||
      !ids.has(link.to) ||
      link.from === link.to
    ) {
      throw new Error("Invalid link");
    }
    return { from: link.from, to: link.to, relation: link.relation as Relation };
  });
  return { ideas, links };
}

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

export async function postGraph(
  token: string,
  projectId: string,
  topicId: string,
): Promise<TopicGraph | "no-lesson"> {
  const res = await fetch(`${API_URL}/api/projects/${projectId}/graphs/${topicId}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
  });
  if (res.status === 404) {
    const body = (await res.json().catch(() => null)) as { detail?: string } | null;
    if (body?.detail === "No lesson for this topic") return "no-lesson";
  }
  if (!res.ok) throw new Error(`Could not map this lesson (${res.status})`);
  return graphFrom(await res.json());
}
