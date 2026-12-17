export type CanvasTone = 1 | 2 | 3 | 4 | 5 | "muted";

type CanvasElementBase = { id: string; tone?: CanvasTone };

export type CanvasElement =
  | (CanvasElementBase & { kind: "text"; x: number; y: number; text: string; small?: boolean })
  | (CanvasElementBase & {
      kind: "box" | "circle";
      x: number;
      y: number;
      w: number;
      h: number;
      label?: string;
      fill?: boolean;
    })
  | (CanvasElementBase & {
      kind: "icon";
      x: number;
      y: number;
      w: number;
      h: number;
      name: string;
      label?: string;
    })
  | (CanvasElementBase & {
      kind: "arrow";
      from: [number, number];
      to: [number, number];
      label?: string;
    });

export type CanvasOp =
  | { op: "add"; element: CanvasElement }
  | { op: "update"; id: string; patch: Partial<CanvasElement> }
  | { op: "remove"; id: string }
  | { op: "clear" };

export type CanvasObjective = { id: string; text: string; mastered: boolean };

export type CanvasPhase = "teach" | "check" | "reteach" | "mastery" | "done";

export type CanvasDoc = {
  version: number;
  elements: CanvasElement[];
  phase: CanvasPhase;
  objectives: CanvasObjective[];
  teaching_version?: number;
};

export type CanvasState = {
  version?: number;
  phase: CanvasPhase;
  objectives: CanvasObjective[];
  complete?: boolean;
};

export const BOARD_W = 900;
export const BOARD_H = 1000;
export const TEACHING_VERSION = 1;

export const emptyCanvas = (): CanvasDoc => ({
  version: 0,
  elements: [],
  phase: "teach",
  objectives: [],
});

/** Applies edit ops to a canvas, mirroring the server reducer. */
export function applyCanvasOps(doc: CanvasDoc, ops: CanvasOp[]): CanvasDoc {
  const elements = new Map(doc.elements.map((element) => [element.id, element]));
  for (const op of ops) {
    if (op.op === "add") elements.set(op.element.id, op.element);
    else if (op.op === "update") {
      const current = elements.get(op.id);
      if (current) elements.set(op.id, { ...current, ...op.patch, id: current.id, kind: current.kind } as CanvasElement);
    } else if (op.op === "remove") elements.delete(op.id);
    else if (op.op === "clear") elements.clear();
  }
  return { ...doc, elements: [...elements.values()] };
}

export function elementBox(element: CanvasElement): { x: number; y: number; w: number; h: number } {
  if (element.kind === "text") {
    const size = element.small ? 12 : 16;
    return { x: element.x, y: element.y - size, w: Math.max(24, element.text.length * size * 0.58), h: size * 1.4 };
  }
  if (element.kind === "arrow") {
    return {
      x: Math.min(element.from[0], element.to[0]),
      y: Math.min(element.from[1], element.to[1]),
      w: Math.max(1, Math.abs(element.to[0] - element.from[0])),
      h: Math.max(1, Math.abs(element.to[1] - element.from[1])),
    };
  }
  return { x: element.x, y: element.y, w: element.w, h: element.h };
}

export function moveElement(element: CanvasElement, dx: number, dy: number): Partial<CanvasElement> {
  const clamp = (value: number, max: number) => Math.max(0, Math.min(max, value));
  if (element.kind === "arrow") {
    return {
      from: [clamp(element.from[0] + dx, BOARD_W), clamp(element.from[1] + dy, BOARD_H)],
      to: [clamp(element.to[0] + dx, BOARD_W), clamp(element.to[1] + dy, BOARD_H)],
    };
  }
  return { x: clamp(element.x + dx, BOARD_W), y: clamp(element.y + dy, BOARD_H) };
}

export function newElementId(kind: CanvasElement["kind"], elements: CanvasElement[]): string {
  const taken = new Set(elements.map((element) => element.id));
  for (let n = elements.length + 1; ; n++) {
    const id = `${kind}-${n}`;
    if (!taken.has(id)) return id;
  }
}
