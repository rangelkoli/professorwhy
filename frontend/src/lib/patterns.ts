import { BOARD_H, BOARD_W } from "./board.ts";
import {
  isPatternScene,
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
const toneOf = (item: { tone?: Tone }, fallback: Tone = 1): Tone => item.tone ?? fallback;

type Entry = { id: string; actions: BoardAction[] };

type Layout = {
  entries: Entry[];
  order: string[];
  pointerFor?: (id: string) => Point;
};

type LayoutFn = (data: PatternData) => Layout;

const textWidth = (text: string, size = 12) => text.length * size * 0.58;
const centeredText = (text: string, cx: number, y: number, size = 12) => cx - textWidth(text, size) / 2;

const itemMark = (item: PatternItem, at: Point, w: number, h: number, fallback: Tone = 1): BoardAction[] => {
  const tone = toneOf(item, fallback);
  const cx = at[0] + w / 2;
  const cy = at[1] + h / 2;
  const mark: BoardAction = item.icon
    ? {
        op: "icon",
        id: item.id,
        name: item.icon,
        at: [cx, cy - 8],
        size: 34,
        label: item.label,
        tone,
      }
    : { op: "box", id: item.id, at, w, h, label: item.label, tone };
  if (!item.note) return [mark];
  return [
    mark,
    {
      op: "text",
      id: item.id,
      text: item.note,
      at: [centeredText(item.note, cx, 10), at[1] + h + 6],
      small: true,
      tone: "muted",
    },
  ];
};

const centerOf = (at: Point, w: number, h: number): Point => [at[0] + w / 2, at[1] + h / 2];

const markSize = (item: PatternItem, w: number, h: number) =>
  item.icon ? { w: 52, h: 52 } : { w, h };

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

const flow: LayoutFn = (raw) => {
  const { items } = raw as { items: PatternItem[] };
  const n = items.length;
  const entries: Entry[] = [];
  const positions: Point[] = [];
  const size = { w: 0, h: 54 };

  if (n <= 4) {
    size.w = n === 2 ? 140 : n === 3 ? 120 : 102;
    const gap = n === 2 ? 64 : n === 3 ? 40 : 24;
    const total = n * size.w + (n - 1) * gap;
    const x0 = (BOARD_W - total) / 2;
    const y = 150;
    for (let i = 0; i < n; i++) positions.push([x0 + i * (size.w + gap), y]);
  } else {
    size.w = 132;
    const gapX = 22;
    const x0 = (BOARD_W - (3 * size.w + 2 * gapX)) / 2;
    for (let i = 0; i < n; i++) {
      const row = i < 3 ? 0 : 1;
      const col = i < 3 ? i : 2 - (i - 3);
      positions.push([x0 + col * (size.w + gapX), row === 0 ? 98 : 226]);
    }
  }

  items.forEach((item, i) => {
    const actions: BoardAction[] = [];
    if (i > 0) {
      const prevSize = markSize(items[i - 1], size.w, size.h);
      const curSize = markSize(item, size.w, size.h);
      const ends = edge(
        { at: positions[i - 1], w: prevSize.w, h: prevSize.h },
        { at: positions[i], w: curSize.w, h: curSize.h },
      );
      const wrap = positions[i][1] !== positions[i - 1][1];
      actions.push({
        op: "arrow",
        from: ends.from,
        to: ends.to,
        tone: toneOf(item, 2),
        curve: wrap || Math.abs(ends.to[0] - ends.from[0]) < 1,
      });
    }
    actions.push(...itemMark(item, positions[i], size.w, size.h, 1));
    entries.push({ id: item.id, actions });
  });

  return { entries, order: items.map((item) => item.id) };
};

const compare: LayoutFn = (raw) => {
  const { left, right } = raw as {
    left: { title: string; items: PatternItem[] };
    right: { title: string; items: PatternItem[] };
  };
  const entries: Entry[] = [];
  const order: string[] = [];
  const panel = { w: 220, h: 40, titleH: 42, y: 28, titleY: 28, itemY: 92, step: 54 };
  const panels = [
    { key: "left", side: left, x: 26, tone: 1 as Tone },
    { key: "right", side: right, x: 274, tone: 2 as Tone },
  ];

  for (const panelSide of panels) {
    const titleActions: BoardAction[] = [
      { op: "box", id: `${panelSide.key}:title`, at: [panelSide.x, panel.titleY], w: panel.w, h: panel.titleH, label: panelSide.side.title, tone: panelSide.tone },
    ];
    if (panelSide.key === "left") {
      titleActions.push({
        op: "stroke",
        points: [[260, 22], [260, 338]],
        tone: "muted",
      });
    }
    entries.push({ id: `${panelSide.key}:title`, actions: titleActions });
    order.push(`${panelSide.key}:title`);
  }

  const maxItems = Math.max(left.items.length, right.items.length);
  for (let i = 0; i < maxItems; i++) {
    for (const panelSide of panels) {
      const item = panelSide.side.items[i];
      if (!item) continue;
      const at: Point = [panelSide.x, panel.itemY + i * panel.step];
      entries.push({ id: item.id, actions: itemMark(item, at, panel.w, panel.h, panelSide.tone) });
      order.push(item.id);
    }
  }

  return { entries, order };
};

const cycle: LayoutFn = (raw) => {
  const { items } = raw as { items: PatternItem[] };
  const n = items.length;
  const w = 124;
  const h = 46;
  const cx = BOARD_W / 2;
  const cy = BOARD_H / 2;
  const rx = 150;
  const ry = 104;
  const positions: Point[] = items.map((_, i) => {
    const angle = -Math.PI / 2 + (i * 2 * Math.PI) / n;
    return [cx + rx * Math.cos(angle) - w / 2, cy + ry * Math.sin(angle) - h / 2];
  });
  const entries: Entry[] = items.map((item, i) => {
    const actions: BoardAction[] = [];
    if (i > 0) {
      const prevSize = markSize(items[i - 1], w, h);
      const curSize = markSize(item, w, h);
      const ends = edge(
        { at: positions[i - 1], w: prevSize.w, h: prevSize.h },
        { at: positions[i], w: curSize.w, h: curSize.h },
      );
      actions.push({
        op: "arrow",
        from: ends.from,
        to: ends.to,
        tone: toneOf(item, 2),
        curve: true,
      });
    }
    actions.push(...itemMark(item, positions[i], w, h, 2));
    if (i === n - 1) {
      const lastSize = markSize(item, w, h);
      const firstSize = markSize(items[0], w, h);
      const ends = edge(
        { at: positions[i], w: lastSize.w, h: lastSize.h },
        { at: positions[0], w: firstSize.w, h: firstSize.h },
      );
      actions.push({
        op: "arrow",
        from: ends.from,
        to: ends.to,
        tone: toneOf(items[0], 2),
        curve: true,
      });
    }
    return { id: item.id, actions };
  });
  return { entries, order: items.map((item) => item.id) };
};

const trace: LayoutFn = (raw) => {
  const { items, pointerLabel } = raw as { items: PatternItem[]; pointerLabel?: string };
  const n = items.length;
  const gap = 10;
  const w = Math.min(64, (BOARD_W - 2 * M - (n - 1) * gap) / n);
  const h = 54;
  const total = n * w + (n - 1) * gap;
  const x0 = (BOARD_W - total) / 2;
  const y = 172;
  const xs = items.map((_, i) => x0 + i * (w + gap));
  const pointerY = y - 26;

  const pointerActions: BoardAction[] = [
    { op: "circle", id: "pointer", at: [xs[0] + w / 2, pointerY], r: 6, tone: 3 },
  ];
  if (pointerLabel) {
    pointerActions.push({
      op: "text",
      text: pointerLabel,
      at: [M, 36],
      small: true,
      tone: 3,
    });
  }

  const entries: Entry[] = [{ id: "pointer", actions: pointerActions }];
  items.forEach((item, i) => {
    entries.push({
      id: item.id,
      actions: itemMark(item, [xs[i], y], w, h, 1),
    });
  });

  return {
    entries,
    order: ["pointer", ...items.map((item) => item.id)],
    pointerFor: (id) => {
      const i = items.findIndex((item) => item.id === id);
      const x = i >= 0 ? xs[i] : xs[0];
      return [x + w / 2, pointerY];
    },
  };
};

const transform: LayoutFn = (raw) => {
  const { before, after, label } = raw as {
    before: { title?: string; items: PatternItem[] };
    after: { title?: string; items: PatternItem[] };
    label?: string;
  };
  const entries: Entry[] = [];
  const order: string[] = [];
  const panels = [
    { key: "before", side: before, x: 24, tone: 1 as Tone },
    { key: "after", side: after, x: 306, tone: 3 as Tone },
  ];
  const w = 190;
  const h = 40;

  for (const panel of panels) {
    const title = panel.side.title ?? (panel.key === "before" ? "Before" : "After");
    entries.push({
      id: `${panel.key}:title`,
      actions: [{ op: "box", at: [panel.x, 28], w, h: 42, label: title, tone: panel.tone }],
    });
    order.push(`${panel.key}:title`);
    panel.side.items.forEach((item, i) => {
      entries.push({
        id: item.id,
        actions: itemMark(item, [panel.x, 92 + i * 54], w, h, panel.tone),
      });
      order.push(item.id);
    });
    if (panel.key === "before") {
      entries.push({
        id: "transform:arrow",
        actions: [
          {
            op: "arrow",
            from: [222, 190],
            to: [298, 190],
            tone: 2,
            label,
            labelAt: [260, 170],
          },
        ],
      });
      order.push("transform:arrow");
    }
  }

  return { entries, order };
};

const cause: LayoutFn = (raw) => {
  const { trigger, mechanism, effect } = raw as {
    trigger: PatternItem;
    mechanism: PatternItem[];
    effect: PatternItem;
  };
  const entries: Entry[] = [];
  const order: string[] = [];
  const triggerBox = { at: [22, 148] as Point, w: 136, h: 60 };
  const effectBox = { at: [352, 148] as Point, w: 146, h: 60 };
  const mech = mechanism.map((item, i) => {
    const total = mechanism.length * 46 + (mechanism.length - 1) * 18;
    const y = 178 - total / 2 + i * 64;
    return { item, at: [192, y] as Point, w: 136, h: 46 };
  });

  entries.push({ id: trigger.id, actions: itemMark(trigger, triggerBox.at, triggerBox.w, triggerBox.h, 1) });
  order.push(trigger.id);

  let prev: { item: PatternItem; at: Point; w: number; h: number } = { item: trigger, ...triggerBox };
  mech.forEach((slot) => {
    const prevSize = markSize(prev.item, prev.w, prev.h);
    const curSize = markSize(slot.item, slot.w, slot.h);
    const ends = edge(
      { at: prev.at, w: prevSize.w, h: prevSize.h },
      { at: slot.at, w: curSize.w, h: curSize.h },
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

  const prevSize = markSize(prev.item, prev.w, prev.h);
  const effectSize = markSize(effect, effectBox.w, effectBox.h);
  const ends = edge(
    { at: prev.at, w: prevSize.w, h: prevSize.h },
    { at: effectBox.at, w: effectSize.w, h: effectSize.h },
  );
  entries.push({
    id: effect.id,
    actions: [
      { op: "arrow", from: ends.from, to: ends.to, tone: toneOf(effect, 4), curve: false },
      ...itemMark(effect, effectBox.at, effectBox.w, effectBox.h, 4),
    ],
  });
  order.push(effect.id);

  return { entries, order };
};

const plot: LayoutFn = (raw) => {
  const { kind = "bars", values, yLabel, threshold, thresholdLabel } = raw as {
    kind?: "bars" | "line";
    values: { label: string; value: number }[];
    yLabel?: string;
    threshold?: number;
    thresholdLabel?: string;
  };
  const left = 64;
  const right = 492;
  const top = 52;
  const base = 304;
  const room = base - top - 18;
  const max = Math.max(1e-9, ...values.map((v) => Math.max(0, v.value)), threshold ?? 0);
  const slot = (right - left) / values.length;

  const axes: BoardAction[] = [
    { op: "stroke", points: [[left, base], [right, base]], tone: "muted" },
    { op: "stroke", points: [[left, top], [left, base]], tone: "muted" },
  ];
  if (yLabel) axes.push({ op: "text", text: yLabel, at: [left, 20], small: true, tone: "muted" });
  if (threshold !== undefined) {
    const y = base - (Math.max(0, threshold) / max) * room;
    axes.push({ op: "stroke", points: [[left, y], [right, y]], tone: 5 });
    if (thresholdLabel) {
      axes.push({
        op: "text",
        text: thresholdLabel,
        at: [right - textWidth(thresholdLabel, 10) - 4, Math.max(top, y - 16)],
        small: true,
        tone: 5,
      });
    }
  }

  const entries: Entry[] = [{ id: "axes", actions: axes }];
  const order = ["axes"];
  const points = values.map((v, i) => [
    left + slot * (i + 0.5),
    base - (Math.max(0, v.value) / max) * room,
  ] as Point);

  if (kind === "bars") {
    const barW = Math.min(48, slot * 0.6);
    values.forEach((v, i) => {
      const [cx, y] = points[i];
      const h = Math.max(2, base - y);
      const valueText = String(v.value);
      entries.push({
        id: `v${i}`,
        actions: [
          { op: "box", at: [cx - barW / 2, base - h], w: barW, h, tone: 1 },
          { op: "text", text: valueText, at: [centeredText(valueText, cx, 10), base - h - 18], small: true },
          { op: "text", text: v.label, at: [centeredText(v.label, cx, 10), base + 8], small: true, tone: "muted" },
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
      actions.push({ op: "circle", at: [cx, y], r: 4, tone: 1 });
      actions.push({ op: "text", text: String(v.value), at: [centeredText(String(v.value), cx, 10), y - 18], small: true });
      actions.push({ op: "text", text: v.label, at: [centeredText(v.label, cx, 10), base + 8], small: true, tone: "muted" });
      entries.push({ id: `v${i}`, actions });
      order.push(`v${i}`);
    });
  }

  return { entries, order };
};

const hierarchy: LayoutFn = (raw) => {
  const { root } = raw as { root: PatternTreeItem };
  const levels: PatternTreeItem[][] = [];
  const walk = (node: PatternTreeItem, level: number) => {
    (levels[level] ??= []).push(node);
    for (const child of node.children ?? []) walk(child, level + 1);
  };
  walk(root, 0);

  const entries: Entry[] = [];
  const order: string[] = [];
  const h = 42;
  const yFor = (level: number) => 38 + level * 104;

  const placed = new Map<string, { at: Point; w: number }>();
  levels.forEach((nodes, level) => {
    const gap = 14;
    const w = Math.min(104, (BOARD_W - 2 * M - (nodes.length - 1) * gap) / nodes.length);
    const total = nodes.length * w + (nodes.length - 1) * gap;
    const x0 = (BOARD_W - total) / 2;
    nodes.forEach((node, i) => placed.set(node.id, { at: [x0 + i * (w + gap), yFor(level)], w }));
  });

  const visit = (node: PatternTreeItem, parent?: PatternTreeItem) => {
    const slot = placed.get(node.id)!;
    const actions: BoardAction[] = [];
    if (parent) {
      const parentSlot = placed.get(parent.id)!;
      const parentSize = markSize(parent, parentSlot.w, h);
      const nodeSize = markSize(node, slot.w, h);
      const ends = edge(
        { at: parentSlot.at, w: parentSize.w, h: parentSize.h },
        { at: slot.at, w: nodeSize.w, h: nodeSize.h },
      );
      actions.push({
        op: "arrow",
        from: ends.from,
        to: ends.to,
        tone: toneOf(node, 2),
        curve: false,
      });
    }
    actions.push(...itemMark(node, slot.at, slot.w, h, 1));
    entries.push({ id: node.id, actions });
    order.push(node.id);
    for (const child of node.children ?? []) visit(child, node);
  };
  visit(root);

  return { entries, order };
};

const timeline: LayoutFn = (raw) => {
  const { events } = raw as { events: PatternItem[] };
  const n = events.length;
  const line: BoardAction[] = [
    { op: "stroke", points: [[48, 194], [472, 194]], tone: "muted", arrow: true },
  ];
  const entries: Entry[] = [{ id: "timeline:line", actions: line }];
  const order = ["timeline:line"];
  const w = 100;
  const h = 44;

  events.forEach((event, i) => {
    const x = 80 + (i * (BOARD_W - 160)) / Math.max(1, n - 1);
    const actions: BoardAction[] = [
      { op: "circle", at: [x, 194], r: 8, tone: toneOf(event, 2) },
      ...itemMark(event, [x - w / 2, 108], w, h, toneOf(event, 2)),
    ];
    if (event.note) {
      actions.push({
        op: "text",
        text: event.note,
        at: [centeredText(event.note, x, 10), 214],
        small: true,
        tone: "muted",
      });
    }
    entries.push({ id: event.id, actions });
    order.push(event.id);
  });

  return { entries, order };
};

const build: LayoutFn = (raw) => {
  const { layers } = raw as { layers: PatternItem[] };
  const n = layers.length;
  const h = 48;
  const gap = 14;
  const entries: Entry[] = layers.map((layer, i) => {
    const w = 180 + (n - 1 - i) * 30;
    const y = 302 - (i + 1) * h - i * gap;
    return {
      id: layer.id,
      actions: itemMark(layer, [(BOARD_W - w) / 2, y], w, h, ((i % 5) + 1) as Tone),
    };
  });
  return { entries, order: layers.map((layer) => layer.id) };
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
};

export const PATTERN_INFO: Record<PatternName, { label: string; when: string }> = {
  flow: { label: "Flow", when: "an ordered process or pipeline" },
  compare: { label: "Compare", when: "two things side by side" },
  cycle: { label: "Cycle", when: "a loop or feedback" },
  trace: { label: "Trace", when: "stepping through a structure or algorithm state" },
  transform: { label: "Transform", when: "a before state becoming an after state" },
  cause: { label: "Cause", when: "a trigger, mechanism, and effect" },
  plot: { label: "Plot", when: "quantities, bars, a curve, or a threshold" },
  hierarchy: { label: "Hierarchy", when: "containment, classification, or a tree" },
  timeline: { label: "Timeline", when: "events in time order" },
  build: { label: "Build", when: "layers accumulating into a whole" },
};

export function compilePattern(scene: PatternScene): BoardScene {
  const layout = LAYOUTS[scene.pattern](scene.data);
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

  scene.beats.forEach((patternBeat) => {
    let reveal = (patternBeat.reveal ?? []).filter((id) => byId.has(id));
    if (!reveal.length) {
      const next = layout.order.find((id) => !revealed.has(id));
      if (next) reveal = [next];
    }

    const write: BoardAction[] = [];
    for (const id of reveal) {
      write.push(...(byId.get(id) ?? []));
      revealed.add(id);
    }

    let focus = (patternBeat.focus ?? []).filter((id) => byId.has(id));
    if (!focus.length) focus = reveal;

    if (scene.pattern === "trace") {
      const cell = focus.find((id) => id !== "pointer" && layout.pointerFor);
      if (cell && layout.pointerFor) {
        if (!revealed.has("pointer")) {
          write.unshift(...(byId.get("pointer") ?? []));
          revealed.add("pointer");
        }
        write.push({ op: "move", target: "pointer", to: layout.pointerFor(cell) });
        focus = [...focus.filter((id) => id !== "pointer"), "pointer"];
      }
    }

    beats.push({
      say: patternBeat.say,
      write,
      ...(focus.length ? { focus } : {}),
      hold: patternBeat.hold ?? 0.45,
      ...(patternBeat.audio ? { audio: patternBeat.audio } : {}),
    });
  });

  const missing = layout.order.filter((id) => !revealed.has(id));
  if (missing.length && beats.length) {
    const last = beats[beats.length - 1];
    for (const id of missing) last.write.push(...(byId.get(id) ?? []));
  }

  return { title: scene.title, beats };
}

export const toBoardScene = (scene: BoardScene | PatternScene): BoardScene =>
  isPatternScene(scene) ? compilePattern(scene) : scene;
