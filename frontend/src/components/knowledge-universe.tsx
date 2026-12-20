"use client";

import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  CircleDot,
  Compass,
  FileText,
  Layers,
  MessageSquare,
  Minus,
  Plus,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Sparkles,
  X,
} from "lucide-react";
import Link from "next/link";
import {
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import {
  arrowGeometry,
  boxBlurRound,
  type CameraTransform,
  clusterThemeAt,
  type ClusterTheme,
  computeNodeDegrees,
  convexHull,
  fitPointsTransform,
  forceLayout,
  labelCrossFade,
  matchesQuery,
  type NodeKind,
  normalizeNodeKind,
  type Point,
  wrapTextLines,
} from "@/lib/knowledge-graph";
import type { KnowledgeGraph, KnowledgeGraphNode } from "@/lib/knowledge";

type RegionStyle = "nebula" | "hull" | "off";
type LabelMode = "auto" | "all" | "focus";
type KindFilter = "all" | NodeKind;

type ResolvedCanvasColors = {
  background: string;
  card: string;
  foreground: string;
  mutedForeground: string;
  destructive: string;
  brand: string;
};

type CachedRegionBitmap = {
  canvas: HTMLCanvasElement;
  minX: number;
  minY: number;
  width: number;
  height: number;
  key: string;
};

const KIND_META: Record<
  NodeKind,
  { label: string; plural: string; description: string }
> = {
  topic: {
    label: "Topic",
    plural: "Topics",
    description: "Core learning milestone",
  },
  concept: {
    label: "Concept",
    plural: "Concepts",
    description: "Connected idea or proposition",
  },
  misconception: {
    label: "Misconception",
    plural: "Misconceptions",
    description: "Common pitfall to watch for",
  },
  note: {
    label: "Note",
    plural: "Notes",
    description: "Saved takeaway from notes",
  },
};

const MIN_ZOOM = 0.18;
const MAX_ZOOM = 4.5;
const HOVER_FADE_MS = 165;
const CAMERA_EASE_MS = 65;

function resolveCssColor(cssColor: string, fallback: string): string {
  if (typeof document === "undefined" || !cssColor) return fallback;
  const scratch = document.createElement("canvas");
  scratch.width = 1;
  scratch.height = 1;
  const ctx = scratch.getContext("2d");
  if (!ctx) return fallback;
  ctx.fillStyle = fallback;
  ctx.fillStyle = cssColor;
  ctx.fillRect(0, 0, 1, 1);
  const { data } = ctx.getImageData(0, 0, 1, 1);
  return `#${[data[0], data[1], data[2]]
    .map((v) => v.toString(16).padStart(2, "0"))
    .join("")}`;
}

function readCanvasColors(isDark: boolean): ResolvedCanvasColors {
  if (typeof document === "undefined") {
    return isDark
      ? {
          background: "#0a0a0a",
          card: "#171717",
          foreground: "#fafafa",
          mutedForeground: "#a1a1aa",
          destructive: "#fb7185",
          brand: "#a897ff",
        }
      : {
          background: "#ffffff",
          card: "#ffffff",
          foreground: "#171717",
          mutedForeground: "#71717a",
          destructive: "#e11d48",
          brand: "#5b3fd0",
        };
  }
  const styles = getComputedStyle(document.documentElement);
  const token = (name: string, fallback: string) =>
    resolveCssColor(styles.getPropertyValue(name).trim(), fallback);

  return {
    background: token("--background", isDark ? "#0a0a0a" : "#ffffff"),
    card: token("--card", isDark ? "#171717" : "#ffffff"),
    foreground: token("--foreground", isDark ? "#fafafa" : "#171717"),
    mutedForeground: token("--muted-foreground", isDark ? "#a1a1aa" : "#71717a"),
    destructive: token("--destructive", isDark ? "#fb7185" : "#e11d48"),
    brand: token("--brand", isDark ? "#a897ff" : "#5b3fd0"),
  };
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace("#", "");
  if (clean.length !== 6) return `rgba(128, 128, 128, ${alpha})`;
  const r = Number.parseInt(clean.slice(0, 2), 16);
  const g = Number.parseInt(clean.slice(2, 4), 16);
  const b = Number.parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function screenNodeRadius(kind: NodeKind, degree: number, zoom: number): number {
  const base =
    kind === "topic"
      ? 10.2 + Math.min(3.4, degree * 0.45)
      : kind === "misconception"
        ? 7.8
        : kind === "note"
          ? 7.2 + Math.min(2.4, degree * 0.35)
          : 6.4 + Math.min(3.4, degree * 0.42);
  const scaled = base * Math.pow(Math.max(zoom, 0.2), 0.42);
  return Math.min(22, Math.max(4.5, scaled));
}

function hrefLabel(href: string): string {
  if (href.startsWith("/dashboard/projects/")) return "Open project topic";
  if (href === "/dashboard/chat") return "Open in Chat";
  if (href === "/dashboard/notes") return "Open in Notes";
  return "Open source";
}

function SourceIcon({ sourceType, className }: { sourceType: string; className?: string }) {
  const normalized = sourceType.trim().toLowerCase();
  if (normalized === "project") return <BookOpen aria-hidden="true" className={className} />;
  if (normalized === "chat") return <MessageSquare aria-hidden="true" className={className} />;
  if (normalized === "note") return <FileText aria-hidden="true" className={className} />;
  return <Compass aria-hidden="true" className={className} />;
}

function KindIcon({ kind, className }: { kind: NodeKind; className?: string }) {
  if (kind === "topic") return <Sparkles aria-hidden="true" className={className} />;
  if (kind === "misconception") return <AlertTriangle aria-hidden="true" className={className} />;
  if (kind === "note") return <FileText aria-hidden="true" className={className} />;
  return <CircleDot aria-hidden="true" className={className} />;
}

function KindShapeSwatch({ kind }: { kind: NodeKind }) {
  if (kind === "topic") {
    return (
      <span
        aria-hidden="true"
        className="relative inline-flex size-3.5 items-center justify-center rounded-full border border-foreground/60"
      >
        <span className="size-1.5 rounded-full bg-foreground/85" />
      </span>
    );
  }
  if (kind === "misconception") {
    return (
      <span
        aria-hidden="true"
        className="inline-block size-2.5 rotate-45 rounded-[2px] border border-dashed border-destructive bg-destructive/25"
      />
    );
  }
  if (kind === "note") {
    return (
      <span
        aria-hidden="true"
        className="inline-block size-2.5 rounded-[3px] border border-foreground/70 bg-foreground/75"
      />
    );
  }
  return (
    <span
      aria-hidden="true"
      className="inline-block size-2.5 rounded-full bg-foreground/75"
    />
  );
}

function buildNebulaBitmap(
  nodes: readonly KnowledgeGraphNode[],
  edges: KnowledgeGraph["edges"],
  positions: Map<string, Point>,
  groups: readonly string[],
  themeOfGroup: Map<string, ClusterTheme>,
  visibleSet: ReadonlySet<string>,
  isDark: boolean,
): Omit<CachedRegionBitmap, "key"> | null {
  if (typeof document === "undefined" || groups.length === 0) return null;

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  const groupMembers = new Map<string, KnowledgeGraphNode[]>();
  const groupOfNode = new Map<string, string>();
  for (const node of nodes) {
    if (!visibleSet.has(node.id)) continue;
    const pos = positions.get(node.id);
    if (!pos) continue;
    const group = node.group || "Knowledge";
    groupOfNode.set(node.id, group);
    const list = groupMembers.get(group) ?? [];
    list.push(node);
    groupMembers.set(group, list);
    if (pos.x < minX) minX = pos.x;
    if (pos.x > maxX) maxX = pos.x;
    if (pos.y < minY) minY = pos.y;
    if (pos.y > maxY) maxY = pos.y;
  }

  if (minX > maxX) return null;

  const dilationW = 46;
  const blurW = 40;
  const padWorld = dilationW + blurW * 2.2;
  const bitmapMaxSide = 220;

  const spanNow = Math.max(maxX - minX, maxY - minY);
  const cell = Math.max(spanNow, padWorld * 2) / bitmapMaxSide;

  minX -= padWorld;
  minY -= padWorld;
  maxX += padWorld;
  maxY += padWorld;

  const spanX = maxX - minX;
  const spanY = maxY - minY;
  const bw = Math.max(4, Math.ceil(spanX / cell));
  const bh = Math.max(4, Math.ceil(spanY / cell));

  const offscreen = document.createElement("canvas");
  offscreen.width = bw;
  offscreen.height = bh;
  const rctx = offscreen.getContext("2d", { willReadFrequently: true });
  if (!rctx) return null;

  rctx.clearRect(0, 0, bw, bh);
  rctx.lineCap = "round";
  rctx.lineWidth = (dilationW * 2) / cell;
  const discR = dilationW / cell;

  for (const group of groups) {
    const members = groupMembers.get(group);
    if (!members || members.length === 0) continue;
    const theme = themeOfGroup.get(group);
    if (!theme) continue;

    rctx.strokeStyle = theme.regionSolid;
    rctx.beginPath();
    const touched = new Set<string>();
    for (const edge of edges) {
      if (groupOfNode.get(edge.from) !== group || groupOfNode.get(edge.to) !== group) continue;
      if (!visibleSet.has(edge.from) || !visibleSet.has(edge.to)) continue;
      const a = positions.get(edge.from);
      const b = positions.get(edge.to);
      if (!a || !b) continue;
      rctx.moveTo((a.x - minX) / cell, (a.y - minY) / cell);
      rctx.lineTo((b.x - minX) / cell, (b.y - minY) / cell);
      touched.add(edge.from);
      touched.add(edge.to);
    }
    rctx.stroke();

    rctx.fillStyle = theme.regionSolid;
    for (const member of members) {
      if (touched.has(member.id)) continue;
      const p = positions.get(member.id);
      if (!p) continue;
      rctx.beginPath();
      rctx.arc((p.x - minX) / cell, (p.y - minY) / cell, discR, 0, Math.PI * 2);
      rctx.fill();
    }
  }

  const blurPx = Math.max(2, Math.round(blurW / cell));
  const img = rctx.getImageData(0, 0, bw, bh);
  const len = bw * bh * 4;
  const bufA = new Float32Array(len);
  for (let i = 0; i < len; i += 4) {
    const a = img.data[i + 3] / 255;
    bufA[i] = img.data[i] * a;
    bufA[i + 1] = img.data[i + 1] * a;
    bufA[i + 2] = img.data[i + 2] * a;
    bufA[i + 3] = img.data[i + 3];
  }
  const bufB = new Float32Array(len);
  const tmp = new Float32Array(len);
  boxBlurRound(bufA, tmp, bufB, bw, bh, blurPx);
  boxBlurRound(bufB, tmp, bufA, bw, bh, blurPx);
  boxBlurRound(bufA, tmp, bufB, bw, bh, blurPx);

  const finalAlpha = isDark ? 0.22 : 0.14;
  for (let i = 0; i < len; i += 4) {
    const a = bufB[i + 3];
    if (a <= 0.5) {
      img.data[i] = 0;
      img.data[i + 1] = 0;
      img.data[i + 2] = 0;
      img.data[i + 3] = 0;
    } else {
      img.data[i] = Math.min(255, Math.round((bufB[i] / a) * 255));
      img.data[i + 1] = Math.min(255, Math.round((bufB[i + 1] / a) * 255));
      img.data[i + 2] = Math.min(255, Math.round((bufB[i + 2] / a) * 255));
      img.data[i + 3] = Math.min(255, Math.round(a * finalAlpha));
    }
  }
  rctx.putImageData(img, 0, 0);

  return {
    canvas: offscreen,
    minX,
    minY,
    width: spanX,
    height: spanY,
  };
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

function drawNodeShape(
  ctx: CanvasRenderingContext2D,
  kind: NodeKind,
  x: number,
  y: number,
  radius: number,
) {
  ctx.beginPath();
  if (kind === "misconception") {
    const r = radius * 1.18;
    ctx.moveTo(x, y - r);
    ctx.lineTo(x + r, y);
    ctx.lineTo(x, y + r);
    ctx.lineTo(x - r, y);
    ctx.closePath();
    return;
  }
  if (kind === "note") {
    const side = radius * 1.8;
    ctx.roundRect(x - side / 2, y - side / 2, side, side, Math.max(2.5, radius * 0.38));
    return;
  }
  ctx.arc(x, y, radius, 0, Math.PI * 2);
}

export function KnowledgeUniverse({ graph }: { graph: KnowledgeGraph }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const settingsRootRef = useRef<HTMLDivElement>(null);

  const [size, setSize] = useState({ width: 0, height: 0 });
  const [isDark, setIsDark] = useState(false);
  const [query, setQuery] = useState("");
  // Filtering rebuilds the blurred nebula bitmap, so it trails the keystrokes instead of blocking them.
  const filterQuery = useDeferredValue(query);
  const [activeGroup, setActiveGroup] = useState<string | null>(null);
  const [kindFilter, setKindFilter] = useState<KindFilter>("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [legendExpanded, setLegendExpanded] = useState(false);

  const [regionStyle, setRegionStyle] = useState<RegionStyle>("nebula");
  const [showRegionLabels, setShowRegionLabels] = useState(true);
  const [labelMode, setLabelMode] = useState<LabelMode>("auto");

  const [view, setView] = useState<CameraTransform | null>(null);

  // Imperative refs for smooth animations without re-rendering React on every frame.
  const cameraRef = useRef<CameraTransform>({ k: 1, x: 0, y: 0 });
  const cameraTargetRef = useRef<CameraTransform | null>(null);
  const hoverStateRef = useRef<{
    id: string | null;
    drawId: string | null;
    fade: number;
    from: number;
    target: number;
    startAt: number;
  }>({
    id: null,
    drawId: null,
    fade: 0,
    from: 0,
    target: 0,
    startAt: 0,
  });
  const animFrameRef = useRef<number | null>(null);
  const lastFrameAtRef = useRef<number>(0);
  const regionCacheRef = useRef<CachedRegionBitmap | null>(null);
  const drawRef = useRef<() => void>(() => {});

  const dragRef = useRef<{
    id: number;
    startX: number;
    startY: number;
    x: number;
    y: number;
    k: number;
    moved: boolean;
  } | null>(null);

  const hasNodes = graph.nodes.length > 0;

  // Track dark/light theme class reactively so canvas palette updates immediately on theme toggle.
  useEffect(() => {
    const root = document.documentElement;
    const sync = () => setIsDark(root.classList.contains("dark"));
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(root, { attributes: true, attributeFilter: ["class"] });
    return () => observer.disconnect();
  }, []);

  const positions = useMemo(
    () =>
      forceLayout(
        graph.nodes.map((node) => ({
          id: node.id,
          kind: node.kind,
          group: node.group || "Knowledge",
        })),
        graph.edges,
      ),
    [graph.nodes, graph.edges],
  );

  const degrees = useMemo(
    () => computeNodeDegrees(graph.nodes, graph.edges),
    [graph.nodes, graph.edges],
  );

  const nodeById = useMemo(
    () => new Map(graph.nodes.map((node) => [node.id, node])),
    [graph.nodes],
  );

  const groups = useMemo(
    () => [...new Set(graph.nodes.map((node) => node.group || "Knowledge"))].sort(),
    [graph.nodes],
  );

  const groupCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const node of graph.nodes) {
      const group = node.group || "Knowledge";
      counts.set(group, (counts.get(group) ?? 0) + 1);
    }
    return counts;
  }, [graph.nodes]);

  const kindCounts = useMemo(() => {
    const counts: Record<NodeKind, number> = {
      topic: 0,
      concept: 0,
      misconception: 0,
      note: 0,
    };
    for (const node of graph.nodes) {
      counts[normalizeNodeKind(node.kind)] += 1;
    }
    return counts;
  }, [graph.nodes]);

  const themeOfGroup = useMemo(
    () => new Map(groups.map((group, index) => [group, clusterThemeAt(index, isDark)])),
    [groups, isDark],
  );

  const resolvedColors = useMemo(() => readCanvasColors(isDark), [isDark]);

  const isFiltering =
    filterQuery.trim().length > 0 || activeGroup !== null || kindFilter !== "all";

  const visible = useMemo(() => {
    const set = new Set<string>();
    for (const node of graph.nodes) {
      if (activeGroup !== null && (node.group || "Knowledge") !== activeGroup) continue;
      if (kindFilter !== "all" && normalizeNodeKind(node.kind) !== kindFilter) continue;
      if (!matchesQuery(node, filterQuery)) continue;
      set.add(node.id);
    }
    return set;
  }, [activeGroup, filterQuery, graph.nodes, kindFilter]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const observer = new ResizeObserver((entries) => {
      const rect = entries[0].contentRect;
      setSize({ width: rect.width, height: rect.height });
    });
    observer.observe(container);
    return () => observer.disconnect();
  }, [hasNodes]);

  const safeInsets = useMemo(
    () => ({
      top: 96,
      right: size.width >= 900 ? 72 : 44,
      bottom: groups.length > 0 ? 104 : 76,
      left: size.width >= 900 ? 72 : 44,
    }),
    [groups.length, size.width],
  );

  const fitted = useMemo(
    () => fitPointsTransform([...positions.values()], size.width, size.height, safeInsets),
    [positions, safeInsets, size.height, size.width],
  );

  const transform = view ?? fitted;

  useEffect(() => {
    cameraRef.current = transform;
  }, [transform]);

  const prefersReducedMotion = useCallback(() => {
    if (typeof window === "undefined") return false;
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }, []);

  const scheduleAnimation = useCallback(() => {
    if (animFrameRef.current !== null) return;
    lastFrameAtRef.current = performance.now();
    const step = (now: number) => {
      animFrameRef.current = null;
      const dt = Math.min(Math.max(now - lastFrameAtRef.current, 8), 80);
      lastFrameAtRef.current = now;

      let needsMore = false;

      // Advance hover glow cross-fade.
      const hover = hoverStateRef.current;
      if (hover.fade !== hover.target) {
        const progress = Math.min(1, (now - hover.startAt) / HOVER_FADE_MS);
        hover.fade = hover.from + (hover.target - hover.from) * progress;
        if (hover.target === 0 && hover.fade <= 0.001) {
          hover.fade = 0;
          hover.drawId = null;
        }
        if (progress < 1) needsMore = true;
      }

      // Advance eased camera glide (wheel zoom, focus node, fit, cluster frame).
      const target = cameraTargetRef.current;
      if (target) {
        const current = cameraRef.current;
        const blend = 1 - Math.exp(-dt / CAMERA_EASE_MS);
        const nextK = current.k + (target.k - current.k) * blend;
        const nextX = current.x + (target.x - current.x) * blend;
        const nextY = current.y + (target.y - current.y) * blend;
        const closeEnough =
          Math.abs(target.k - nextK) / Math.max(target.k, 0.01) < 0.002 &&
          Math.abs(target.x - nextX) < 0.4 &&
          Math.abs(target.y - nextY) < 0.4;
        const resolved = closeEnough ? target : { k: nextK, x: nextX, y: nextY };
        cameraRef.current = resolved;
        if (closeEnough) {
          cameraTargetRef.current = null;
          setView(resolved);
        } else {
          needsMore = true;
        }
      }

      drawRef.current();

      if (needsMore) {
        animFrameRef.current = requestAnimationFrame(step);
      }
    };
    animFrameRef.current = requestAnimationFrame(step);
  }, []);

  useEffect(() => {
    return () => {
      if (animFrameRef.current !== null) {
        cancelAnimationFrame(animFrameRef.current);
        animFrameRef.current = null;
      }
    };
  }, []);

  const glideToCamera = useCallback(
    (target: CameraTransform) => {
      if (prefersReducedMotion()) {
        cameraTargetRef.current = null;
        cameraRef.current = target;
        setView(target);
        return;
      }
      cameraTargetRef.current = target;
      scheduleAnimation();
    },
    [prefersReducedMotion, scheduleAnimation],
  );

  const resetView = useCallback(() => {
    glideToCamera(fitted);
  }, [fitted, glideToCamera]);

  const zoomBy = useCallback(
    (factor: number) => {
      if (size.width === 0 || size.height === 0) return;
      const base = cameraTargetRef.current ?? cameraRef.current;
      const cx = size.width / 2;
      const cy = size.height / 2;
      const nextK = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, base.k * factor));
      const ratio = nextK / base.k;
      glideToCamera({
        k: nextK,
        x: cx - (cx - base.x) * ratio,
        y: cy - (cy - base.y) * ratio,
      });
    },
    [glideToCamera, size.height, size.width],
  );

  const focusNodeInView = useCallback(
    (nodeId: string, desiredMinZoom = 1.15) => {
      const pos = positions.get(nodeId);
      if (!pos || size.width === 0 || size.height === 0) return;
      const base = cameraTargetRef.current ?? cameraRef.current;
      const targetK = Math.min(MAX_ZOOM, Math.max(base.k, fitted.k * desiredMinZoom, 1.05));
      // Offset slightly left on desktop when inspector is open so the focused node stays centered in the open canvas.
      const centerX = size.width >= 900 ? (size.width - 340) / 2 : size.width / 2;
      const centerY = size.height / 2;
      glideToCamera({
        k: targetK,
        x: centerX - pos.x * targetK,
        y: centerY - pos.y * targetK,
      });
    },
    [fitted.k, glideToCamera, positions, size.height, size.width],
  );

  const toggleGroupFilter = useCallback(
    (group: string) => {
      if (activeGroup === group) {
        setActiveGroup(null);
        glideToCamera(fitted);
        return;
      }
      setActiveGroup(group);
      const pts: Point[] = [];
      for (const node of graph.nodes) {
        if ((node.group || "Knowledge") !== group) continue;
        const pos = positions.get(node.id);
        if (pos) pts.push(pos);
      }
      if (pts.length > 0 && size.width > 0 && size.height > 0) {
        glideToCamera(fitPointsTransform(pts, size.width, size.height, safeInsets));
      }
    },
    [activeGroup, fitted, glideToCamera, graph.nodes, positions, safeInsets, size.height, size.width],
  );

  const clearFilters = useCallback(() => {
    setQuery("");
    setActiveGroup(null);
    setKindFilter("all");
    glideToCamera(fitted);
  }, [fitted, glideToCamera]);

  // Global keyboard shortcuts: "/" focuses search, "Escape" dismisses popover / search / selection.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const inInput =
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target?.isContentEditable;

      if (event.key === "/" && !inInput && hasNodes) {
        event.preventDefault();
        searchInputRef.current?.focus();
        return;
      }
      if (event.key === "Escape") {
        if (settingsOpen) {
          setSettingsOpen(false);
          return;
        }
        if (inInput && target === searchInputRef.current) {
          if (query) setQuery("");
          else searchInputRef.current?.blur();
          return;
        }
        if (selectedId) {
          setSelectedId(null);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [hasNodes, query, selectedId, settingsOpen]);

  // Outside click closes display settings popover.
  useEffect(() => {
    if (!settingsOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (settingsRootRef.current?.contains(event.target as Node)) return;
      setSettingsOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [settingsOpen]);

  // Smooth cursor-anchored wheel zoom.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const sx = event.clientX - rect.left;
      const sy = event.clientY - rect.top;
      const base = cameraTargetRef.current ?? cameraRef.current;
      const factor = Math.exp(-event.deltaY * 0.0018);
      const nextK = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, base.k * factor));
      const ratio = nextK / base.k;
      const target: CameraTransform = {
        k: nextK,
        x: sx - (sx - base.x) * ratio,
        y: sy - (sy - base.y) * ratio,
      };
      if (prefersReducedMotion()) {
        cameraTargetRef.current = null;
        cameraRef.current = target;
        setView(target);
      } else {
        cameraTargetRef.current = target;
        scheduleAnimation();
      }
    };
    canvas.addEventListener("wheel", onWheel, { passive: false });
    return () => canvas.removeEventListener("wheel", onWheel);
  }, [hasNodes, prefersReducedMotion, scheduleAnimation]);

  const activeSelectedId = selectedId && nodeById.has(selectedId) ? selectedId : null;

  const selectedNeighbors = useMemo(() => {
    const set = new Set<string>();
    if (!activeSelectedId) return set;
    for (const edge of graph.edges) {
      if (edge.from === activeSelectedId) set.add(edge.to);
      if (edge.to === activeSelectedId) set.add(edge.from);
    }
    return set;
  }, [activeSelectedId, graph.edges]);

  // Cache key for the expensive blurred nebula bitmap so pan/zoom never recomputes it.
  const nebulaCacheKey = useMemo(
    () =>
      `${isDark ? "d" : "l"}|${regionStyle}|${graph.nodes.length}|${graph.edges.length}|${visible.size}|${filterQuery.trim().toLowerCase()}|${activeGroup ?? ""}|${kindFilter}`,
    [activeGroup, filterQuery, graph.edges.length, graph.nodes.length, isDark, kindFilter, regionStyle, visible.size],
  );

  // Core Canvas 2D draw pass.
  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas || size.width === 0 || size.height === 0) return;

    const dpr = window.devicePixelRatio || 1;
    const pixelWidth = Math.round(size.width * dpr);
    const pixelHeight = Math.round(size.height * dpr);
    if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
    if (canvas.height !== pixelHeight) canvas.height = pixelHeight;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size.width, size.height);

    const { k, x: tx, y: ty } = cameraRef.current;
    const hover = hoverStateRef.current;
    const hoveredId = hover.fade > 0.02 ? hover.drawId : null;
    const focusId = activeSelectedId ?? hoveredId;

    const fontStack = getComputedStyle(document.body).fontFamily || "ui-sans-serif, system-ui, sans-serif";
    const isVisible = (id: string) => !isFiltering || visible.has(id);

    const screen = new Map<string, Point>();
    for (const node of graph.nodes) {
      const pos = positions.get(node.id);
      if (pos) screen.set(node.id, { x: pos.x * k + tx, y: pos.y * k + ty });
    }

    // Group visible points for hull fallback and region title centroids.
    const groupScreenPoints = new Map<string, Point[]>();
    for (const node of graph.nodes) {
      if (!isVisible(node.id)) continue;
      const p = screen.get(node.id);
      if (!p) continue;
      const group = node.group || "Knowledge";
      const list = groupScreenPoints.get(group) ?? [];
      list.push(p);
      groupScreenPoints.set(group, list);
    }

    // 1. Cluster regions: soft blurred nebula clouds (cached) OR crisp convex hulls.
    if (regionStyle === "nebula") {
      if (!regionCacheRef.current || regionCacheRef.current.key !== nebulaCacheKey) {
        const built = buildNebulaBitmap(
          graph.nodes,
          graph.edges,
          positions,
          groups,
          themeOfGroup,
          visible,
          isDark,
        );
        regionCacheRef.current = built ? { ...built, key: nebulaCacheKey } : null;
      }
      const cached = regionCacheRef.current;
      if (cached) {
        ctx.save();
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(
          cached.canvas,
          cached.minX * k + tx,
          cached.minY * k + ty,
          cached.width * k,
          cached.height * k,
        );
        ctx.restore();
      }
    } else if (regionStyle === "hull") {
      const hullPad = 24;
      for (const group of groups) {
        const points = groupScreenPoints.get(group);
        if (!points || points.length === 0) continue;
        const theme = themeOfGroup.get(group);
        if (!theme) continue;
        const padded = points.flatMap((p) =>
          Array.from({ length: 10 }, (_, i) => {
            const angle = (i / 10) * Math.PI * 2;
            return { x: p.x + Math.cos(angle) * hullPad, y: p.y + Math.sin(angle) * hullPad };
          }),
        );
        const hull = convexHull(padded);
        if (hull.length < 3) continue;
        ctx.beginPath();
        ctx.moveTo(hull[0].x, hull[0].y);
        for (let i = 1; i < hull.length; i++) ctx.lineTo(hull[i].x, hull[i].y);
        ctx.closePath();
        ctx.fillStyle = `hsla(${theme.hue}, 64%, ${isDark ? 55 : 48}%, ${isDark ? 0.1 : 0.08})`;
        ctx.fill();
        ctx.strokeStyle = `hsla(${theme.hue}, 68%, ${isDark ? 68 : 44}%, ${isDark ? 0.36 : 0.32})`;
        ctx.lineWidth = 1.25;
        ctx.stroke();
      }
    }

    // 2. Directed edges with crisp arrowheads and selection neighborhood emphasis.
    const highlightedEdgeLabels: { x: number; y: number; text: string; accent: string }[] = [];

    for (const edge of graph.edges) {
      const a = screen.get(edge.from);
      const b = screen.get(edge.to);
      if (!a || !b) continue;

      const nodeA = nodeById.get(edge.from);
      const nodeB = nodeById.get(edge.to);
      if (!nodeA || !nodeB) continue;

      const bothVisible = isVisible(edge.from) && isVisible(edge.to);
      const isSelectedEdge =
        activeSelectedId !== null &&
        (edge.from === activeSelectedId || edge.to === activeSelectedId);
      const isHoveredEdge =
        hoveredId !== null && (edge.from === hoveredId || edge.to === hoveredId);
      const emphasized = isSelectedEdge || isHoveredEdge;

      const rA = screenNodeRadius(normalizeNodeKind(nodeA.kind), degrees.get(nodeA.id) ?? 0, k);
      const rB = screenNodeRadius(normalizeNodeKind(nodeB.kind), degrees.get(nodeB.id) ?? 0, k);
      const headLen = emphasized ? 8 : 6.2;
      const geom = arrowGeometry(a, b, rA + 2, rB + 3, headLen);
      if (!geom) continue;

      const focusNode = focusId ? nodeById.get(focusId) : undefined;
      const focusTheme = focusNode ? themeOfGroup.get(focusNode.group || "Knowledge") : undefined;

      if (emphasized) {
        ctx.strokeStyle = focusTheme?.node ?? resolvedColors.brand;
        ctx.fillStyle = focusTheme?.node ?? resolvedColors.brand;
        ctx.globalAlpha = isSelectedEdge ? 0.88 : 0.68 * hover.fade + 0.2;
        ctx.lineWidth = isSelectedEdge ? 1.85 : 1.5;
      } else {
        ctx.strokeStyle = resolvedColors.mutedForeground;
        ctx.fillStyle = resolvedColors.mutedForeground;
        const baseAlpha = isDark ? 0.32 : 0.27;
        const dimmed = activeSelectedId !== null ? 0.1 : 1;
        ctx.globalAlpha = bothVisible ? baseAlpha * dimmed : 0.07;
        ctx.lineWidth = 1.05;
      }

      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(geom.shaftFrom.x, geom.shaftFrom.y);
      ctx.lineTo(geom.shaftTo.x, geom.shaftTo.y);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(geom.tip.x, geom.tip.y);
      ctx.lineTo(geom.left.x, geom.left.y);
      ctx.lineTo(geom.right.x, geom.right.y);
      ctx.closePath();
      ctx.fill();

      if (isSelectedEdge && edge.relation) {
        const edgeLen = Math.hypot(b.x - a.x, b.y - a.y);
        if (edgeLen >= 88) {
          highlightedEdgeLabels.push({
            x: (geom.shaftFrom.x + geom.shaftTo.x) / 2,
            y: (geom.shaftFrom.y + geom.shaftTo.y) / 2,
            text: edge.relation,
            accent: focusTheme?.node ?? resolvedColors.brand,
          });
        }
      }
    }
    ctx.globalAlpha = 1;

    // 3. Nodes: distinct shapes per kind, subtle halos, and neighborhood focus dimming.
    for (const node of graph.nodes) {
      const p = screen.get(node.id);
      if (!p) continue;

      const kind = normalizeNodeKind(node.kind);
      const degree = degrees.get(node.id) ?? 0;
      const radius = screenNodeRadius(kind, degree, k);
      const theme = themeOfGroup.get(node.group || "Knowledge") ?? clusterThemeAt(0, isDark);

      const isSelected = node.id === activeSelectedId;
      const isNeighbor = selectedNeighbors.has(node.id);
      const isHovered = node.id === hover.drawId && hover.fade > 0.02;
      const nodeVisible = isVisible(node.id);

      let alpha = 1;
      if (!nodeVisible && !isSelected) {
        alpha = 0.12;
      } else if (activeSelectedId !== null && !isSelected && !isNeighbor && !isHovered) {
        alpha = 0.28;
      }

      ctx.save();
      ctx.globalAlpha = alpha;

      // Soft radial glow on hover or selection.
      if (isHovered || isSelected) {
        const strength = isSelected ? 1 : hover.fade;
        const glowRadius = radius * 2.55;
        const gradient = ctx.createRadialGradient(p.x, p.y, radius * 0.7, p.x, p.y, glowRadius);
        gradient.addColorStop(0, `hsla(${theme.hue}, 82%, ${isDark ? 70 : 52}%, ${0.34 * strength})`);
        gradient.addColorStop(1, `hsla(${theme.hue}, 82%, ${isDark ? 70 : 52}%, 0)`);
        ctx.fillStyle = gradient;
        ctx.beginPath();
        ctx.arc(p.x, p.y, glowRadius, 0, Math.PI * 2);
        ctx.fill();
      }

      // Outer orbit ring for topic milestones.
      if (kind === "topic") {
        ctx.strokeStyle = theme.ring;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(p.x, p.y, radius + 3.5, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Background separator ring so nodes stay razor-crisp over edges.
      drawNodeShape(ctx, kind, p.x, p.y, radius);
      ctx.fillStyle = theme.node;
      ctx.fill();
      ctx.strokeStyle = resolvedColors.background;
      ctx.lineWidth = isDark ? 1.5 : 1.8;
      ctx.stroke();

      // Inner luminous dot for topic nodes for extra hierarchy without relying on color alone.
      if (kind === "topic" && radius >= 6.5) {
        ctx.fillStyle = isDark ? "rgba(255,255,255,0.75)" : "rgba(255,255,255,0.85)";
        ctx.beginPath();
        ctx.arc(p.x, p.y, Math.max(2, radius * 0.28), 0, Math.PI * 2);
        ctx.fill();
      }

      // Dashed destructive warning ring around misconceptions (non-color-only shape + pattern).
      if (kind === "misconception") {
        ctx.strokeStyle = resolvedColors.destructive;
        ctx.lineWidth = 1.6;
        ctx.setLineDash([3, 2.5]);
        ctx.beginPath();
        ctx.arc(p.x, p.y, radius + 5, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // Crisp focus ring on selected node.
      if (isSelected) {
        ctx.strokeStyle = resolvedColors.foreground;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(p.x, p.y, radius + (kind === "topic" ? 7 : 5.5), 0, Math.PI * 2);
        ctx.stroke();
      }

      ctx.restore();
    }

    // 4. Midpoint relation badges on selected node's edges.
    if (highlightedEdgeLabels.length > 0) {
      ctx.save();
      ctx.font = `500 10px ${fontStack}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      for (const badge of highlightedEdgeLabels) {
        const textW = ctx.measureText(badge.text).width;
        const padX = 6;
        const h = 17;
        const w = textW + padX * 2;
        ctx.fillStyle = hexToRgba(resolvedColors.card, isDark ? 0.92 : 0.96);
        ctx.strokeStyle = hexToRgba(resolvedColors.mutedForeground, 0.28);
        ctx.lineWidth = 1;
        drawRoundedRectPath(ctx, badge.x - w / 2, badge.y - h / 2, w, h, 8.5);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = resolvedColors.foreground;
        ctx.fillText(badge.text, badge.x, badge.y + 0.5);
      }
      ctx.restore();
    }

    // 5. Zoom-gated node labels with subtle background halo for effortless legibility.
    const { nodeAlpha: zoomNodeAlpha, clusterAlpha: zoomClusterAlpha } = labelCrossFade(
      k,
      fitted.k,
    );
    const smallGraph = graph.nodes.length <= 18;
    const smallFilteredSet = isFiltering && visible.size <= 32;

    ctx.save();
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    ctx.lineJoin = "round";
    const haloColor = hexToRgba(resolvedColors.background, isDark ? 0.86 : 0.92);
    const boxes: Array<[number, number, number, number]> = [];
    const overlaps = (box: [number, number, number, number]) =>
      boxes.some(([x1, y1, x2, y2]) => box[0] < x2 && box[2] > x1 && box[1] < y2 && box[3] > y1);

    const labels = graph.nodes
      .map((node) => {
        const p = screen.get(node.id);
        if (!p) return null;
        const kind = normalizeNodeKind(node.kind);
        const isSelected = node.id === activeSelectedId;
        const isNeighbor = selectedNeighbors.has(node.id);
        const isHovered = node.id === hover.drawId && hover.fade > 0.02;
        if (!isVisible(node.id) && !isSelected) return null;

        let alpha = 0;
        if (isSelected) {
          alpha = 1;
        } else if (isHovered) {
          alpha = Math.max(0.25, hover.fade);
        } else if (isNeighbor && activeSelectedId !== null) {
          alpha = 0.92;
        } else if (labelMode === "all" || smallFilteredSet) {
          alpha = activeSelectedId !== null ? 0.26 : 0.86;
        } else if (labelMode === "auto") {
          const baseZoomAlpha = smallGraph ? Math.max(zoomNodeAlpha, 0.86) : zoomNodeAlpha;
          const topicBoost = kind === "topic" ? Math.max(baseZoomAlpha, 0.72) : baseZoomAlpha;
          alpha = activeSelectedId !== null ? topicBoost * 0.25 : topicBoost * 0.88;
        }
        if (alpha <= 0.03) return null;
        const pinned = isSelected || isHovered || (isNeighbor && activeSelectedId !== null);
        const priority = isSelected ? 0 : isHovered ? 1 : pinned ? 2 : kind === "topic" ? 3 : 4;
        return { node, p, kind, alpha, isSelected, isHovered, priority };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null)
      .sort(
        (a, b) =>
          a.priority - b.priority || (degrees.get(b.node.id) ?? 0) - (degrees.get(a.node.id) ?? 0),
      );

    for (const { node, p, kind, alpha, isSelected, isHovered, priority } of labels) {
      const degree = degrees.get(node.id) ?? 0;
      const radius = screenNodeRadius(kind, degree, k);
      const fontSize = isSelected || kind === "topic" ? 12 : 11;
      const weight = isSelected || isHovered || kind === "topic" ? "600" : "500";
      ctx.font = `${weight} ${fontSize}px ${fontStack}`;

      const lines = wrapTextLines(node.label, 148, 2, (s) => ctx.measureText(s).width);
      const lineHeight = fontSize * 1.28;
      const startY = p.y + radius + (kind === "topic" ? 7 : 6);
      const halfWidth = Math.max(...lines.map((line) => ctx.measureText(line).width)) / 2 + 3;
      const box: [number, number, number, number] = [
        p.x - halfWidth,
        startY - 2,
        p.x + halfWidth,
        startY + lines.length * lineHeight + 2,
      ];
      if (priority > 2 && overlaps(box)) continue;
      boxes.push(box);

      ctx.globalAlpha = alpha;
      ctx.strokeStyle = haloColor;
      ctx.lineWidth = 3.5;
      ctx.fillStyle =
        isSelected || isHovered ? resolvedColors.foreground : hexToRgba(resolvedColors.foreground, 0.86);

      for (let i = 0; i < lines.length; i++) {
        const y = startY + i * lineHeight;
        ctx.strokeText(lines[i], p.x, y);
        ctx.fillText(lines[i], p.x, y);
      }
    }
    ctx.restore();

    // 6. Cluster region labels (topmost layer, inverse zoom cross-fade).
    const regionLabelAlpha =
      !showRegionLabels || smallFilteredSet
        ? 0
        : labelMode === "all"
          ? 0.42
          : labelMode === "focus"
            ? 0.75
            : zoomClusterAlpha;

    if (regionLabelAlpha > 0.03) {
      ctx.save();
      ctx.font = `600 12.5px ${fontStack}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.lineJoin = "round";

      const regionBoxes: Array<[number, number, number, number]> = [];
      const ordered = [...groups].sort(
        (a, b) =>
          (groupScreenPoints.get(b)?.length ?? 0) - (groupScreenPoints.get(a)?.length ?? 0),
      );
      for (const group of ordered) {
        const points = groupScreenPoints.get(group);
        if (!points || points.length === 0) continue;
        const theme = themeOfGroup.get(group);
        if (!theme) continue;

        let sumX = 0;
        let minY = Infinity;
        for (const pt of points) {
          sumX += pt.x;
          if (pt.y < minY) minY = pt.y;
        }
        const cx = sumX / points.length;
        const cy = Math.max(110, minY - 34);

        const lines = wrapTextLines(group, 190, 2, (s) => ctx.measureText(s).width);
        const lineH = 16;
        const firstOffset = (-(lines.length - 1) / 2) * lineH;
        const halfWidth = Math.max(...lines.map((line) => ctx.measureText(line).width)) / 2 + 6;
        const box: [number, number, number, number] = [
          cx - halfWidth,
          cy + firstOffset - lineH / 2,
          cx + halfWidth,
          cy + firstOffset + (lines.length - 0.5) * lineH,
        ];
        if (
          [...boxes, ...regionBoxes].some(
            ([x1, y1, x2, y2]) => box[0] < x2 && box[2] > x1 && box[1] < y2 && box[3] > y1,
          )
        ) {
          continue;
        }
        regionBoxes.push(box);

        ctx.globalAlpha = regionLabelAlpha * (activeSelectedId !== null ? 0.35 : 0.95);
        ctx.strokeStyle = hexToRgba(resolvedColors.background, isDark ? 0.88 : 0.94);
        ctx.lineWidth = 4;
        ctx.fillStyle = theme.label;

        for (let i = 0; i < lines.length; i++) {
          const y = cy + firstOffset + i * lineH;
          ctx.strokeText(lines[i], cx, y);
          ctx.fillText(lines[i], cx, y);
        }
      }
      ctx.restore();
    }
  }, [
    activeSelectedId,
    degrees,
    fitted.k,
    graph.edges,
    graph.nodes,
    groups,
    isDark,
    isFiltering,
    labelMode,
    nebulaCacheKey,
    nodeById,
    positions,
    regionStyle,
    resolvedColors,
    selectedNeighbors,
    showRegionLabels,
    size.height,
    size.width,
    themeOfGroup,
    visible,
  ]);

  useEffect(() => {
    drawRef.current = draw;
  }, [draw]);

  useEffect(() => {
    draw();
  }, [draw, transform]);

  const hitTest = useCallback(
    (sx: number, sy: number, current: CameraTransform): string | null => {
      let best: string | null = null;
      let bestDistance = Infinity;
      for (const node of graph.nodes) {
        if (isFiltering && !visible.has(node.id) && node.id !== activeSelectedId) continue;
        const pos = positions.get(node.id);
        if (!pos) continue;
        const px = pos.x * current.k + current.x;
        const py = pos.y * current.k + current.y;
        const radius = screenNodeRadius(
          normalizeNodeKind(node.kind),
          degrees.get(node.id) ?? 0,
          current.k,
        );
        const distance = Math.hypot(px - sx, py - sy);
        if (distance <= Math.max(radius + 9, 15) && distance < bestDistance) {
          best = node.id;
          bestDistance = distance;
        }
      }
      return best;
    },
    [activeSelectedId, degrees, graph.nodes, isFiltering, positions, visible],
  );

  const setHoveredNode = useCallback(
    (nodeId: string | null) => {
      const hover = hoverStateRef.current;
      const nextTarget = nodeId ? 1 : 0;
      if (hover.id === nodeId && hover.target === nextTarget) return;
      hover.id = nodeId;
      if (nodeId) hover.drawId = nodeId;
      hover.from = hover.fade;
      hover.target = nextTarget;
      hover.startAt = performance.now();
      if (prefersReducedMotion()) {
        hover.fade = nextTarget;
        if (!nodeId) hover.drawId = null;
        drawRef.current();
      } else {
        scheduleAnimation();
      }
    },
    [prefersReducedMotion, scheduleAnimation],
  );

  const onPointerDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    // Cancel any active camera glide when the user grabs the canvas directly.
    if (cameraTargetRef.current !== null) {
      cameraTargetRef.current = null;
      setView(cameraRef.current);
    }
    canvas.setPointerCapture(event.pointerId);
    const current = cameraRef.current;
    dragRef.current = {
      id: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      x: current.x,
      y: current.y,
      k: current.k,
      moved: false,
    };
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const drag = dragRef.current;
    if (drag && drag.id === event.pointerId) {
      const dx = event.clientX - drag.startX;
      const dy = event.clientY - drag.startY;
      if (!drag.moved && Math.hypot(dx, dy) > 4) drag.moved = true;
      if (drag.moved) {
        const next = { k: drag.k, x: drag.x + dx, y: drag.y + dy };
        cameraRef.current = next;
        drawRef.current();
      }
      return;
    }
    const rect = canvas.getBoundingClientRect();
    const hit = hitTest(event.clientX - rect.left, event.clientY - rect.top, cameraRef.current);
    canvas.style.cursor = hit ? "pointer" : "grab";
    setHoveredNode(hit);
  };

  const onPointerUp = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const drag = dragRef.current;
    if (!drag || drag.id !== event.pointerId) return;
    dragRef.current = null;
    if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
    if (drag.moved) {
      setView(cameraRef.current);
      return;
    }
    const rect = canvas.getBoundingClientRect();
    const hit = hitTest(event.clientX - rect.left, event.clientY - rect.top, cameraRef.current);
    setSelectedId(hit);
  };

  const onPointerLeave = () => {
    if (dragRef.current) return;
    setHoveredNode(null);
  };

  const onDoubleClick = (event: ReactPointerEvent<HTMLCanvasElement> | React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const hit = hitTest(event.clientX - rect.left, event.clientY - rect.top, cameraRef.current);
    if (hit) {
      setSelectedId(hit);
      focusNodeInView(hit, 1.55);
    } else {
      resetView();
    }
  };

  const selected = activeSelectedId ? nodeById.get(activeSelectedId) : undefined;
  const selectedKind = selected ? normalizeNodeKind(selected.kind) : null;
  const selectedTheme = selected
    ? themeOfGroup.get(selected.group || "Knowledge") ?? clusterThemeAt(0, isDark)
    : null;

  const connections = useMemo(() => {
    if (!activeSelectedId) return [];
    return graph.edges.flatMap((edge) => {
      if (edge.from !== activeSelectedId && edge.to !== activeSelectedId) return [];
      const other = nodeById.get(edge.from === activeSelectedId ? edge.to : edge.from);
      return other ? [{ edge, other, outgoing: edge.from === activeSelectedId }] : [];
    });
  }, [activeSelectedId, graph.edges, nodeById]);

  const zoomPercent = Math.round((transform.k / Math.max(fitted.k, 0.05)) * 100);
  const availableKinds = useMemo(
    () => (["topic", "concept", "misconception", "note"] as const).filter((k) => kindCounts[k] > 0),
    [kindCounts],
  );

  // Empty state: immersive, warm, and inviting inside the full-bleed stage.
  if (!hasNodes) {
    return (
      <div className="relative flex min-h-0 flex-1 flex-col items-center justify-center overflow-hidden px-6 py-12">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-70"
          style={{
            backgroundImage: isDark
              ? "radial-gradient(circle at 50% 42%, rgba(168, 151, 255, 0.14), transparent 55%), radial-gradient(rgba(255,255,255,0.06) 1px, transparent 1px)"
              : "radial-gradient(circle at 50% 42%, rgba(91, 63, 208, 0.08), transparent 55%), radial-gradient(rgba(0,0,0,0.055) 1px, transparent 1px)",
            backgroundSize: "100% 100%, 24px 24px",
          }}
        />
        <div className="relative z-10 max-w-md text-center">
          <div
            aria-hidden="true"
            className="mx-auto mb-5 flex size-20 items-center justify-center rounded-3xl border border-border/80 bg-card/90 shadow-sm backdrop-blur-md"
          >
            <svg viewBox="0 0 64 64" className="size-12" fill="none">
              <line
                x1="18"
                y1="42"
                x2="33"
                y2="24"
                stroke="currentColor"
                strokeOpacity="0.28"
                strokeWidth="1.75"
              />
              <line
                x1="33"
                y1="24"
                x2="48"
                y2="36"
                stroke="currentColor"
                strokeOpacity="0.28"
                strokeWidth="1.75"
              />
              <line
                x1="18"
                y1="42"
                x2="48"
                y2="36"
                stroke="currentColor"
                strokeOpacity="0.18"
                strokeWidth="1.5"
                strokeDasharray="3 3"
              />
              <circle cx="33" cy="24" r="7" className="fill-brand/20 stroke-brand" strokeWidth="1.75" />
              <circle cx="33" cy="24" r="3" className="fill-brand" />
              <circle cx="18" cy="42" r="4.5" className="fill-foreground/75" />
              <circle cx="48" cy="36" r="4.5" className="fill-foreground/55" />
            </svg>
          </div>
          <p className="text-[11px] font-medium tracking-wider text-muted-foreground uppercase">
            Knowledge
          </p>
          <h1 id="knowledge-heading" className="mt-1 font-marker text-2xl tracking-tight">
            All You Need to Know
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            Your learning map builds itself automatically. Finish a project topic, capture a note,
            or explore an idea in Chat and watch your concepts connect here.
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
            <Link
              href="/dashboard/chat"
              className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-brand-solid px-4 text-sm font-medium text-white shadow-xs transition-colors hover:bg-brand-solid-hover focus-visible:ring-3 focus-visible:ring-ring focus-visible:outline-none"
            >
              <MessageSquare aria-hidden="true" className="size-3.5" />
              Open Chat
            </Link>
            <Link
              href="/dashboard/notes"
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-border bg-card px-4 text-sm font-medium text-foreground shadow-xs transition-colors hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring focus-visible:outline-none"
            >
              <FileText aria-hidden="true" className="size-3.5" />
              Open Notes
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div ref={containerRef} className="relative min-h-0 flex-1 w-full overflow-hidden bg-background">
      {/* Subtle atmospheric dot-matrix + vignette ground behind the transparent canvas */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          backgroundImage: isDark
            ? "radial-gradient(ellipse 75% 65% at 50% 45%, rgba(168, 151, 255, 0.06), transparent 70%), radial-gradient(rgba(255,255,255,0.045) 1px, transparent 1px)"
            : "radial-gradient(ellipse 75% 65% at 50% 45%, rgba(91, 63, 208, 0.035), transparent 70%), radial-gradient(rgba(0,0,0,0.05) 1px, transparent 1px)",
          backgroundSize: "100% 100%, 26px 26px",
        }}
      />

      {/* Measuring shimmer before ResizeObserver reports initial bounds */}
      {(size.width === 0 || size.height === 0) && (
        <div
          role="status"
          aria-label="Loading knowledge map"
          className="pointer-events-none absolute inset-0 flex items-center justify-center"
        >
          <div className="flex items-center gap-2.5 rounded-full border border-border/80 bg-card/85 px-4 py-2 text-xs text-muted-foreground shadow-sm backdrop-blur-md">
            <span className="size-2 animate-pulse rounded-full bg-brand" />
            Mapping {graph.nodes.length} {graph.nodes.length === 1 ? "concept" : "concepts"}…
          </div>
        </div>
      )}

      {/* Full-bleed interactive Canvas 2D graph */}
      <canvas
        ref={canvasRef}
        role="img"
        aria-label={`Interactive knowledge graph of ${graph.nodes.length} concepts, ${graph.edges.length} connections, and ${groups.length} clusters. Search to filter, drag to pan, scroll to zoom, click a concept for details, and double-click to focus.`}
        className="relative z-0 block h-full w-full cursor-grab touch-none bg-transparent text-foreground select-none active:cursor-grabbing"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onPointerLeave={onPointerLeave}
        onDoubleClick={onDoubleClick}
      />

      {/* Top Floating HUD: Identity + Telemetry on left, Search + Display Controls on right */}
      <div className="pointer-events-none absolute inset-x-0 top-0 z-10 flex flex-wrap items-start justify-between gap-2.5 p-3 sm:p-4">
        <header className="pointer-events-auto flex max-w-full items-center gap-3 rounded-2xl border border-border/80 bg-card/82 px-3.5 py-2 shadow-sm backdrop-blur-md">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-semibold tracking-wider text-brand uppercase">
                Knowledge
              </span>
              <span aria-hidden="true" className="text-[10px] text-muted-foreground/50">
                /
              </span>
              <span className="text-[11px] text-muted-foreground tabular-nums">
                {graph.nodes.length} {graph.nodes.length === 1 ? "concept" : "concepts"}
                <span aria-hidden="true"> · </span>
                {graph.edges.length} {graph.edges.length === 1 ? "link" : "links"}
                {isFiltering && (
                  <>
                    <span aria-hidden="true"> · </span>
                    <span className="font-medium text-brand">{visible.size} shown</span>
                  </>
                )}
              </span>
            </div>
            <h1
              id="knowledge-heading"
              className="truncate text-sm font-semibold tracking-tight text-foreground sm:text-base"
            >
              All You Need to Know
            </h1>
          </div>
        </header>

        <div className="pointer-events-auto flex w-full min-w-0 items-start gap-2 sm:w-auto">
          {/* Search pill */}
          <div className="relative flex min-w-0 flex-1 items-center sm:w-72 sm:flex-none">
            <label htmlFor="knowledge-search" className="sr-only">
              Search concepts
            </label>
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute left-3 size-3.5 text-muted-foreground"
            />
            <input
              ref={searchInputRef}
              id="knowledge-search"
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search concepts…"
              className="h-9 w-full rounded-xl border border-border/80 bg-card/85 pr-14 pl-8.5 text-sm text-foreground shadow-sm backdrop-blur-md outline-none transition-colors placeholder:text-muted-foreground focus-visible:border-brand/60 focus-visible:ring-3 focus-visible:ring-ring [&::-webkit-search-cancel-button]:hidden"
            />
            {query ? (
              <div className="absolute right-1.5 flex items-center gap-1">
                <span className="rounded-md bg-muted/90 px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground tabular-nums">
                  {visible.size}
                </span>
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  aria-label="Clear search"
                  className="inline-flex size-6 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                >
                  <X aria-hidden="true" className="size-3.5" />
                </button>
              </div>
            ) : (
              <kbd
                aria-hidden="true"
                className="pointer-events-none absolute right-2.5 hidden rounded border border-border bg-muted/70 px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground sm:inline-block"
              >
                /
              </kbd>
            )}
          </div>

          {/* Display controls popover */}
          <div ref={settingsRootRef} className="relative">
            <button
              type="button"
              aria-label="Map display options"
              aria-expanded={settingsOpen}
              onClick={() => setSettingsOpen((open) => !open)}
              className={`inline-flex size-9 items-center justify-center rounded-xl border shadow-sm backdrop-blur-md transition-colors focus-visible:ring-3 focus-visible:ring-ring focus-visible:outline-none ${
                settingsOpen || kindFilter !== "all"
                  ? "border-brand/50 bg-card text-brand"
                  : "border-border/80 bg-card/85 text-muted-foreground hover:bg-card hover:text-foreground"
              }`}
            >
              <SlidersHorizontal aria-hidden="true" className="size-4" />
            </button>

            {settingsOpen && (
              <div
                role="dialog"
                aria-label="Map display options"
                className="absolute top-full right-0 mt-2 w-72 max-w-[calc(100vw-1.5rem)] rounded-2xl border border-border/85 bg-card/95 p-3.5 text-xs shadow-xl backdrop-blur-xl"
              >
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                    Display &amp; Filters
                  </span>
                  {isFiltering && (
                    <button
                      type="button"
                      onClick={clearFilters}
                      className="text-[11px] font-medium text-brand hover:underline focus-visible:outline-none"
                    >
                      Clear filters
                    </button>
                  )}
                </div>

                {/* Filter by node kind */}
                {availableKinds.length > 1 && (
                  <div className="mt-3">
                    <p className="mb-1.5 text-[11px] font-medium text-foreground">Concept type</p>
                    <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter by concept type">
                      <button
                        type="button"
                        aria-pressed={kindFilter === "all"}
                        onClick={() => setKindFilter("all")}
                        className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] font-medium transition-colors ${
                          kindFilter === "all"
                            ? "border-brand/50 bg-brand/10 text-brand"
                            : "border-border bg-background/60 text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        All
                        <span className="tabular-nums opacity-70">{graph.nodes.length}</span>
                      </button>
                      {availableKinds.map((kind) => (
                        <button
                          key={kind}
                          type="button"
                          aria-pressed={kindFilter === kind}
                          onClick={() => setKindFilter((prev) => (prev === kind ? "all" : kind))}
                          className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] font-medium transition-colors ${
                            kindFilter === kind
                              ? "border-brand/50 bg-brand/10 text-brand"
                              : "border-border bg-background/60 text-muted-foreground hover:text-foreground"
                          }`}
                        >
                          <KindShapeSwatch kind={kind} />
                          {KIND_META[kind].plural}
                          <span className="tabular-nums opacity-70">{kindCounts[kind]}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Cluster region rendering style */}
                <div className="mt-3 border-t border-border/70 pt-3">
                  <p className="mb-1.5 text-[11px] font-medium text-foreground">Cluster regions</p>
                  <div className="grid grid-cols-3 gap-1 rounded-xl bg-muted/70 p-0.5">
                    {(
                      [
                        ["nebula", "Clouds"],
                        ["hull", "Outlines"],
                        ["off", "Hidden"],
                      ] as const
                    ).map(([value, label]) => (
                      <button
                        key={value}
                        type="button"
                        aria-pressed={regionStyle === value}
                        onClick={() => setRegionStyle(value)}
                        className={`rounded-lg py-1 text-[11px] font-medium transition-colors ${
                          regionStyle === value
                            ? "bg-card text-foreground shadow-xs"
                            : "text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Node labels visibility strategy */}
                <div className="mt-3">
                  <p className="mb-1.5 text-[11px] font-medium text-foreground">Concept labels</p>
                  <div className="grid grid-cols-3 gap-1 rounded-xl bg-muted/70 p-0.5">
                    {(
                      [
                        ["auto", "Auto"],
                        ["all", "Always"],
                        ["focus", "On focus"],
                      ] as const
                    ).map(([value, label]) => (
                      <button
                        key={value}
                        type="button"
                        aria-pressed={labelMode === value}
                        onClick={() => setLabelMode(value)}
                        className={`rounded-lg py-1 text-[11px] font-medium transition-colors ${
                          labelMode === value
                            ? "bg-card text-foreground shadow-xs"
                            : "text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Cluster titles toggle */}
                <label className="mt-3 flex cursor-pointer items-center justify-between border-t border-border/70 pt-2.5 text-[11px] text-foreground">
                  <span>Show cluster titles</span>
                  <input
                    type="checkbox"
                    checked={showRegionLabels}
                    onChange={(event) => setShowRegionLabels(event.target.checked)}
                    className="size-3.5 accent-brand"
                  />
                </label>

                {/* Non-color visual key */}
                <div className="mt-3 border-t border-border/70 pt-2.5">
                  <p className="mb-1.5 text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
                    Shape Key
                  </p>
                  <ul className="grid grid-cols-2 gap-1.5 text-[11px] text-muted-foreground">
                    {(["topic", "concept", "misconception", "note"] as const).map((kind) => (
                      <li key={kind} className="flex items-center gap-2">
                        <KindShapeSwatch kind={kind} />
                        <span>{KIND_META[kind].label}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Filtered-empty banner when search or filters yield 0 nodes */}
      {isFiltering && visible.size === 0 && (
        <div
          role="status"
          className="pointer-events-auto absolute top-1/2 left-1/2 z-10 flex -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-2.5 rounded-2xl border border-border/85 bg-card/92 px-5 py-4 text-center shadow-lg backdrop-blur-md"
        >
          <p className="text-sm font-medium text-foreground">No matching concepts</p>
          <p className="max-w-xs text-xs text-muted-foreground">
            {query.trim()
              ? `Nothing matched "${query.trim()}" with your current filters.`
              : "No concepts match the active cluster and type filters."}
          </p>
          <button
            type="button"
            onClick={clearFilters}
            className="mt-0.5 inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-background px-3 text-xs font-medium text-foreground transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            Clear filters
          </button>
        </div>
      )}

      {/* Bottom-Left Camera Controls Dock */}
      <div className="pointer-events-auto absolute bottom-3 left-3 z-10 flex items-center gap-1.5 sm:bottom-4 sm:left-4">
        <div
          role="group"
          aria-label="Map zoom controls"
          className="inline-flex items-center rounded-xl border border-border/80 bg-card/85 p-1 shadow-sm backdrop-blur-md"
        >
          <button
            type="button"
            onClick={() => zoomBy(0.75)}
            aria-label="Zoom out"
            title="Zoom out"
            className="inline-flex size-7 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            <Minus aria-hidden="true" className="size-3.5" />
          </button>
          <button
            type="button"
            onClick={resetView}
            aria-label={`Reset zoom, currently ${zoomPercent}%`}
            title="Reset zoom to fit"
            className="min-w-11 rounded-lg px-1.5 py-1 text-center text-[11px] font-medium text-muted-foreground tabular-nums transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            {zoomPercent}%
          </button>
          <button
            type="button"
            onClick={() => zoomBy(1.35)}
            aria-label="Zoom in"
            title="Zoom in"
            className="inline-flex size-7 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            <Plus aria-hidden="true" className="size-3.5" />
          </button>
          <span aria-hidden="true" className="mx-1 h-4 w-px bg-border/80" />
          <button
            type="button"
            onClick={resetView}
            className="inline-flex h-7 items-center gap-1 rounded-lg px-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            <RotateCcw aria-hidden="true" className="size-3" />
            <span className="hidden sm:inline">Reset view</span>
          </button>
        </div>

        {/* Mobile clusters toggle button */}
        {groups.length > 0 && (
          <button
            type="button"
            aria-expanded={legendExpanded}
            onClick={() => setLegendExpanded((open) => !open)}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-border/80 bg-card/85 px-2.5 text-xs font-medium text-muted-foreground shadow-sm backdrop-blur-md transition-colors hover:text-foreground sm:hidden"
          >
            <Layers aria-hidden="true" className="size-3.5" />
            <span>Clusters</span>
            <span className="tabular-nums opacity-75">{groups.length}</span>
          </button>
        )}
      </div>

      {/* Bottom Interactive Cluster Legend (desktop horizontal pill strip, mobile collapsible) */}
      {groups.length > 0 && (
        <nav
          aria-label="Clusters"
          className={`pointer-events-auto absolute z-10 max-w-[calc(100%-1.5rem)] sm:right-4 sm:bottom-4 sm:left-56 sm:flex sm:justify-end ${
            legendExpanded
              ? "right-3 bottom-14 left-3 block"
              : "hidden sm:flex"
          } ${selected ? "lg:right-[23rem]" : ""}`}
        >
          <ul className="flex max-h-28 flex-wrap items-center justify-start gap-1.5 overflow-y-auto rounded-2xl border border-border/80 bg-card/85 p-1.5 shadow-sm backdrop-blur-md sm:max-h-20 sm:justify-end">
            {activeGroup !== null && (
              <li>
                <button
                  type="button"
                  onClick={() => toggleGroupFilter(activeGroup)}
                  className="inline-flex items-center gap-1 rounded-xl border border-brand/40 bg-brand/10 px-2.5 py-1 text-[11px] font-medium text-brand transition-colors hover:bg-brand/15 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                >
                  All clusters
                </button>
              </li>
            )}
            {groups.map((group) => {
              const theme = themeOfGroup.get(group) ?? clusterThemeAt(0, isDark);
              const isActive = activeGroup === group;
              const dimmed = activeGroup !== null && !isActive;
              return (
                <li key={group}>
                  <button
                    type="button"
                    aria-pressed={isActive}
                    onClick={() => toggleGroupFilter(group)}
                    className={`inline-flex max-w-48 items-center gap-1.5 rounded-xl border px-2.5 py-1 text-[11px] font-medium transition-all focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none ${
                      isActive
                        ? "border-foreground/30 bg-muted text-foreground shadow-xs"
                        : dimmed
                          ? "border-transparent bg-transparent text-muted-foreground/55 hover:bg-muted/60 hover:text-foreground"
                          : "border-transparent bg-transparent text-muted-foreground hover:bg-muted/70 hover:text-foreground"
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className="size-2 shrink-0 rounded-full"
                      style={{ backgroundColor: theme.node }}
                    />
                    <span className="truncate">{group}</span>
                    <span className="shrink-0 text-[10px] tabular-nums opacity-65">
                      {groupCounts.get(group) ?? 0}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </nav>
      )}

      {/* Selected-Node Inspector Card (floating glass right rail on desktop, bottom sheet on mobile) */}
      <div aria-live="polite" className="pointer-events-none absolute inset-0 z-20">
        {selected && selectedKind && selectedTheme ? (
          <aside
            aria-label={`Details for ${selected.label}`}
            className="pointer-events-auto absolute inset-x-3 bottom-3 flex max-h-[54vh] flex-col overflow-hidden rounded-2xl border border-border/85 bg-card/94 shadow-2xl backdrop-blur-xl sm:inset-x-auto sm:top-18 sm:right-4 sm:bottom-4 sm:max-h-none sm:w-84"
          >
            {/* Subtle top cluster color hairline */}
            <div
              aria-hidden="true"
              className="h-1 w-full shrink-0"
              style={{ backgroundColor: selectedTheme.node }}
            />

            <div className="flex min-h-0 flex-1 flex-col overflow-y-auto p-4">
              {/* Kind badge + Close */}
              <div className="flex items-center justify-between gap-2">
                <span
                  className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium"
                  style={{
                    backgroundColor: selectedTheme.badgeBg,
                    color: selectedTheme.badgeText,
                  }}
                >
                  <KindIcon kind={selectedKind} className="size-3" />
                  {KIND_META[selectedKind].label}
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedId(null)}
                  aria-label="Close concept details"
                  className="inline-flex size-7 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                >
                  <X aria-hidden="true" className="size-4" />
                </button>
              </div>

              {/* Heading + Statement */}
              <h2 className="mt-2.5 text-base font-semibold leading-snug tracking-tight text-foreground">
                {selected.label}
              </h2>
              {selected.statement && (
                <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
                  {selected.statement}
                </p>
              )}

              {/* Metadata grid */}
              <dl className="mt-4 grid grid-cols-1 gap-2 rounded-xl border border-border/70 bg-muted/40 p-2.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <dt className="shrink-0 text-muted-foreground">Cluster</dt>
                  <dd className="min-w-0">
                    <button
                      type="button"
                      onClick={() => toggleGroupFilter(selected.group || "Knowledge")}
                      className="inline-flex max-w-full items-center gap-1.5 rounded-md px-1.5 py-0.5 font-medium text-foreground transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                      title="Filter map to this cluster"
                    >
                      <span
                        aria-hidden="true"
                        className="size-2 shrink-0 rounded-full"
                        style={{ backgroundColor: selectedTheme.node }}
                      />
                      <span className="truncate">{selected.group || "Knowledge"}</span>
                    </button>
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-2 border-t border-border/60 pt-2">
                  <dt className="shrink-0 text-muted-foreground">Source</dt>
                  <dd className="inline-flex min-w-0 items-center gap-1.5 font-medium text-foreground">
                    <SourceIcon
                      sourceType={selected.source_type}
                      className="size-3 shrink-0 text-muted-foreground"
                    />
                    <span className="truncate">
                      {selected.source_label || selected.group || "—"}
                    </span>
                  </dd>
                </div>
              </dl>

              {/* Deep link action */}
              {selected.href && (
                <Link
                  href={selected.href}
                  className="mt-3.5 inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-xl bg-brand-solid px-3.5 text-sm font-medium text-white shadow-xs transition-colors hover:bg-brand-solid-hover focus-visible:ring-3 focus-visible:ring-ring focus-visible:outline-none"
                >
                  <span>{hrefLabel(selected.href)}</span>
                  <ArrowUpRight aria-hidden="true" className="size-4" />
                </Link>
              )}

              {/* Connections */}
              <div className="mt-4 border-t border-border/70 pt-3.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                    Connections
                  </h3>
                  <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium text-muted-foreground tabular-nums">
                    {connections.length}
                  </span>
                </div>

                {connections.length > 0 ? (
                  <ul className="mt-2 space-y-1">
                    {connections.map(({ edge, other, outgoing }) => {
                      const otherTheme =
                        themeOfGroup.get(other.group || "Knowledge") ?? clusterThemeAt(0, isDark);
                      return (
                        <li key={`${edge.from}-${edge.to}-${edge.relation}`}>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedId(other.id);
                              focusNodeInView(other.id, 1.25);
                            }}
                            className="group flex w-full items-center gap-2 rounded-xl border border-transparent px-2.5 py-2 text-left text-sm transition-colors hover:border-border/70 hover:bg-muted/70 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                          >
                            <span
                              aria-hidden="true"
                              className="size-2 shrink-0 rounded-full"
                              style={{ backgroundColor: otherTheme.node }}
                            />
                            <span className="min-w-0 flex-1 truncate font-medium text-foreground">
                              {other.label}
                            </span>
                            <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-muted/80 px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                              {outgoing ? (
                                <ArrowRight aria-hidden="true" className="size-2.5" />
                              ) : (
                                <ArrowLeft aria-hidden="true" className="size-2.5" />
                              )}
                              <span>{edge.relation}</span>
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <p className="mt-2 text-xs text-muted-foreground">
                    Standalone concept — explore related topics in Chat to link it with others.
                  </p>
                )}
              </div>
            </div>
          </aside>
        ) : (
          <p className="sr-only">
            Select a concept on the map to inspect its statement, source, and connections.
          </p>
        )}
      </div>
    </div>
  );
}
