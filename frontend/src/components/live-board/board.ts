import type { Edge, EdgeChangeset, Node, NodeChangeset, ReactFlowInstance } from "@xyflow/react";

import type { Rect } from "@/lib/layout";
import type { BoardColor } from "@/lib/live";

export type ShapeKind = "rect" | "ellipse" | "diamond" | "triangle";
export type TextSize = "s" | "m" | "l" | "xl";
export const TEXT_SIZE: Record<TextSize, number> = { s: 18, m: 24, l: 36, xl: 48 };

/** `pulse` is a timestamp; a new value replays the pulse animation. */
export type ShapeData = { kind: ShapeKind; label: string; color: BoardColor; fill: "semi" | "solid"; pulse: number; fadeIn: boolean };
export type TextData = { text: string; size: TextSize; color: BoardColor; align: "start" | "middle"; pulse: number };
export type SimulationData = {
  code: string;
  title: string;
  duration: number;
  space: boolean;
  parameter: string;
  min: number;
  max: number;
  value: number;
  paused: boolean;
  start: number;
  offset: number;
  speed: number;
  stages: string[];
  /** The stage the tutor is narrating, or null to loop on its own clock. */
  held: number | null;
};
/** `source` is the card's whole OpenUI Lang text; `title` is read from it when the node is written. */
export type UiData = { title: string; source: string; pulse: number };

type Sized = { width: number; height: number };
export type ShapeNode = Node<ShapeData, "shape"> & Sized;
export type TextNode = Node<TextData, "text"> & Sized;
export type SimulationNode = Node<SimulationData, "simulation"> & Sized;
export type UiNode = Node<UiData, "ui"> & Sized;
export type BoardNode = ShapeNode | TextNode | SimulationNode | UiNode;

export type ArrowData = { label: string; color: BoardColor; pulse: number };
export type ArrowEdge = Edge<ArrowData, "arrow">;

export const FLOW_DIRECTIONS = ["forward", "backward", "both"] as const;
export type FlowDirection = (typeof FLOW_DIRECTIONS)[number];
/** Signals along arrows. `path` limits them to arrows between consecutive ids in it; null animates every arrow. */
export type Playback = { direction: FlowDirection; paused: boolean; restart: number; path: string[] | null };

/** Who changed the board: the learner editing, a tutor tool, a load from the server, or selection and measurement. */
export type Source = "user" | "tool" | "restore" | "view";

export type BoardSnapshot = { version: 1; nodes: BoardNode[]; edges: ArrowEdge[] };
export type BoardState = { nodes: BoardNode[]; edges: ArrowEdge[]; playback: Playback };

/** Screen pixels of the board element, and how much of its bottom the composer dock covers. */
export type Screen = { w: number; h: number; bottom: number };

// Selection and measurement are view state: they re-render but are not edits worth saving.
const edits = (changes: Iterable<{ type: string }>) =>
  [...changes].some(({ type }) => type !== "select" && type !== "dimensions");

const reducedMotion = () => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/**
 * The whiteboard document. Tools and the canvas both write through it, synchronously, so a tool can
 * create a node and read its bounds in the same tick. React Flow renders `state` as controlled props.
 */
export class Board {
  state: BoardState = {
    nodes: [],
    edges: [],
    playback: { direction: "forward", paused: reducedMotion(), restart: 0, path: null },
  };
  disposed = false;
  /** Set by the canvas once React Flow is ready; null in tests and before mount. */
  flow: ReactFlowInstance<BoardNode, ArrowEdge> | null = null;
  screen: Screen = { w: 0, h: 0, bottom: 0 };
  private listeners = new Set<(source: Source) => void>();

  get nodes() {
    return this.state.nodes;
  }

  get edges() {
    return this.state.edges;
  }

  get playback() {
    return this.state.playback;
  }

  node(id: string): BoardNode | undefined {
    return this.state.nodes.find((node) => node.id === id);
  }

  edge(id: string): ArrowEdge | undefined {
    return this.state.edges.find((edge) => edge.id === id);
  }

  bounds(node: BoardNode): Rect {
    return { x: node.position.x, y: node.position.y, w: node.width, h: node.height };
  }

  /** Creates the node, or replaces the element (node or arrow) that already has its id. */
  put(node: BoardNode, source: Source = "tool") {
    const exists = this.state.nodes.some((other) => other.id === node.id);
    this.commit(
      {
        nodes: exists ? this.state.nodes.map((other) => (other.id === node.id ? node : other)) : [...this.state.nodes, node],
        edges: this.state.edges.filter((edge) => edge.id !== node.id),
      },
      source,
    );
  }

  /** Rewrites one node in place; a missing id is a no-op. */
  update(id: string, change: (node: BoardNode) => BoardNode, source: Source = "tool") {
    if (!this.node(id)) return;
    this.commit({ nodes: this.state.nodes.map((node) => (node.id === id ? change(node) : node)) }, source);
  }

  /** Creates the arrow, or replaces the element that already has its id. */
  putEdge(edge: ArrowEdge, source: Source = "tool") {
    const exists = this.state.edges.some((other) => other.id === edge.id);
    this.commit(
      {
        nodes: this.state.nodes.filter((node) => node.id !== edge.id),
        edges: exists ? this.state.edges.map((other) => (other.id === edge.id ? edge : other)) : [...this.state.edges, edge],
      },
      source,
    );
  }

  updateEdge(id: string, change: (edge: ArrowEdge) => ArrowEdge, source: Source = "tool") {
    if (!this.edge(id)) return;
    this.commit({ edges: this.state.edges.map((edge) => (edge.id === id ? change(edge) : edge)) }, source);
  }

  /** Removes nodes and arrows by id, and every arrow attached to a removed node. */
  remove(ids: Iterable<string>, source: Source = "tool") {
    const gone = new Set(ids);
    this.commit(
      {
        nodes: this.state.nodes.filter((node) => !gone.has(node.id)),
        edges: this.state.edges.filter((edge) => !gone.has(edge.id) && !gone.has(edge.source) && !gone.has(edge.target)),
      },
      source,
    );
  }

  clear(source: Source = "tool") {
    this.commit({ nodes: [], edges: [] }, source);
  }

  /** Applies React Flow's changesets from the learner's drags, resizes, selections and deletes. */
  applyNodeChanges(changes: NodeChangeset<BoardNode>) {
    this.commit({ nodes: changes.applyTo(this.state.nodes) }, edits(changes) ? "user" : "view");
  }

  applyEdgeChanges(changes: EdgeChangeset<ArrowEdge>) {
    this.commit({ edges: changes.applyTo(this.state.edges) }, edits(changes) ? "user" : "view");
  }

  setPlayback(patch: Partial<Playback>) {
    this.commit({ playback: { ...this.state.playback, ...patch } }, "tool");
  }

  snapshot(): BoardSnapshot {
    const clean = <T extends { selected?: boolean; dragging?: boolean }>(element: T) => {
      const copy = { ...element };
      delete copy.selected;
      delete copy.dragging;
      return copy;
    };
    return { version: 1, nodes: this.state.nodes.map(clean) as BoardNode[], edges: this.state.edges.map(clean) as ArrowEdge[] };
  }

  /** Replaces the document. Anything that is not a version 1 snapshot (e.g. an old tldraw board) loads as empty. */
  load(snapshot: unknown) {
    const valid =
      typeof snapshot === "object" &&
      snapshot !== null &&
      (snapshot as BoardSnapshot).version === 1 &&
      Array.isArray((snapshot as BoardSnapshot).nodes) &&
      Array.isArray((snapshot as BoardSnapshot).edges);
    const { nodes, edges } = valid ? (snapshot as BoardSnapshot) : { nodes: [], edges: [] };
    this.commit({ nodes, edges }, "restore");
  }

  /** Bound, so it can go straight to useSyncExternalStore with getState. */
  subscribe = (listener: (source: Source) => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getState = () => this.state;

  dispose() {
    this.disposed = true;
    this.flow = null;
    this.listeners.clear();
  }

  private commit(patch: Partial<BoardState>, source: Source) {
    if (this.disposed) return;
    this.state = { ...this.state, ...patch };
    for (const listener of [...this.listeners]) listener(source);
  }
}
