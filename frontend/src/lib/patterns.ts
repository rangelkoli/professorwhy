import { BOARD_H, BOARD_W } from "./board.ts";
import {
  ICON_NAMES,
  isBeatSimulation,
  isPatternScene,
  PATTERN_NAMES,
  type Beat,
  type BoardAction,
  type BoardScene,
  type PatternData,
  type PatternItem,
  type PatternName,
  type PatternScene,
  type PatternTreeItem,
  type Point,
  type Tone,
} from "./scene.ts";

const M = 24;
const TOP = 46;
const BOTTOM = 344;
const toneOf = (item: { tone?: Tone }, fallback: Tone = 1): Tone => item.tone ?? fallback;

type Entry = { id: string; actions: BoardAction[] };

type Layout = {
  entries: Entry[];
  order: string[];
  pointerFor?: (id: string) => Point;
  pointerLabelFor?: (id: string) => Point;
  endpoints?: Record<string, string[]>;
  edgeEndpoints?: Record<string, string[]>;
};

type LayoutFn = (data: PatternData, variant?: string) => Layout;

const textWidth = (text: string, size = 12) => text.length * size * 0.58;
const centeredText = (text: string, cx: number, y: number, size = 12) => cx - textWidth(text, size) / 2;
const fitLabel = (text: string, maxWidth: number, size = 12): string => {
  if (textWidth(text, size) <= maxWidth) return text;
  const maxChars = Math.max(1, Math.floor(maxWidth / (size * 0.58)));
  return maxChars <= 1 ? "…" : `${text.slice(0, maxChars - 1)}…`;
};

const formatValue = (value: number): string => {
  const abs = Math.abs(value);
  if (abs >= 10_000 || (abs > 0 && abs < 0.001)) {
    return value.toExponential(1).replace("e+", "e").replace("e-0", "e-");
  }
  return String(Number(value.toPrecision(3)));
};

const curveLabelAt = (from: Point, to: Point, bend: number): Point => {
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  const len = Math.hypot(dx, dy) || 1;
  const nx = dy / len;
  const ny = -dx / len;
  const mid: Point = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2];
  const ctrl: Point = [mid[0] + nx * bend, mid[1] + ny * bend];
  const t = 0.62;
  const q: Point = [
    (1 - t) * (1 - t) * from[0] + 2 * (1 - t) * t * ctrl[0] + t * t * to[0],
    (1 - t) * (1 - t) * from[1] + 2 * (1 - t) * t * ctrl[1] + t * t * to[1],
  ];
  const sign = bend >= 0 ? 1 : -1;
  return [q[0] + nx * sign * 12, q[1] + ny * sign * 12];
};

const straightLabelAt = (from: Point, to: Point, amount: number, t = 0.5): Point => {
  const p: Point = [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t];
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  const toward = (BOARD_W / 2 - p[0]) * nx + (BOARD_H / 2 - p[1]) * ny;
  const sign = toward >= 0 ? 1 : -1;
  return [p[0] + nx * sign * amount, p[1] + ny * sign * amount];
};

const STRUCTURAL: Partial<Record<PatternName, string[]>> = {
  compare: ["left:title", "right:title"],
  transform: ["before:title", "after:title"],
  plot: ["axes", "grid"],
  timeline: ["timeline:line"],
  quadrant: ["axes"],
};

const itemMark = (item: PatternItem, at: Point, w: number, h: number, fallback: Tone = 1): BoardAction[] => {
  const tone = toneOf(item, fallback);
  return [
    {
      op: "box",
      id: item.id,
      at,
      w,
      h,
      label: item.label,
      ...(item.note ? { note: item.note } : {}),
      ...(item.icon ? { icon: item.icon } : {}),
      tone,
    },
  ];
};

const centerOf = (at: Point, w: number, h: number): Point => [at[0] + w / 2, at[1] + h / 2];

const markBox = (_item: PatternItem, at: Point, w: number, h: number) => ({ at, w, h });

const boundaryPoint = (center: Point, w: number, h: number, toward: Point): Point => {
  const dx = toward[0] - center[0];
  const dy = toward[1] - center[1];
  if (Math.abs(dx) < 1e-6 && Math.abs(dy) < 1e-6) return center;
  const scale = Math.min((w / 2) / Math.abs(dx || 1e-6), (h / 2) / Math.abs(dy || 1e-6));
  return [center[0] + dx * scale, center[1] + dy * scale];
};

const edge = (
  from: { at: Point; w: number; h: number },
  to: { at: Point; w: number; h: number },
): { from: Point; to: Point } => {
  const a = centerOf(from.at, from.w, from.h);
  const b = centerOf(to.at, to.w, to.h);
  return {
    from: boundaryPoint(a, from.w, from.h, b),
    to: boundaryPoint(b, to.w, to.h, a),
  };
};

const flow: LayoutFn = (raw, variant = "horizontal") => {
  const { items } = raw as { items: PatternItem[] };
  const n = items.length;
  const entries: Entry[] = [];
  const positions: Point[] = [];
  const size = { w: 0, h: 54 };
  const midY = (TOP + BOTTOM) / 2;

  if (variant === "vertical") {
    size.w = 300;
    size.h = n <= 4 ? 48 : n === 5 ? 40 : 34;
    const gap = n <= 4 ? 24 : n === 5 ? 22 : 20;
    const total = n * size.h + (n - 1) * gap;
    const y0 = TOP + (BOTTOM - TOP - total) / 2;
    for (let i = 0; i < n; i++) positions.push([(BOARD_W - size.w) / 2, y0 + i * (size.h + gap)]);
  } else if (variant === "snake" || n > 4) {
    size.w = 140;
    size.h = 72;
    const gapX = 20;
    const x0 = (BOARD_W - (3 * size.w + 2 * gapX)) / 2;
    const shortRow = n === 5;
    const rowY = [TOP + 48, TOP + 48 + 128];
    for (let i = 0; i < n; i++) {
      const row = i < 3 ? 0 : 1;
      if (row === 0) {
        positions.push([x0 + i * (size.w + gapX), rowY[0]]);
      } else {
        const slot = 2 - (i - 3);
        const rowX = shortRow ? (BOARD_W - (2 * size.w + gapX)) / 2 : x0;
        positions.push([rowX + slot * (size.w + gapX), rowY[1]]);
      }
    }
  } else {
    size.w = n === 2 ? 190 : n === 3 ? 142 : 112;
    size.h = n === 2 ? 78 : n === 3 ? 72 : 64;
    const gap = n === 2 ? 40 : n === 3 ? 22 : 14;
    const total = n * size.w + (n - 1) * gap;
    const x0 = (BOARD_W - total) / 2;
    const y = midY - size.h / 2;
    for (let i = 0; i < n; i++) positions.push([x0 + i * (size.w + gap), y]);
  }

  const endpoints: Record<string, string[]> = {};
  items.forEach((item, i) => {
    const actions: BoardAction[] = [];
    if (i > 0) {
      endpoints[item.id] = [items[i - 1].id];
      const ends = edge(
        markBox(items[i - 1], positions[i - 1], size.w, size.h),
        markBox(item, positions[i], size.w, size.h),
      );
      actions.push({
        op: "arrow",
        from: ends.from,
        to: ends.to,
        tone: toneOf(item, 2),
        curve: false,
      });
    }
    actions.push(...itemMark(item, positions[i], size.w, size.h, 1));
    entries.push({ id: item.id, actions });
  });

  return { entries, order: items.map((item) => item.id), endpoints };
};

const compare: LayoutFn = (raw, variant = "split") => {
  const { left, right } = raw as {
    left: { title: string; items: PatternItem[] };
    right: { title: string; items: PatternItem[] };
  };
  const entries: Entry[] = [];
  const order: string[] = [];
  const table = variant === "table";
  const panel = {
    w: 216,
    titleY: table ? 52 : 50,
    titleH: table ? 40 : 44,
    itemH: table ? 38 : 46,
    gap: table ? 14 : 12,
  };
  const panels = [
    { key: "left", side: left, x: 24, tone: 1 as Tone },
    { key: "right", side: right, x: 280, tone: 2 as Tone },
  ];
  const regionTop = 110;
  const regionBottom = BOTTOM - 8;

  for (const panelSide of panels) {
    const titleActions: BoardAction[] = [
      { op: "box", id: `${panelSide.key}:title`, at: [panelSide.x, panel.titleY], w: panel.w, h: panel.titleH, label: panelSide.side.title, tone: panelSide.tone },
    ];
    if (panelSide.key === "left") {
      titleActions.push({
        op: "stroke",
        points: [[260, TOP + 2], [260, BOTTOM - 6]],
        tone: "muted",
      });
      if (table) {
        titleActions.push({ op: "stroke", points: [[24, 100], [496, 100]], tone: "muted" });
      }
    }
    entries.push({ id: `${panelSide.key}:title`, actions: titleActions });
    order.push(`${panelSide.key}:title`);
  }

  const maxItems = Math.max(left.items.length, right.items.length);
  const h = maxItems <= 2 && !table ? 56 : panel.itemH;
  const gap = maxItems <= 2 && !table ? 16 : panel.gap;
  const total = maxItems * h + Math.max(0, maxItems - 1) * gap;
  const itemY = regionTop + Math.max(0, (regionBottom - regionTop - total) / 2);
  const step = h + gap;

  for (let i = 0; i < maxItems; i++) {
    for (const panelSide of panels) {
      const item = panelSide.side.items[i];
      if (!item) continue;
      const at: Point = [panelSide.x, itemY + i * step];
      const actions = itemMark(item, at, panel.w, h, panelSide.tone);
      if (table && (panelSide.key === "left" || !left.items[i])) {
        actions.push({
          op: "stroke",
          points: [[24, at[1] + h + 7], [496, at[1] + h + 7]],
          tone: "muted",
        });
      }
      entries.push({ id: item.id, actions });
      order.push(item.id);
    }
  }

  return { entries, order };
};

const cycle: LayoutFn = (raw, variant = "ring") => {
  const { items } = raw as { items: PatternItem[] };
  const n = items.length;
  const loop = variant === "loop" && n <= 4;
  const w = loop ? (n <= 3 ? 130 : 106) : n <= 4 ? 128 : 106;
  const h = loop ? 56 : n <= 4 ? 56 : 46;
  const cx = BOARD_W / 2;
  const cy = (TOP + BOTTOM) / 2;
  const rx = 160;
  const ry = 110;
  const positions: Point[] = loop
    ? items.map((_, i) => {
        const gap = n <= 3 ? 30 : 18;
        const total = n * w + (n - 1) * gap;
        return [(BOARD_W - total) / 2 + i * (w + gap), TOP + 82];
      })
    : items.map((_, i) => {
        const angle = -Math.PI / 2 + (i * 2 * Math.PI) / n;
        return [cx + rx * Math.cos(angle) - w / 2, cy + ry * Math.sin(angle) - h / 2];
      });
  const endpoints: Record<string, string[]> = {};
  const entries: Entry[] = items.map((item, i) => {
    const actions: BoardAction[] = [];
    if (i > 0) {
      endpoints[item.id] = [items[i - 1].id];
      const ends = edge(
        markBox(items[i - 1], positions[i - 1], w, h),
        markBox(item, positions[i], w, h),
      );
      actions.push({
        op: "arrow",
        from: ends.from,
        to: ends.to,
        tone: toneOf(item, 2),
        curve: !loop,
      });
    }
    actions.push(...itemMark(item, positions[i], w, h, 2));
    if (i === n - 1) {
      if (loop) {
        const lastCx = positions[i][0] + w / 2;
        const firstCx = positions[0][0] + w / 2;
        const bottom = positions[i][1] + h;
        actions.push({
          op: "arrow",
          from: [lastCx, bottom],
          to: [firstCx, bottom],
          tone: toneOf(items[0], 2),
          curve: true,
          bend: 36,
          label: "repeat",
          labelAt: [(lastCx + firstCx) / 2, bottom + 48],
        });
      } else {
        const ends = edge(
          markBox(item, positions[i], w, h),
          markBox(items[0], positions[0], w, h),
        );
        actions.push({
          op: "arrow",
          from: ends.from,
          to: ends.to,
          tone: toneOf(items[0], 2),
          curve: true,
        });
      }
    }
    return { id: item.id, actions };
  });
  return { entries, order: items.map((item) => item.id), endpoints };
};

const trace: LayoutFn = (raw, variant = "array") => {
  const { items, pointerLabel } = raw as { items: PatternItem[]; pointerLabel?: string };
  const n = items.length;
  const cells: { at: Point; w: number; h: number }[] = [];

  if (variant === "stack") {
    const w = 120;
    const gap = 6;
    const h = Math.min(42, (BOTTOM - TOP - (n - 1) * gap) / n);
    const total = n * h + (n - 1) * gap;
    const y0 = TOP + (BOTTOM - TOP - total) / 2;
    const x = (BOARD_W - w) / 2;
    for (let i = 0; i < n; i++) cells.push({ at: [x, y0 + i * (h + gap)], w, h });
  } else if (variant === "matrix") {
    const cols = Math.ceil(Math.sqrt(n));
    const rows = Math.ceil(n / cols);
    const w = 72;
    const h = 52;
    const gapX = 12;
    const gapY = 28;
    const x0 = (BOARD_W - (cols * w + (cols - 1) * gapX)) / 2;
    const y0 = TOP + (BOTTOM - TOP - (rows * h + (rows - 1) * gapY)) / 2;
    for (let i = 0; i < n; i++) {
      const col = i % cols;
      const row = Math.floor(i / cols);
      cells.push({ at: [x0 + col * (w + gapX), y0 + row * (h + gapY)], w, h });
    }
  } else {
    const gap = 8;
    const w = Math.min(66, (BOARD_W - 2 * M - (n - 1) * gap) / n);
    const h = 68;
    const total = n * w + (n - 1) * gap;
    const x0 = (BOARD_W - total) / 2;
    const y = 196;
    for (let i = 0; i < n; i++) cells.push({ at: [x0 + i * (w + gap), y], w, h });
  }

  const pointerAt = (i: number): Point => {
    const cell = cells[Math.max(0, Math.min(n - 1, i))];
    if (variant === "stack") return [cell.at[0] + cell.w + 24, cell.at[1] + cell.h / 2];
    if (variant === "matrix") return [cell.at[0] + cell.w / 2, cell.at[1] - 16];
    return [cell.at[0] + cell.w / 2, cell.at[1] - 26];
  };

  const pointerLabelAt = (i: number): Point => {
    const pointer = pointerAt(i);
    const width = textWidth(pointerLabel ?? "", 12);
    if (variant === "stack") return [pointer[0] + 14, pointer[1] - 6];
    if (variant === "matrix") return [pointer[0] - width / 2, pointer[1] - 24];
    return [pointer[0] - width / 2, pointer[1] - 21];
  };

  const pointerActions: BoardAction[] = [
    { op: "circle", id: "pointer", at: pointerAt(0), r: 7, tone: 3 },
  ];
  if (pointerLabel) {
    pointerActions.push({
      op: "text",
      id: "pointer:label",
      text: pointerLabel,
      at: pointerLabelAt(0),
      small: true,
      tone: 3,
    });
  }

  const entries: Entry[] = [{ id: "pointer", actions: pointerActions }];
  items.forEach((item, i) => {
    const cell = cells[i];
    const actions = itemMark(item, cell.at, cell.w, cell.h, 1);
    if (variant !== "stack") {
      const indexText = String(i);
      actions.push({
        op: "text",
        text: indexText,
        at: [cell.at[0] + cell.w / 2 - textWidth(indexText, 12) / 2, cell.at[1] + cell.h + 8],
        small: true,
        tone: "muted",
      });
    }
    entries.push({ id: item.id, actions });
  });

  return {
    entries,
    order: ["pointer", ...items.map((item) => item.id)],
    pointerFor: (id) => pointerAt(items.findIndex((item) => item.id === id)),
    pointerLabelFor: (id) => pointerLabelAt(items.findIndex((item) => item.id === id)),
  };
};

const transform: LayoutFn = (raw, variant = "side") => {
  const { before, after, label } = raw as {
    before: { title?: string; items: PatternItem[] };
    after: { title?: string; items: PatternItem[] };
    label?: string;
  };
  const entries: Entry[] = [];
  const order: string[] = [];

  if (variant === "stacked") {
    const colW = 230;
    const colX = [24, 266];
    const boxH = 36;
    const titleH = 28;
    const panel = (key: "before" | "after", side: { title?: string; items: PatternItem[] }, y: number, tone: Tone) => {
      const title = side.title ?? (key === "before" ? "Before" : "After");
      entries.push({
        id: `${key}:title`,
        actions: [{ op: "box", at: [24, y], w: 472, h: titleH, label: title, tone }],
      });
      order.push(`${key}:title`);
      side.items.forEach((item, i) => {
        const single = side.items.length === 1;
        const col = single ? -1 : i % 2;
        const row = single ? 0 : Math.floor(i / 2);
        const x = single ? BOARD_W / 2 - colW / 2 : colX[col];
        entries.push({
          id: item.id,
          actions: itemMark(item, [x, y + titleH + 8 + row * (boxH + 6)], colW, boxH, tone),
        });
        order.push(item.id);
      });
    };
    panel("before", before, 48, 1);
    entries.push({
      id: "transform:arrow",
      actions: [
        {
          op: "arrow",
          from: [260, 166],
          to: [260, 202],
          tone: 2,
          label: label ? fitLabel(label, 72, 11) : undefined,
          labelAt: [318, 184],
        },
      ],
    });
    order.push("transform:arrow");
    panel("after", after, 208, 3);
    return { entries, order };
  }

  const panels = [
    { key: "before", side: before, x: 20, tone: 1 as Tone },
    { key: "after", side: after, x: 308, tone: 3 as Tone },
  ];
  const w = 192;
  const titleH = 44;
  const titleY = 50;
  const regionTop = 112;
  const regionBottom = BOTTOM - 6;

  for (const panel of panels) {
    const title = panel.side.title ?? (panel.key === "before" ? "Before" : "After");
    entries.push({
      id: `${panel.key}:title`,
      actions: [{ op: "box", at: [panel.x, titleY], w, h: titleH, label: title, tone: panel.tone }],
    });
    order.push(`${panel.key}:title`);
    const count = panel.side.items.length;
    const h = count <= 2 ? 56 : 46;
    const gap = count <= 2 ? 16 : 12;
    const total = count * h + Math.max(0, count - 1) * gap;
    const y0 = regionTop + Math.max(0, (regionBottom - regionTop - total) / 2);
    panel.side.items.forEach((item, i) => {
      entries.push({
        id: item.id,
        actions: itemMark(item, [panel.x, y0 + i * (h + gap)], w, h, panel.tone),
      });
      order.push(item.id);
    });
    if (panel.key === "before") {
      entries.push({
        id: "transform:arrow",
        actions: [
          {
            op: "arrow",
            from: [218, 194],
            to: [302, 194],
            tone: 2,
            label: label ? fitLabel(label, 80, 11) : undefined,
            labelAt: [260, 168],
          },
        ],
      });
      order.push("transform:arrow");
    }
  }

  return { entries, order };
};

const cause: LayoutFn = (raw, variant = "chain") => {
  const { trigger, mechanism, effect } = raw as {
    trigger: PatternItem;
    mechanism: PatternItem[];
    effect: PatternItem;
  };
  const entries: Entry[] = [];
  const order: string[] = [];
  const midY = (TOP + BOTTOM) / 2;
  const fan = variant === "fan";
  const m = mechanism.length;
  let triggerBox: { at: Point; w: number; h: number };
  let effectBox: { at: Point; w: number; h: number };
  let mech: { item: PatternItem; at: Point; w: number; h: number }[];

  if (fan) {
    triggerBox = { at: [20, midY - 38], w: 126, h: 76 };
    effectBox = { at: [374, midY - 38], w: 126, h: 76 };
    const mw = 128;
    const mh = m >= 3 ? 56 : 64;
    const mgap = m >= 3 ? 18 : 24;
    const total = m * mh + Math.max(0, m - 1) * mgap;
    const y0 = midY - total / 2;
    mech = mechanism.map((item, i) => ({
      item,
      at: [196, y0 + i * (mh + mgap)] as Point,
      w: mw,
      h: mh,
    }));
  } else {
    const tw = m >= 3 ? 94 : m === 2 ? 104 : 112;
    const mw = m >= 3 ? 80 : m === 2 ? 98 : 112;
    const ew = m >= 3 ? 102 : m === 2 ? 114 : 124;
    const gap = m >= 3 ? 12 : m === 2 ? 22 : 30;
    const h = m >= 3 ? 60 : 68;
    const total = tw + m * mw + ew + (m + 1) * gap;
    let x = (BOARD_W - total) / 2;
    const y = midY - h / 2;
    triggerBox = { at: [x, y], w: tw, h };
    x += tw + gap;
    mech = mechanism.map((item) => {
      const slot = { item, at: [x, y] as Point, w: mw, h };
      x += mw + gap;
      return slot;
    });
    effectBox = { at: [x, y], w: ew, h };
  }

  const endpoints: Record<string, string[]> = {};
  entries.push({ id: trigger.id, actions: itemMark(trigger, triggerBox.at, triggerBox.w, triggerBox.h, 1) });
  order.push(trigger.id);

  if (fan) {
    for (const slot of mech) {
      endpoints[slot.item.id] = [trigger.id];
      const ends = edge(
        markBox(trigger, triggerBox.at, triggerBox.w, triggerBox.h),
        markBox(slot.item, slot.at, slot.w, slot.h),
      );
      entries.push({
        id: slot.item.id,
        actions: [
          { op: "arrow", from: ends.from, to: ends.to, tone: toneOf(slot.item, 2), curve: false },
          ...itemMark(slot.item, slot.at, slot.w, slot.h, 2),
        ],
      });
      order.push(slot.item.id);
    }
    const effectActions: BoardAction[] = [];
    const sources = mech.length ? mech : [{ item: trigger, ...triggerBox }];
    endpoints[effect.id] = mech.length ? mech.map((slot) => slot.item.id) : [trigger.id];
    for (const source of sources) {
      const ends = edge(
        markBox(source.item, source.at, source.w, source.h),
        markBox(effect, effectBox.at, effectBox.w, effectBox.h),
      );
      effectActions.push({ op: "arrow", from: ends.from, to: ends.to, tone: toneOf(effect, 4), curve: false });
    }
    effectActions.push(...itemMark(effect, effectBox.at, effectBox.w, effectBox.h, 4));
    entries.push({ id: effect.id, actions: effectActions });
    order.push(effect.id);
    return { entries, order, endpoints };
  }

  let prev: { item: PatternItem; at: Point; w: number; h: number } = { item: trigger, ...triggerBox };
  mech.forEach((slot) => {
    endpoints[slot.item.id] = [prev.item.id];
    const ends = edge(
      markBox(prev.item, prev.at, prev.w, prev.h),
      markBox(slot.item, slot.at, slot.w, slot.h),
    );
    entries.push({
      id: slot.item.id,
      actions: [
        { op: "arrow", from: ends.from, to: ends.to, tone: toneOf(slot.item, 2), curve: false },
        ...itemMark(slot.item, slot.at, slot.w, slot.h, 2),
      ],
    });
    order.push(slot.item.id);
    prev = slot;
  });

  const ends = edge(
    markBox(prev.item, prev.at, prev.w, prev.h),
    markBox(effect, effectBox.at, effectBox.w, effectBox.h),
  );
  endpoints[effect.id] = [prev.item.id];
  entries.push({
    id: effect.id,
    actions: [
      { op: "arrow", from: ends.from, to: ends.to, tone: toneOf(effect, 4), curve: false },
      ...itemMark(effect, effectBox.at, effectBox.w, effectBox.h, 4),
    ],
  });
  order.push(effect.id);

  return { entries, order, endpoints };
};

const plot: LayoutFn = (raw, variant) => {
  const {
    kind: rawKind = "bars",
    values,
    yLabel,
    threshold,
    thresholdLabel,
  } = raw as {
    kind?: "bars" | "line";
    values: { label: string; value: number }[];
    yLabel?: string;
    threshold?: number;
    thresholdLabel?: string;
  };
  const kind = variant === "line" ? "line" : variant === "bars" ? "bars" : rawKind;

  if (variant === "horizontalBars") {
    const left = 112;
    const right = 490;
    const top = 64;
    const bottom = 316;
    const room = right - left - 60;
    const max = Math.max(1e-9, ...values.map((v) => Math.max(0, v.value)), threshold ?? 0);
    const slot = (bottom - top) / values.length;
    const axes: BoardAction[] = [
      { op: "stroke", points: [[left, top], [left, bottom]], tone: "muted" },
      { op: "stroke", points: [[left, bottom], [right, bottom]], tone: "muted" },
    ];
    if (yLabel) {
      axes.push({ op: "text", text: fitLabel(yLabel, 170, 12), at: [left, 46], small: true, tone: "muted" });
    }
    if (threshold !== undefined) {
      const x = left + (Math.max(0, threshold) / max) * room;
      axes.push({ op: "stroke", points: [[x, top], [x, bottom]], tone: 5 });
      if (thresholdLabel) {
        const fitted = fitLabel(thresholdLabel, 120, 12);
        axes.push({
          op: "text",
          text: fitted,
          at: [right - textWidth(fitted, 12) - 4, 46],
          small: true,
          tone: 5,
        });
      }
    }
    const grid: BoardAction[] = [0.25, 0.5, 0.75].map((frac) => ({
      op: "stroke" as const,
      points: [[left + room * frac, top], [left + room * frac, bottom]] as Point[],
      tone: "muted" as const,
    }));
    const entries: Entry[] = [
      { id: "axes", actions: axes },
      { id: "grid", actions: grid },
    ];
    const order = ["axes", "grid"];
    values.forEach((v, i) => {
      const cy = top + slot * (i + 0.5);
      const barH = Math.min(34, slot * 0.62);
      const len = Math.max(2, (Math.max(0, v.value) / max) * room);
      const fitted = fitLabel(v.label, 96, 12);
      const labelW = textWidth(fitted, 12);
      entries.push({
        id: `v${i}`,
        actions: [
          { op: "box", at: [left, cy - barH / 2], w: len, h: barH, tone: 1 },
          { op: "text", text: fitted, at: [Math.max(4, left - labelW - 10), cy - 8], small: true, tone: "muted" },
          { op: "text", text: formatValue(v.value), at: [Math.min(right - 12, left + len + 8), cy - 8], small: true },
        ],
      });
      order.push(`v${i}`);
    });
    return { entries, order };
  }

  const left = 64;
  const right = 492;
  const top = 74;
  const base = 306;
  const room = base - top - 18;
  const max = Math.max(1e-9, ...values.map((v) => Math.max(0, v.value)), threshold ?? 0);
  const slot = (right - left) / values.length;

  const axes: BoardAction[] = [
    { op: "stroke", points: [[left, base], [right, base]], tone: "muted" },
    { op: "stroke", points: [[left, top], [left, base]], tone: "muted" },
  ];
  if (yLabel) axes.push({ op: "text", text: fitLabel(yLabel, 170, 12), at: [left, 48], small: true, tone: "muted" });
  if (threshold !== undefined) {
    const y = base - (Math.max(0, threshold) / max) * room;
    axes.push({ op: "stroke", points: [[left, y], [right, y]], tone: 5 });
    if (thresholdLabel) {
      const fitted = fitLabel(thresholdLabel, 120, 12);
      axes.push({
        op: "text",
        text: fitted,
        at: [left + 6, Math.max(46, y - 16)],
        small: true,
        tone: 5,
      });
    }
  }
  const grid: BoardAction[] = [0.25, 0.5, 0.75].map((frac) => ({
    op: "stroke" as const,
    points: [[left, base - room * frac], [right, base - room * frac]] as Point[],
    tone: "muted" as const,
  }));

  const entries: Entry[] = [
    { id: "axes", actions: axes },
    { id: "grid", actions: grid },
  ];
  const order = ["axes", "grid"];
  const points = values.map((v, i) => [
    left + slot * (i + 0.5),
    base - (Math.max(0, v.value) / max) * room,
  ] as Point);

  if (kind === "bars") {
    const barW = Math.min(52, slot * 0.6);
    const thresholdY = threshold === undefined ? null : base - (Math.max(0, threshold) / max) * room;
    values.forEach((v, i) => {
      const [cx, y] = points[i];
      const h = Math.max(2, base - y);
      const valueText = formatValue(v.value);
      const label = fitLabel(v.label, slot - 6, 12);
      let valueY = Math.max(46, base - h - 18);
      if (thresholdY !== null && valueY < thresholdY && valueY + 16 > thresholdY) {
        valueY = Math.max(46, thresholdY - 18);
      }
      entries.push({
        id: `v${i}`,
        actions: [
          { op: "box", at: [cx - barW / 2, base - h], w: barW, h, tone: 1 },
          { op: "text", text: valueText, at: [centeredText(valueText, cx, 12), valueY], small: true },
          { op: "text", text: label, at: [centeredText(label, cx, 12), base + 10], small: true, tone: "muted" },
        ],
      });
      order.push(`v${i}`);
    });
  } else {
    values.forEach((v, i) => {
      const [cx, y] = points[i];
      const actions: BoardAction[] = [];
      if (i > 0) {
        actions.push({ op: "stroke", points: [points[i - 1], [cx, y]], tone: 1 });
      }
      actions.push({ op: "circle", at: [cx, y], r: 5, tone: 1 });
      actions.push({ op: "text", text: formatValue(v.value), at: [centeredText(formatValue(v.value), cx, 12), Math.max(46, y - 18)], small: true });
      const label = fitLabel(v.label, slot - 6, 12);
      actions.push({ op: "text", text: label, at: [centeredText(label, cx, 12), base + 10], small: true, tone: "muted" });
      entries.push({ id: `v${i}`, actions });
      order.push(`v${i}`);
    });
  }

  return { entries, order };
};

const hierarchy: LayoutFn = (raw, variant = "tree") => {
  const { root } = raw as { root: PatternTreeItem };
  const levels: PatternTreeItem[][] = [];
  const walk = (node: PatternTreeItem, level: number) => {
    (levels[level] ??= []).push(node);
    for (const child of node.children ?? []) walk(child, level + 1);
  };
  walk(root, 0);

  const entries: Entry[] = [];
  const order: string[] = [];
  const columns = variant === "columns";
  const levelCount = Math.max(1, levels.length);
  const contentH = BOTTOM - TOP;
  const h = columns ? 46 : levelCount <= 2 ? 56 : levelCount === 3 ? 52 : 46;
  const yPitch = (contentH - h) / Math.max(1, levelCount - 1);
  const yFor = (level: number) => TOP + level * yPitch;
  const colW = 116;
  const columnStep = (BOARD_W - 2 * M - colW) / Math.max(1, levelCount - 1);

  const placed = new Map<string, { at: Point; w: number }>();
  levels.forEach((nodes, level) => {
    if (columns) {
      const pitch = Math.min(54, (contentH - h) / Math.max(1, nodes.length - 1));
      const total = (nodes.length - 1) * pitch + h;
      const y0 = TOP + (contentH - total) / 2;
      const x = M + level * columnStep;
      nodes.forEach((node, i) => placed.set(node.id, { at: [x, y0 + i * pitch], w: colW }));
      return;
    }
    const gap = 14;
    const cap = level === 0 ? 132 : 128;
    const w = Math.max(44, Math.min(cap, (BOARD_W - 2 * M - (nodes.length - 1) * gap) / nodes.length));
    const total = nodes.length * w + (nodes.length - 1) * gap;
    const x0 = (BOARD_W - total) / 2;
    nodes.forEach((node, i) => placed.set(node.id, { at: [x0 + i * (w + gap), yFor(level)], w }));
  });

  const endpoints: Record<string, string[]> = {};
  const visit = (node: PatternTreeItem, parent?: PatternTreeItem) => {
    const slot = placed.get(node.id)!;
    const actions: BoardAction[] = [];
    if (parent) endpoints[node.id] = [parent.id];
    if (parent) {
      const parentSlot = placed.get(parent.id)!;
      if (columns) {
        actions.push({
          op: "arrow",
          from: [parentSlot.at[0] + parentSlot.w, parentSlot.at[1] + h / 2],
          to: [slot.at[0], slot.at[1] + h / 2],
          tone: toneOf(node, 2),
          curve: false,
        });
      } else {
        const ends = edge(
          markBox(parent, parentSlot.at, parentSlot.w, h),
          markBox(node, slot.at, slot.w, h),
        );
        actions.push({
          op: "arrow",
          from: ends.from,
          to: ends.to,
          tone: toneOf(node, 2),
          curve: false,
        });
      }
    }
    actions.push(...itemMark(node, slot.at, slot.w, h, 1));
    entries.push({ id: node.id, actions });
    order.push(node.id);
    for (const child of node.children ?? []) visit(child, node);
  };
  visit(root);

  return { entries, order, endpoints };
};

const timeline: LayoutFn = (raw, variant = "horizontal") => {
  const { events } = raw as { events: PatternItem[] };
  const n = events.length;
  const vertical = variant === "vertical";
  const midY = (TOP + BOTTOM) / 2;
  const line: BoardAction[] = vertical
    ? [{ op: "stroke", points: [[96, TOP + 2], [96, BOTTOM - 8]], tone: "muted", arrow: true }]
    : [{ op: "stroke", points: [[40, midY], [480, midY]], tone: "muted", arrow: true }];
  const entries: Entry[] = [{ id: "timeline:line", actions: line }];
  const order = ["timeline:line"];

  if (vertical) {
    const h = n <= 3 ? 56 : n === 4 ? 52 : n === 5 ? 46 : 42;
    const x = 132;
    const w = 340;
    const top = TOP + h / 2 + 2;
    const bottom = BOTTOM - h / 2 - 8;
    events.forEach((event, i) => {
      const cy = top + (i * (bottom - top)) / Math.max(1, n - 1);
      const tone = toneOf(event, 2);
      const actions: BoardAction[] = [
        { op: "stroke", points: [[96, cy], [x, cy]], tone: "muted" },
        { op: "circle", at: [96, cy], r: 8, tone },
        ...itemMark(event, [x, cy - h / 2], w, h, tone),
      ];
      entries.push({ id: event.id, actions });
      order.push(event.id);
    });
    return { entries, order };
  }

  const w = n === 2 ? 170 : n === 3 ? 128 : n === 4 ? 100 : n === 5 ? 76 : 64;
  const h = n <= 3 ? 56 : n === 4 ? 52 : n === 5 ? 46 : 42;
  const gap = n === 2 ? 40 : n === 3 ? 20 : n === 4 ? 18 : n === 5 ? 14 : 10;
  const total = n * w + (n - 1) * gap;
  const x0 = (BOARD_W - total) / 2;
  const stem = 18;

  events.forEach((event, i) => {
    const x = x0 + w / 2 + i * (w + gap);
    const tone = toneOf(event, 2);
    const above = i % 2 === 0;
    const boxY = above ? midY - stem - h : midY + stem;
    const actions: BoardAction[] = [
      { op: "stroke", points: [[x, above ? boxY + h : boxY], [x, midY]], tone: "muted" },
      { op: "circle", at: [x, midY], r: 8, tone },
      ...itemMark(event, [x - w / 2, boxY], w, h, tone),
    ];
    entries.push({ id: event.id, actions });
    order.push(event.id);
  });

  return { entries, order };
};

const build: LayoutFn = (raw, variant = "stack") => {
  const { layers } = raw as { layers: PatternItem[] };
  const n = layers.length;
  const h = n >= 5 ? 46 : 52;
  const gap = n >= 5 ? 10 : 14;
  const total = n * h + (n - 1) * gap;
  const y0 = TOP + (BOTTOM - TOP - total) / 2;
  const pyramid = variant === "pyramid";
  const entries: Entry[] = layers.map((layer, i) => {
    const w = pyramid ? 170 + (n - 1 - i) * 50 : 300 - i * 22;
    const y = y0 + (n - 1 - i) * (h + gap);
    return {
      id: layer.id,
      actions: itemMark(layer, [(BOARD_W - w) / 2, y], w, h, ((i % 5) + 1) as Tone),
    };
  });
  return { entries, order: layers.map((layer) => layer.id) };
};

const state: LayoutFn = (raw) => {
  const { states, transitions } = raw as {
    states: PatternItem[];
    transitions: { id: string; from: string; to: string; label?: string }[];
  };
  const n = states.length;
  const two = n === 2;
  const w = two ? 150 : 120;
  const h = two ? 64 : 52;
  const cx = BOARD_W / 2;
  const cy = (TOP + BOTTOM) / 2;
  const positions: Point[] = two
    ? [
        [44, cy - h / 2],
        [326, cy - h / 2],
      ]
    : states.map((_, i) => {
        const angle = -Math.PI / 2 + (i * 2 * Math.PI) / n;
        return [cx + 160 * Math.cos(angle) - w / 2, cy + 112 * Math.sin(angle) - h / 2];
      });
  const entries: Entry[] = states.map((item, i) => ({
    id: item.id,
    actions: itemMark(item, positions[i], w, h, ((i % 5) + 1) as Tone),
  }));
  const order = states.map((item) => item.id);
  const indexOf = (id: string) => states.findIndex((s) => s.id === id);

  const endpoints: Record<string, string[]> = {};
  for (const transition of transitions) {
    endpoints[transition.id] = [transition.from, transition.to];
    const fi = indexOf(transition.from);
    const ti = indexOf(transition.to);
    if (fi < 0 || ti < 0) continue;
    const fromPos = positions[fi];
    const toPos = positions[ti];
    const tone = toneOf(states[fi], 2);
    const actions: BoardAction[] = [];
    if (transition.from === transition.to) {
      const center = centerOf(fromPos, w, h);
      const preferBelow = center[1] > BOARD_H / 2;
      const topEdge = fromPos[1];
      const bottomEdge = fromPos[1] + h;
      const canAbove = topEdge - 34 >= TOP;
      const below = preferBelow || !canAbove;
      const edgeY = below ? bottomEdge : topEdge;
      const archY = below ? Math.min(BOTTOM - 8, edgeY + 32) : edgeY - 32;
      actions.push({
        op: "stroke",
        points: [
          [center[0] - 20, edgeY],
          [center[0] - 32, archY],
          [center[0] + 32, archY],
          [center[0] + 20, edgeY],
        ],
        arrow: true,
        tone,
      });
      if (transition.label) {
        const label = fitLabel(transition.label, 110, 11);
        actions.push({
          op: "text",
          text: label,
          at: [
            centeredText(label, center[0], 12),
            below ? Math.min(BOARD_H - 12, archY + 14) : Math.max(TOP, archY - 14),
          ],
          small: true,
          tone: "muted",
        });
      }
    } else {
      const ends = edge(
        markBox(states[fi], fromPos, w, h),
        markBox(states[ti], toPos, w, h),
      );
      const hasReverse = transitions.some(
        (other) => other.from === transition.to && other.to === transition.from,
      );
      const curved = hasReverse;
      const bend = hasReverse ? 34 : undefined;
      const arrowLen = Math.hypot(ends.to[0] - ends.from[0], ends.to[1] - ends.from[1]);
      const ringDistance = Math.min(Math.abs(fi - ti), n - Math.abs(fi - ti));
      actions.push({
        op: "arrow",
        from: ends.from,
        to: ends.to,
        tone,
        curve: curved,
        ...(bend !== undefined ? { bend } : {}),
        ...(transition.label
          ? {
              label: fitLabel(
                transition.label,
                curved ? Math.max(14, Math.min(110, arrowLen - 8)) : Math.max(14, arrowLen - 8),
                11,
              ),
              ...(curved
                ? { labelAt: curveLabelAt(ends.from, ends.to, bend ?? 34) }
                : n >= 3
                  ? { labelAt: straightLabelAt(ends.from, ends.to, 8, ringDistance > 1 ? 0.3 : 0.5) }
                  : {}),
            }
          : {}),
      });
    }
    entries.push({ id: transition.id, actions });
    order.push(transition.id);
  }

  return { entries, order, endpoints, edgeEndpoints: endpoints };
};

const network: LayoutFn = (raw) => {
  const { nodes, edges } = raw as {
    nodes: PatternItem[];
    edges: { id: string; from: string; to: string; label?: string }[];
  };
  const n = nodes.length;
  const w = n === 2 ? 140 : n >= 6 ? 100 : 114;
  const h = n === 2 ? 56 : n >= 6 ? 44 : 50;
  const cx = BOARD_W / 2;
  const cy = (TOP + BOTTOM) / 2;
  const rx = n >= 6 ? 166 : 158;
  const ry = n >= 6 ? 112 : 108;
  const positions: Point[] =
    n === 2
      ? [
          [40, cy - h / 2],
          [340, cy - h / 2],
        ]
      : nodes.map((_, i) => {
          const angle = -Math.PI / 2 + (i * 2 * Math.PI) / n;
          return [cx + rx * Math.cos(angle) - w / 2, cy + ry * Math.sin(angle) - h / 2];
        });
  const entries: Entry[] = nodes.map((item, i) => ({
    id: item.id,
    actions: itemMark(item, positions[i], w, h, ((i % 5) + 1) as Tone),
  }));
  const order = nodes.map((item) => item.id);
  const indexOf = (id: string) => nodes.findIndex((node) => node.id === id);

  const endpoints: Record<string, string[]> = {};
  for (const link of edges) {
    endpoints[link.id] = [link.from, link.to];
    const fi = indexOf(link.from);
    const ti = indexOf(link.to);
    if (fi < 0 || ti < 0 || fi === ti) continue;
    const ends = edge(
      markBox(nodes[fi], positions[fi], w, h),
      markBox(nodes[ti], positions[ti], w, h),
    );
    const distance = Math.min(Math.abs(fi - ti), n - Math.abs(fi - ti));
    const reverse = edges.some((other) => other.from === link.to && other.to === link.from);
    const mid: Point = [(ends.from[0] + ends.to[0]) / 2, (ends.from[1] + ends.to[1]) / 2];
    let bend: number | undefined;
    if (reverse) {
      bend = 32;
    } else if (distance > 1) {
      const dx = ends.to[0] - ends.from[0];
      const dy = ends.to[1] - ends.from[1];
      const len = Math.hypot(dx, dy) || 1;
      const nx = dy / len;
      const ny = -dx / len;
      const toward = (BOARD_W / 2 - mid[0]) * nx + (BOARD_H / 2 - mid[1]) * ny;
      bend = toward >= 0 ? 32 : -32;
    }
    const curved = distance > 1 || reverse;
    const arrowLen = Math.hypot(ends.to[0] - ends.from[0], ends.to[1] - ends.from[1]);
    entries.push({
      id: link.id,
      actions: [
        {
          op: "arrow",
          from: ends.from,
          to: ends.to,
          tone: toneOf(nodes[fi], 2),
          curve: curved,
          ...(bend !== undefined ? { bend } : {}),
          ...(link.label
            ? {
                label: fitLabel(
                link.label,
                curved ? Math.max(14, Math.min(90, arrowLen - 8)) : Math.max(14, arrowLen - 8),
                11,
              ),
                ...(curved
                  ? { labelAt: curveLabelAt(ends.from, ends.to, bend ?? 32) }
                  : n >= 3
                    ? { labelAt: straightLabelAt(ends.from, ends.to, 8) }
                    : {}),
              }
            : {}),
        },
      ],
    });
    order.push(link.id);
  }

  return { entries, order, endpoints, edgeEndpoints: endpoints };
};

const quadrant: LayoutFn = (raw) => {
  const { xLabel, yLabel, items, quadrants } = raw as {
    xLabel: string;
    yLabel: string;
    items: (PatternItem & { x: number; y: number })[];
    quadrants?: [string, string, string, string];
  };
  const titleSpots: Point[] = [
    [36, 62],
    [376, 62],
    [36, 318],
    [376, 318],
  ];
  const axes: BoardAction[] = [
    { op: "stroke", points: [[260, 330], [260, 26]], tone: "muted", arrow: true },
    { op: "stroke", points: [[26, 180], [494, 180]], tone: "muted", arrow: true },
    { op: "text", text: fitLabel(xLabel, 200, 12), at: [centeredText(fitLabel(xLabel, 200, 12), 260, 12), 340], small: true, tone: "muted" },
    { op: "text", text: fitLabel(yLabel, 180, 12), at: [M, 46], small: true, tone: "muted" },
  ];
  const placed: { x: number; y: number; w: number; h: number }[] = [];
  if (quadrants) {
    quadrants.forEach((label, i) => {
      const fitted = fitLabel(label, 118, 12);
      axes.push({ op: "text", text: fitted, at: titleSpots[i], small: true, tone: "muted" });
      placed.push({ x: titleSpots[i][0], y: titleSpots[i][1], w: textWidth(fitted, 12), h: 12 });
    });
  }
  const entries: Entry[] = [{ id: "axes", actions: axes }];
  const order = ["axes"];
  const boxW = items.length >= 4 ? 96 : 112;
  const boxH = items.length >= 4 ? 36 : 42;
  const hits = (x: number, y: number) =>
    placed.some((r) => x < r.x + r.w + 2 && x + boxW + 2 > r.x && y < r.y + r.h + 2 && y + boxH + 2 > r.y);
  const clampX = (x: number) => Math.max(22, Math.min(498 - boxW, x));
  const clampY = (y: number) => Math.max(48, Math.min(BOTTOM - 4 - boxH, y));
  const nudges: [number, number][] = [[0, 0]];
  for (let k = 1; k <= 6; k++) {
    nudges.push([0, -k * (boxH + 6)], [0, k * (boxH + 6)], [-k * (boxW + 6), 0], [k * (boxW + 6), 0]);
  }
  items.forEach((item, i) => {
    const px = 96 + (Math.max(0, Math.min(100, item.x)) / 100) * 328;
    const py = 291 - (Math.max(0, Math.min(100, item.y)) / 100) * 222;
    const baseX = clampX(px - boxW / 2);
    const baseY = clampY(py - boxH / 2);
    let chosen: Point = [baseX, baseY];
    for (const [dx, dy] of nudges) {
      const cx = clampX(baseX + dx);
      const cy = clampY(baseY + dy);
      if (!hits(cx, cy)) {
        chosen = [cx, cy];
        break;
      }
    }
    placed.push({ x: chosen[0], y: chosen[1], w: boxW, h: boxH });
    entries.push({
      id: item.id,
      actions: itemMark(item, chosen, boxW, boxH, ((i % 5) + 1) as Tone),
    });
    order.push(item.id);
  });
  return { entries, order };
};

const steps: LayoutFn = (raw) => {
  const { steps: items } = raw as { steps: PatternItem[] };
  const n = items.length;
  const h = 48;
  const pitch = n === 2 ? 110 : n === 3 ? 90 : n === 4 ? 74 : 62;
  const total = (n - 1) * pitch + h;
  const y0 = TOP + (BOTTOM - TOP - total) / 2;
  const cx = 88;
  const cardX = 122;
  const cardW = 326;
  const entries: Entry[] = items.map((item, i) => {
    const y = y0 + i * pitch;
    const cy = y + h / 2;
    const actions: BoardAction[] = [];
    if (i === 0) {
      actions.push({
        op: "stroke",
        points: [[cx, cy], [cx, y0 + (n - 1) * pitch + h / 2]],
        tone: "muted",
      });
    }
    actions.push({ op: "stroke", points: [[cx + 15, cy], [cardX, cy]], tone: "muted" });
    actions.push({ op: "circle", at: [cx, cy], r: 15, label: String(i + 1), tone: 2 });
    actions.push(...itemMark(item, [cardX, y], cardW, h, toneOf(item, ((i % 5) + 1) as Tone)));
    return { id: item.id, actions };
  });
  return { entries, order: items.map((item) => item.id) };
};

const LAYOUTS: Record<PatternName, LayoutFn> = {
  flow,
  compare,
  cycle,
  trace,
  transform,
  cause,
  plot,
  hierarchy,
  timeline,
  build,
  state,
  network,
  quadrant,
  steps,
};

export const PATTERN_INFO: Record<PatternName, { label: string; when: string; variants?: string[] }> = {
  flow: { label: "Flow", when: "an ordered process or pipeline", variants: ["horizontal", "vertical", "snake"] },
  compare: { label: "Compare", when: "two things side by side", variants: ["split", "table"] },
  cycle: { label: "Cycle", when: "a loop or feedback", variants: ["ring", "loop"] },
  trace: { label: "Trace", when: "stepping through a structure or algorithm state", variants: ["array", "stack", "matrix"] },
  transform: { label: "Transform", when: "a before state becoming an after state", variants: ["side", "stacked"] },
  cause: { label: "Cause", when: "a trigger, mechanism, and effect", variants: ["chain", "fan"] },
  plot: { label: "Plot", when: "quantities, bars, a curve, or a threshold", variants: ["bars", "line", "horizontalBars"] },
  hierarchy: { label: "Hierarchy", when: "containment, classification, or a tree", variants: ["tree", "columns"] },
  timeline: { label: "Timeline", when: "events in time order", variants: ["horizontal", "vertical"] },
  build: { label: "Build", when: "layers accumulating into a whole", variants: ["stack", "pyramid"] },
  state: { label: "State", when: "states and labeled transitions, including self-loops" },
  network: { label: "Network", when: "nodes and links in a system, dependency, or map" },
  quadrant: { label: "Quadrant", when: "items placed on two axes or a 2x2 matrix" },
  steps: { label: "Steps", when: "a worked derivation or numbered sequence of steps" },
};

export function compilePattern(scene: PatternScene): BoardScene {
  const layout = LAYOUTS[scene.pattern](scene.data, scene.variant);
  const byId = new Map(
    layout.entries.map((entry) => [
      entry.id,
      entry.actions.map((action) =>
        action.op === "clear" || action.op === "move" || action.id ? action : { ...action, id: entry.id },
      ),
    ]),
  );
  const revealed = new Set<string>();
  const beats: Beat[] = [];

  const named = new Set(scene.beats.flatMap((beat) => beat.reveal ?? []));
  const structural = (STRUCTURAL[scene.pattern] ?? []).filter((id) => byId.has(id) && !named.has(id));
  const addDeps = (ids: string[]): string[] => {
    const out: string[] = [];
    const add = (id: string) => {
      if (!byId.has(id) || out.includes(id)) return;
      for (const dep of layout.endpoints?.[id] ?? []) add(dep);
      out.push(id);
    };
    ids.forEach(add);
    return out;
  };

  scene.beats.forEach((patternBeat, beatIndex) => {
    const write: BoardAction[] = [];
    if (beatIndex === 0) {
      for (const id of structural) {
        if (revealed.has(id)) continue;
        write.push(...(byId.get(id) ?? []));
        revealed.add(id);
      }
    }
    const requested = patternBeat.reveal ?? [];
    let reveal = [...new Set(requested)].filter((id) => byId.has(id) && !revealed.has(id));
    const focusRequested = patternBeat.focus ?? [];
    const hasShownFocus = focusRequested.some(
      (id) => revealed.has(id) || (id === "pointer:label" && revealed.has("pointer")),
    );
    if (!requested.length) {
      const hiddenFocus = focusRequested.filter((id) => byId.has(id) && !revealed.has(id));
      if (hiddenFocus.length) {
        reveal = hiddenFocus;
        if (scene.pattern === "trace" && hiddenFocus.includes("pointer")) {
          const firstCell = layout.order.find((id) => id !== "pointer" && !revealed.has(id));
          if (firstCell) reveal = [firstCell, ...reveal];
        }
      } else if (!focusRequested.length || !hasShownFocus) {
        const next = layout.order.find(
          (id) => !revealed.has(id) && !(scene.pattern === "trace" && id === "pointer"),
        );
        if (next) reveal = [next];
      }
    }
    const orderedReveal = addDeps(reveal);
    for (const id of orderedReveal) {
      if (revealed.has(id)) continue;
      write.push(...(byId.get(id) ?? []));
      revealed.add(id);
    }

    const directFocus = (ids: string[]): string[] => {
      const out: string[] = [];
      for (const id of ids) {
        for (const dep of layout.edgeEndpoints?.[id] ?? []) {
          if (byId.has(dep) && !out.includes(dep)) out.push(dep);
        }
        if (byId.has(id) && !out.includes(id)) out.push(id);
      }
      return out;
    };
    let focus = directFocus((patternBeat.focus ?? []).filter((id) => byId.has(id)));
    if (!focus.length) focus = orderedReveal;

    if (scene.pattern === "trace") {
      const cell =
        focus.find((id) => id !== "pointer" && id !== "pointer:label" && revealed.has(id) && layout.pointerFor) ??
        reveal.find((id) => id !== "pointer" && revealed.has(id));
      if (cell && layout.pointerFor) {
        if (!revealed.has("pointer")) {
          write.unshift(...(byId.get("pointer") ?? []));
          revealed.add("pointer");
        }
        write.push({ op: "move", target: "pointer", to: layout.pointerFor(cell) });
        if (layout.pointerLabelFor) {
          write.push({ op: "move", target: "pointer:label", to: layout.pointerLabelFor(cell) });
        }
        focus = [
          ...focus.filter(
            (id) => id !== cell && id !== "pointer" && id !== "pointer:label" && revealed.has(id),
          ),
          cell,
          "pointer",
          "pointer:label",
        ];
      } else if (focus.includes("pointer") && !focus.includes("pointer:label")) {
        focus = [...focus, "pointer:label"];
      }
    }

    const isShown = (id: string) => revealed.has(id) || (id === "pointer:label" && revealed.has("pointer"));
    const shownFocus = focus.filter(isShown);
    focus = shownFocus.length ? shownFocus : reveal;
    if (structural.length && focus.length) {
      focus = [...new Set([...focus, ...structural.filter((id) => revealed.has(id))])];
    }

    beats.push({
      say: patternBeat.say,
      write,
      ...(focus.length ? { focus } : {}),
      hold: patternBeat.hold ?? 0.45,
      ...(patternBeat.simulation !== undefined ? { simulation: patternBeat.simulation } : {}),
      ...(patternBeat.audio ? { audio: patternBeat.audio } : {}),
    });
  });

  const missing = layout.order.filter((id) => !revealed.has(id));
  if (missing.length && beats.length) {
    const last = beats[beats.length - 1];
    for (const id of missing) last.write.push(...(byId.get(id) ?? []));
    if (!last.focus?.length) last.focus = missing;
  }

  return { title: scene.title, beats };
}

export const toBoardScene = (scene: BoardScene | PatternScene): BoardScene =>
  isPatternScene(scene) ? compilePattern(scene) : scene;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const isShortId = (value: unknown): value is string =>
  typeof value === "string" && /^[A-Za-z0-9_-]{1,32}$/.test(value);
const isLabel = (value: unknown): value is string =>
  typeof value === "string" && value.trim().length > 0 && [...value].length <= 24;
const isNote = (value: unknown): value is string =>
  typeof value === "string" && value.trim().length > 0 && [...value].length <= 40;
const isTone = (value: unknown) =>
  value === "muted" || value === 1 || value === 2 || value === 3 || value === 4 || value === 5;
const isFiniteNum = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

const readItem = (value: unknown, ids: string[]): boolean => {
  if (!isObject(value) || !isShortId(value.id) || !isLabel(value.label)) return false;
  if (value.tone !== undefined && !isTone(value.tone)) return false;
  if (value.note !== undefined && !isNote(value.note)) return false;
  if (value.icon !== undefined && !ICON_NAMES.includes(value.icon as never)) return false;
  ids.push(value.id);
  return true;
};

const readItems = (value: unknown, min: number, max: number, ids: string[]): boolean => {
  if (!Array.isArray(value) || value.length < min || value.length > max) return false;
  return value.every((item) => readItem(item, ids));
};

const readTree = (value: unknown, depth: number, ids: string[]): boolean => {
  if (depth > 3 || ids.length >= 10 || !isObject(value) || !readItem(value, ids)) return false;
  const children = value.children;
  if (children === undefined) return true;
  if (!Array.isArray(children) || children.length > 4) return false;
  return children.every((child) => readTree(child, depth + 1, ids));
};

const readTransitions = (
  value: unknown,
  min: number,
  max: number,
  endpoints: Set<string>,
  allowSelf: boolean,
  ids: string[],
): boolean => {
  if (!Array.isArray(value) || value.length < min || value.length > max) return false;
  const pairs = new Set<string>();
  for (const tr of value) {
    if (!isObject(tr) || !isShortId(tr.id) || !isShortId(tr.from) || !isShortId(tr.to)) return false;
    if (tr.label !== undefined && !isLabel(tr.label)) return false;
    if (!endpoints.has(tr.from) || !endpoints.has(tr.to)) return false;
    if (!allowSelf && tr.from === tr.to) return false;
    const pair = `${tr.from}\0${tr.to}`;
    if (pairs.has(pair)) return false;
    pairs.add(pair);
    ids.push(tr.id);
  }
  return true;
};

/** Mirrors the backend pattern schema closely enough to reject malformed chat scenes. */
export function validatePatternScene(value: unknown): string | null {
  if (!isObject(value)) return "scene must be an object";
  if (!PATTERN_NAMES.includes(value.pattern as PatternName)) return "unknown pattern";
  const pattern = value.pattern as PatternName;
  if (typeof value.title !== "string" || value.title.trim().length === 0 || value.title.length > 200) return "missing title";
  if (value.variant !== undefined && value.variant !== null) {
    if (typeof value.variant !== "string" || !(PATTERN_INFO[pattern].variants ?? []).includes(value.variant)) {
      return "unknown variant";
    }
  }
  const data = value.data;
  if (!isObject(data)) return "missing data";

  const ids: string[] = [];
  const special = new Set<string>();
  let knownExtra: string[] = [];
  let ok = true;

  switch (pattern) {
    case "flow":
    case "cycle":
      ok = readItems(data.items, pattern === "cycle" ? 3 : 2, 6, ids);
      break;
    case "compare": {
      special.add("left:title");
      special.add("right:title");
      for (const side of [data.left, data.right]) {
        if (!isObject(side) || !isLabel(side.title) || !readItems(side.items, 1, 4, ids)) {
          ok = false;
          break;
        }
      }
      break;
    }
    case "trace":
      special.add("pointer");
      ok = readItems(data.items, 2, 8, ids);
      if (ok && data.pointerLabel !== undefined && !isLabel(data.pointerLabel)) ok = false;
      break;
    case "transform": {
      special.add("before:title");
      special.add("after:title");
      special.add("transform:arrow");
      for (const side of [data.before, data.after]) {
        if (
          !isObject(side) ||
          (side.title !== undefined && !isLabel(side.title)) ||
          !readItems(side.items, 1, 4, ids)
        ) {
          ok = false;
          break;
        }
      }
      if (ok && data.label !== undefined && !isLabel(data.label)) ok = false;
      break;
    }
    case "cause":
      if (!isObject(data) || !readItem(data.trigger, ids) || !readItem(data.effect, ids)) ok = false;
      else if (!Array.isArray(data.mechanism) || data.mechanism.length > 3) ok = false;
      else ok = data.mechanism.every((item) => readItem(item, ids));
      break;
    case "plot": {
      special.add("axes");
      if (!Array.isArray(data.values) || data.values.length < 2 || data.values.length > 8) {
        ok = false;
        break;
      }
      for (const v of data.values) {
        if (!isObject(v) || !isLabel(v.label) || !isFiniteNum(v.value) || v.value < 0) {
          ok = false;
          break;
        }
      }
      if (ok && data.kind !== undefined && data.kind !== "bars" && data.kind !== "line") ok = false;
      if (ok && data.yLabel !== undefined && !isLabel(data.yLabel)) ok = false;
      if (ok && data.thresholdLabel !== undefined && !isLabel(data.thresholdLabel)) ok = false;
      if (ok && data.threshold !== undefined && (!isFiniteNum(data.threshold) || data.threshold < 0)) ok = false;
      knownExtra = data.values.map((_, i) => `v${i}`);
      break;
    }
    case "hierarchy":
      ok = readTree(data.root, 1, ids);
      break;
    case "timeline":
      special.add("timeline:line");
      ok = readItems(data.events, 2, 6, ids);
      break;
    case "build":
      ok = readItems(data.layers, 2, 5, ids);
      break;
    case "state": {
      if (!readItems(data.states, 2, 5, ids)) ok = false;
      else {
        const endpoints = new Set(ids);
        const before = ids.length;
        ok = readTransitions(data.transitions, 1, 8, endpoints, true, ids);
        if (!ok) ids.length = before;
      }
      break;
    }
    case "network": {
      if (!readItems(data.nodes, 2, 7, ids)) ok = false;
      else {
        const endpoints = new Set(ids);
        const before = ids.length;
        ok = readTransitions(data.edges, 1, 10, endpoints, false, ids);
        if (!ok) ids.length = before;
      }
      break;
    }
    case "quadrant": {
      special.add("axes");
      if (!isLabel(data.xLabel) || !isLabel(data.yLabel)) ok = false;
      else if (!Array.isArray(data.items) || data.items.length < 1 || data.items.length > 6) ok = false;
      else {
        for (const item of data.items) {
          if (
            !readItem(item, ids) ||
            !isObject(item) ||
            !isFiniteNum(item.x) ||
            item.x < 0 ||
            item.x > 100 ||
            !isFiniteNum(item.y) ||
            item.y < 0 ||
            item.y > 100
          ) {
            ok = false;
            break;
          }
        }
      }
      if (ok && data.quadrants !== undefined) {
        if (!Array.isArray(data.quadrants) || data.quadrants.length !== 4 || !data.quadrants.every(isLabel)) {
          ok = false;
        }
      }
      break;
    }
    case "steps":
      ok = readItems(data.steps, 2, 5, ids);
      break;
  }
  if (!ok) return "invalid pattern data";

  const seen = new Set<string>();
  for (const id of ids) {
    if (seen.has(id)) return "duplicate id";
    if (special.has(id)) return "reserved id";
    seen.add(id);
  }
  const known = new Set([...seen, ...special, ...knownExtra]);

  if (!Array.isArray(value.beats) || value.beats.length < 1 || value.beats.length > 8) return "invalid beats";
  for (const beat of value.beats) {
    if (!isObject(beat) || typeof beat.say !== "string" || beat.say.trim().length === 0 || beat.say.length > 500) return "invalid beat";
    if ("write" in beat) return "pattern beat cannot carry write";
    if (beat.hold !== undefined && (!isFiniteNum(beat.hold) || beat.hold < 0 || beat.hold > 5)) return "invalid hold";
    if (beat.simulation !== undefined && !isBeatSimulation(beat.simulation)) return "invalid simulation";
    for (const key of ["reveal", "focus"] as const) {
      const refs = beat[key];
      if (refs === undefined) continue;
      if (!Array.isArray(refs) || refs.length > 12 || !refs.every((ref) => typeof ref === "string")) {
        return `invalid ${key}`;
      }
      if (!refs.every((ref) => known.has(ref))) return `unknown ${key} id`;
    }
  }
  return null;
}
