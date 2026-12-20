export type Point = { x: number; y: number };

export type CameraTransform = { k: number; x: number; y: number };

export type LayoutNode = { id: string; kind?: string; group?: string };
export type LayoutEdge = { from: string; to: string };

export type NodeKind = "topic" | "concept" | "misconception" | "note";

export type Searchable = {
  label: string;
  statement?: string;
  group?: string;
  kind?: string;
  source_label?: string;
};

export type ArrowGeom = {
  shaftFrom: Point;
  shaftTo: Point;
  tip: Point;
  left: Point;
  right: Point;
};

export type ClusterTheme = {
  hue: number;
  node: string;
  ring: string;
  regionSolid: string;
  label: string;
  badgeBg: string;
  badgeText: string;
};

// Curated harmonic hues anchored on professorwhy's violet brand (~258deg).
const CLUSTER_HUES = [258, 194, 152, 36, 344, 224, 172, 286, 18, 210] as const;

export function normalizeNodeKind(kind: string | undefined): NodeKind {
  const value = (kind ?? "").trim().toLowerCase();
  if (value === "topic") return "topic";
  if (value === "misconception") return "misconception";
  if (value === "note") return "note";
  return "concept";
}

export function clusterThemeAt(index: number, isDark: boolean): ClusterTheme {
  const hue = CLUSTER_HUES[Math.abs(index) % CLUSTER_HUES.length];
  if (isDark) {
    return {
      hue,
      node: `hsl(${hue}, 82%, 72%)`,
      ring: `hsla(${hue}, 82%, 74%, 0.45)`,
      regionSolid: `hsla(${hue}, 64%, 54%, 1)`,
      label: `hsla(${hue}, 62%, 82%, 0.92)`,
      badgeBg: `hsla(${hue}, 55%, 55%, 0.16)`,
      badgeText: `hsl(${hue}, 82%, 78%)`,
    };
  }
  return {
    hue,
    node: `hsl(${hue}, 68%, 46%)`,
    ring: `hsla(${hue}, 68%, 46%, 0.34)`,
    regionSolid: `hsla(${hue}, 58%, 54%, 1)`,
    label: `hsla(${hue}, 56%, 32%, 0.9)`,
    badgeBg: `hsla(${hue}, 65%, 48%, 0.11)`,
    badgeText: `hsl(${hue}, 66%, 36%)`,
  };
}

export function matchesQuery(node: Searchable, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return [node.label, node.statement, node.group, node.kind, node.source_label].some((value) =>
    (value ?? "").toLowerCase().includes(q),
  );
}

export function computeNodeDegrees(
  nodes: readonly Pick<LayoutNode, "id">[],
  edges: readonly LayoutEdge[],
): Map<string, number> {
  const degrees = new Map<string, number>();
  for (const node of nodes) degrees.set(node.id, 0);
  for (const edge of edges) {
    if (degrees.has(edge.from)) degrees.set(edge.from, (degrees.get(edge.from) ?? 0) + 1);
    if (degrees.has(edge.to)) degrees.set(edge.to, (degrees.get(edge.to) ?? 0) + 1);
  }
  return degrees;
}

export function forceLayout(
  nodes: readonly LayoutNode[],
  edges: readonly LayoutEdge[],
): Map<string, Point> {
  const count = nodes.length;
  const positions = new Map<string, Point>();
  if (count === 0) return positions;

  const index = new Map(nodes.map((node, i) => [node.id, i]));
  const xs = new Float64Array(count);
  const ys = new Float64Array(count);
  const vx = new Float64Array(count);
  const vy = new Float64Array(count);

  // Assign deterministic group indices when nodes carry groups so clusters seed in distinct sectors.
  const groupNames = [...new Set(nodes.map((node) => node.group?.trim() || ""))].sort();
  const hasMultipleGroups = groupNames.length > 1;
  const groupOf = new Int32Array(count);
  const groupMembers: number[][] = Array.from({ length: groupNames.length }, () => []);
  const groupIndexByName = new Map(groupNames.map((name, i) => [name, i]));

  for (let i = 0; i < count; i++) {
    const g = groupIndexByName.get(nodes[i].group?.trim() || "") ?? 0;
    groupOf[i] = g;
    groupMembers[g].push(i);
  }

  const golden = Math.PI * (3 - Math.sqrt(5));
  if (hasMultipleGroups) {
    const sectorRadius = Math.max(130, Math.sqrt(count) * 44);
    for (let g = 0; g < groupMembers.length; g++) {
      const members = groupMembers[g];
      const sectorAngle = (g / groupMembers.length) * Math.PI * 2 - Math.PI / 2;
      const gcx = Math.cos(sectorAngle) * sectorRadius;
      const gcy = Math.sin(sectorAngle) * sectorRadius;
      for (let m = 0; m < members.length; m++) {
        const idx = members[m];
        const r = 24 * Math.sqrt(m + 1);
        xs[idx] = gcx + Math.cos(m * golden) * r;
        ys[idx] = gcy + Math.sin(m * golden) * r;
      }
    }
  } else {
    for (let i = 0; i < count; i++) {
      const radius = 32 * Math.sqrt(i + 1);
      xs[i] = Math.cos(i * golden) * radius;
      ys[i] = Math.sin(i * golden) * radius;
    }
  }

  const links: [number, number, boolean][] = [];
  for (const edge of edges) {
    const a = index.get(edge.from);
    const b = index.get(edge.to);
    if (a !== undefined && b !== undefined && a !== b) {
      links.push([a, b, groupOf[a] === groupOf[b]]);
    }
  }

  // ponytail: O(n^2) repulsion with a capped iteration count; swap in a spatial grid if 400+ nodes drag.
  const iterations = count <= 80 ? 180 : count <= 200 ? 110 : 65;
  const sameGroupRepulsion = 70;
  const crossGroupRepulsion = hasMultipleGroups ? 115 : 70;
  const spring = 0.055;
  const intraIdeal = 92;
  const bridgeIdeal = 158;
  const clusterPull = hasMultipleGroups ? 0.038 : 0;
  const gravity = 0.015;
  const damping = 0.76;
  const maxSpeed = 13;

  const groupCx = new Float64Array(groupMembers.length);
  const groupCy = new Float64Array(groupMembers.length);

  for (let step = 0; step < iterations; step++) {
    for (let i = 0; i < count; i++) {
      for (let j = i + 1; j < count; j++) {
        let dx = xs[i] - xs[j];
        let dy = ys[i] - ys[j];
        let dist2 = dx * dx + dy * dy;
        if (dist2 < 1) {
          dx = i - j || 1;
          dy = 1;
          dist2 = 2;
        }
        const rep = groupOf[i] === groupOf[j] ? sameGroupRepulsion : crossGroupRepulsion;
        const force = rep / (dist2 + 1);
        const fx = dx * force;
        const fy = dy * force;
        vx[i] += fx;
        vy[i] += fy;
        vx[j] -= fx;
        vy[j] -= fy;
      }
    }

    for (const [a, b, sameGroup] of links) {
      const dx = xs[b] - xs[a];
      const dy = ys[b] - ys[a];
      const dist = Math.sqrt(dx * dx + dy * dy) || 1;
      const ideal = sameGroup ? intraIdeal : bridgeIdeal;
      const force = (dist - ideal) * spring;
      const fx = (dx / dist) * force;
      const fy = (dy / dist) * force;
      vx[a] += fx;
      vy[a] += fy;
      vx[b] -= fx;
      vy[b] -= fy;
    }

    if (clusterPull > 0) {
      for (let g = 0; g < groupMembers.length; g++) {
        const members = groupMembers[g];
        if (members.length < 2) continue;
        let sx = 0;
        let sy = 0;
        for (const idx of members) {
          sx += xs[idx];
          sy += ys[idx];
        }
        groupCx[g] = sx / members.length;
        groupCy[g] = sy / members.length;
      }
      for (let i = 0; i < count; i++) {
        const g = groupOf[i];
        if (groupMembers[g].length < 2) continue;
        vx[i] += (groupCx[g] - xs[i]) * clusterPull;
        vy[i] += (groupCy[g] - ys[i]) * clusterPull;
      }
    }

    for (let i = 0; i < count; i++) {
      vx[i] -= xs[i] * gravity;
      vy[i] -= ys[i] * gravity;
      const speed = Math.sqrt(vx[i] * vx[i] + vy[i] * vy[i]);
      if (speed > maxSpeed) {
        vx[i] = (vx[i] / speed) * maxSpeed;
        vy[i] = (vy[i] / speed) * maxSpeed;
      }
      xs[i] += vx[i];
      ys[i] += vy[i];
      vx[i] *= damping;
      vy[i] *= damping;
    }
  }

  for (let i = 0; i < count; i++) positions.set(nodes[i].id, { x: xs[i], y: ys[i] });
  return positions;
}

export function fitTransform(
  positions: Map<string, Point>,
  width: number,
  height: number,
  padding = 56,
): CameraTransform {
  const points = [...positions.values()];
  if (points.length === 0 || width <= 0 || height <= 0) {
    return { k: 1, x: width / 2, y: height / 2 };
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const point of points) {
    minX = Math.min(minX, point.x);
    minY = Math.min(minY, point.y);
    maxX = Math.max(maxX, point.x);
    maxY = Math.max(maxY, point.y);
  }
  const spanX = Math.max(maxX - minX, 1);
  const spanY = Math.max(maxY - minY, 1);
  const k = Math.min(
    2,
    Math.max(0.1, Math.min((width - padding * 2) / spanX, (height - padding * 2) / spanY)),
  );
  return {
    k,
    x: width / 2 - ((minX + maxX) / 2) * k,
    y: height / 2 - ((minY + maxY) / 2) * k,
  };
}

export function fitPointsTransform(
  points: readonly Point[],
  width: number,
  height: number,
  insets: { top: number; right: number; bottom: number; left: number },
): CameraTransform {
  if (points.length === 0 || width <= 0 || height <= 0) {
    return { k: 1, x: width / 2, y: height / 2 };
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const point of points) {
    minX = Math.min(minX, point.x);
    minY = Math.min(minY, point.y);
    maxX = Math.max(maxX, point.x);
    maxY = Math.max(maxY, point.y);
  }
  const availW = Math.max(80, width - insets.left - insets.right);
  const availH = Math.max(80, height - insets.top - insets.bottom);
  const spanX = Math.max(maxX - minX, 120);
  const spanY = Math.max(maxY - minY, 120);
  const k = Math.min(1.85, Math.max(0.15, Math.min(availW / spanX, availH / spanY)));
  const centerX = insets.left + availW / 2;
  const centerY = insets.top + availH / 2;
  return {
    k,
    x: centerX - ((minX + maxX) / 2) * k,
    y: centerY - ((minY + maxY) / 2) * k,
  };
}

export function convexHull(points: readonly Point[]): Point[] {
  const unique = [...new Map(points.map((p) => [`${p.x},${p.y}`, p])).values()];
  if (unique.length <= 2) return unique;
  unique.sort((a, b) => a.x - b.x || a.y - b.y);
  const cross = (o: Point, a: Point, b: Point) =>
    (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lower: Point[] = [];
  for (const p of unique) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) {
      lower.pop();
    }
    lower.push(p);
  }
  const upper: Point[] = [];
  for (let i = unique.length - 1; i >= 0; i--) {
    const p = unique[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) {
      upper.pop();
    }
    upper.push(p);
  }
  lower.pop();
  upper.pop();
  return [...lower, ...upper];
}

export function arrowGeometry(
  a: Point,
  b: Point,
  fromRadius: number,
  toRadius: number,
  headLength: number,
): ArrowGeom | null {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  if (len <= fromRadius + toRadius + 2) return null;
  const ux = dx / len;
  const uy = dy / len;
  const tip = { x: b.x - ux * toRadius, y: b.y - uy * toRadius };
  const clampedHead = Math.min(headLength, Math.max(3, (len - fromRadius - toRadius) * 0.45));
  const base = { x: tip.x - ux * clampedHead, y: tip.y - uy * clampedHead };
  const halfW = 0.42 * clampedHead;
  return {
    shaftFrom: { x: a.x + ux * fromRadius, y: a.y + uy * fromRadius },
    shaftTo: base,
    tip,
    left: { x: base.x - uy * halfW, y: base.y + ux * halfW },
    right: { x: base.x + uy * halfW, y: base.y - ux * halfW },
  };
}

/** Smoothly cross-fade cluster region titles out as individual node labels fade in. */
export function labelCrossFade(
  k: number,
  kFit: number,
): { nodeAlpha: number; clusterAlpha: number } {
  const safeFit = Math.max(kFit, 0.05);
  const ratio = k / safeFit;
  // Below 1.05x fit zoom, cluster region labels own the stage; by 1.85x fit zoom, node labels own it.
  const t = Math.min(1, Math.max(0, (ratio - 1.05) / 0.8));
  return {
    nodeAlpha: t,
    clusterAlpha: 1 - t,
  };
}

/** Word-wrap canvas labels to a bounded width and line count, ellipsizing overflow. */
export function wrapTextLines(
  text: string,
  maxWidth: number,
  maxLines: number,
  measure: (sample: string) => number,
): string[] {
  const trimmed = text.trim();
  if (!trimmed) return [];
  if (maxLines < 1 || measure(trimmed) <= maxWidth) return [trimmed];

  const words = trimmed.split(/\s+/);
  const lines: string[] = [];

  while (words.length > 0 && lines.length < maxLines - 1) {
    let line = "";
    while (words.length > 0) {
      const next = words[0];
      const candidate = line ? `${line} ${next}` : next;
      if (measure(candidate) <= maxWidth) {
        line = candidate;
        words.shift();
        continue;
      }
      if (!line) {
        let cut = next.length;
        while (cut > 1 && measure(next.slice(0, cut)) > maxWidth) cut--;
        lines.push(next.slice(0, cut));
        const remainder = next.slice(cut);
        if (remainder) words[0] = remainder;
        else words.shift();
        line = "";
      }
      break;
    }
    if (line) lines.push(line);
  }

  const rest = words.join(" ");
  if (!rest) return lines;
  if (measure(rest) <= maxWidth) {
    lines.push(rest);
    return lines;
  }

  let cut = rest.length;
  while (cut > 1 && measure(`${rest.slice(0, cut).trimEnd()}…`) > maxWidth) cut--;
  lines.push(`${rest.slice(0, cut).trimEnd()}…`);
  return lines;
}

/** One horizontal + vertical box-blur pass over premultiplied RGBA Float32 buffers. */
export function boxBlurRound(
  src: Float32Array,
  tmp: Float32Array,
  dst: Float32Array,
  w: number,
  h: number,
  radius: number,
): void {
  if (radius <= 0) {
    dst.set(src);
    return;
  }
  const div = radius * 2 + 1;

  for (let y = 0; y < h; y++) {
    const row = y * w * 4;
    let s0 = 0;
    let s1 = 0;
    let s2 = 0;
    let s3 = 0;
    for (let x = -radius; x <= radius; x++) {
      const i = row + Math.min(Math.max(x, 0), w - 1) * 4;
      s0 += src[i];
      s1 += src[i + 1];
      s2 += src[i + 2];
      s3 += src[i + 3];
    }
    for (let x = 0; x < w; x++) {
      const o = row + x * 4;
      tmp[o] = s0 / div;
      tmp[o + 1] = s1 / div;
      tmp[o + 2] = s2 / div;
      tmp[o + 3] = s3 / div;
      const addI = row + Math.min(x + radius + 1, w - 1) * 4;
      const subI = row + Math.max(x - radius, 0) * 4;
      s0 += src[addI] - src[subI];
      s1 += src[addI + 1] - src[subI + 1];
      s2 += src[addI + 2] - src[subI + 2];
      s3 += src[addI + 3] - src[subI + 3];
    }
  }

  for (let x = 0; x < w; x++) {
    const col = x * 4;
    let s0 = 0;
    let s1 = 0;
    let s2 = 0;
    let s3 = 0;
    for (let y = -radius; y <= radius; y++) {
      const i = col + Math.min(Math.max(y, 0), h - 1) * w * 4;
      s0 += tmp[i];
      s1 += tmp[i + 1];
      s2 += tmp[i + 2];
      s3 += tmp[i + 3];
    }
    for (let y = 0; y < h; y++) {
      const o = col + y * w * 4;
      dst[o] = s0 / div;
      dst[o + 1] = s1 / div;
      dst[o + 2] = s2 / div;
      dst[o + 3] = s3 / div;
      const addI = col + Math.min(y + radius + 1, h - 1) * w * 4;
      const subI = col + Math.max(y - radius, 0) * w * 4;
      s0 += tmp[addI] - tmp[subI];
      s1 += tmp[addI + 1] - tmp[subI + 1];
      s2 += tmp[addI + 2] - tmp[subI + 2];
      s3 += tmp[addI + 3] - tmp[subI + 3];
    }
  }
}
