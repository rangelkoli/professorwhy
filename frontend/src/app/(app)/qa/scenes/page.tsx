"use client";

import { BoardPlayer } from "@/components/board";
import { SceneView } from "@/components/scene";
import { PATTERN_SCENES, VARIANT_SCENES } from "@/lib/pattern-fixtures";
import { PATTERN_NAMES, type BoardScene, type LayoutScene } from "@/lib/scene";

const boardScene: BoardScene = {
  title: "How a cache TTL works",
  beats: [
    {
      say: "Start with a cache: a small, fast store between your app and the database.",
      audio: "/demo/board/beat-0.wav",
      write: [
        { op: "box", at: [40, 70], w: 150, h: 60, label: "Cache", tone: 1, cue: "cache" },
        { op: "box", at: [330, 70], w: 150, h: 60, label: "Database", tone: 2, cue: "database" },
        { op: "text", at: [40, 180], text: "fast memory", tone: 1, cue: "fast store" },
      ],
    },
    {
      say: "When your app asks for data, it checks the cache first.",
      audio: "/demo/board/beat-1.wav",
      write: [
        { op: "arrow", from: [195, 100], to: [325, 100], tone: 3, cue: "asks for data" },
        { op: "text", at: [200, 150], text: "1. ask cache", tone: 3, cue: "checks the cache" },
      ],
    },
    {
      say: "A cache hit returns the answer immediately, with no database round trip.",
      audio: "/demo/board/beat-2.wav",
      write: [
        { op: "circle", at: [250, 220], r: 36, label: "HIT", tone: 3, cue: "cache hit" },
        { op: "text", at: [300, 225], text: "fast path", tone: 3, cue: "immediately" },
        {
          op: "stroke",
          points: [[40, 270], [120, 250], [200, 275], [280, 255]],
          tone: 4,
          cue: "no database round trip",
        },
      ],
    },
    {
      say: "Each cached answer carries a lifetime called a TTL, so stale data expires.",
      audio: "/demo/board/beat-3.wav",
      write: [
        { op: "text", at: [40, 310], text: "TTL = 60s", tone: 5, cue: "TTL" },
        { op: "arrow", from: [115, 70], to: [115, 30], tone: 5, cue: "lifetime" },
        { op: "circle", at: [420, 220], r: 42, label: "TTL", tone: 5, cue: "expires" },
      ],
    },
  ],
};

const scenes: LayoutScene[] = [
  {
    title: "State machine",
    root: {
      t: "row",
      gap: 58,
      kids: [
        { t: "node", id: "idle", label: "Idle" },
        { t: "node", id: "run", label: "Running" },
        { t: "node", id: "done", label: "Done" },
      ],
    },
    edges: [
      { from: "idle", to: "run", label: "start" },
      { from: "run", to: "done", label: "finish" },
      { from: "run", to: "run", label: "tick" },
      { from: "done", to: "idle", label: "reset" },
    ],
  },
  {
    title: "Hierarchy",
    root: {
      t: "column",
      gap: 34,
      kids: [
        { t: "node", id: "k", label: "Animal" },
        {
          t: "row",
          gap: 18,
          kids: [
            { t: "node", id: "m", label: "Mammal" },
            { t: "node", id: "b", label: "Bird" },
            { t: "node", id: "f", label: "Fish" },
          ],
        },
        {
          t: "row",
          gap: 18,
          kids: [
            { t: "node", id: "w", label: "Whale" },
            { t: "node", id: "d", label: "Dog" },
          ],
        },
      ],
    },
    edges: [
      { from: "k", to: "m" },
      { from: "k", to: "b" },
      { from: "k", to: "f" },
      { from: "m", to: "w" },
      { from: "m", to: "d" },
    ],
  },
  {
    title: "Recursion tree",
    root: {
      t: "tree",
      node: { t: "node", id: "t", label: "T(n)" },
      kids: [
        {
          t: "tree",
          node: { t: "node", id: "a", label: "T(n-1)" },
          kids: [
            { t: "node", id: "a1", label: "..." },
            { t: "node", id: "a2", label: "..." },
          ],
        },
        {
          t: "tree",
          node: { t: "node", id: "b", label: "T(n-1)" },
          kids: [
            { t: "node", id: "b1", label: "..." },
            { t: "node", id: "b2", label: "..." },
          ],
        },
      ],
    },
  },
  {
    title: "Cycle",
    root: {
      t: "ring",
      r: 86,
      kids: [
        { t: "node", id: "a", label: "Observe", shape: "pill" },
        { t: "node", id: "b", label: "Hypothesise", shape: "pill" },
        { t: "node", id: "c", label: "Test", shape: "pill" },
        { t: "node", id: "d", label: "Revise", shape: "pill" },
      ],
    },
    edges: [
      { from: "a", to: "b", curve: true },
      { from: "b", to: "c", curve: true },
      { from: "c", to: "d", curve: true },
      { from: "d", to: "a", curve: true },
    ],
  },
  {
    title: "Venn",
    root: {
      t: "free",
      w: 300,
      h: 250,
      kids: [
        { t: "shape", shape: "circle", at: [112, 108], r: 72, tone: 1, alpha: 0.14 },
        { t: "shape", shape: "circle", at: [188, 108], r: 72, tone: 2, alpha: 0.14 },
        { t: "shape", shape: "circle", at: [150, 172], r: 72, tone: 3, alpha: 0.14 },
        { t: "text", text: "A", at: [78, 80] },
        { t: "text", text: "B", at: [222, 80] },
        { t: "text", text: "C", at: [150, 232] },
        { t: "text", text: "A and B", at: [150, 78], small: true },
      ],
    },
  },
  {
    title: "Free body",
    root: {
      t: "free",
      w: 300,
      h: 230,
      kids: [
        { t: "shape", shape: "line", at: [0, 196], to: [300, 196], tone: "muted", weight: 2 },
        { t: "shape", shape: "rect", at: [150, 116], w: 60, h: 40 },
        { t: "shape", shape: "line", at: [150, 96], to: [150, 40], arrow: true, tone: 1 },
        { t: "shape", shape: "line", at: [150, 136], to: [150, 190], arrow: true, tone: 1 },
        { t: "shape", shape: "line", at: [120, 116], to: [58, 116], arrow: true, tone: 1 },
        { t: "shape", shape: "line", at: [180, 116], to: [242, 116], arrow: true, tone: 1 },
        { t: "text", text: "N", at: [160, 44] },
        { t: "text", text: "mg", at: [166, 184] },
        { t: "text", text: "f", at: [64, 104] },
        { t: "text", text: "F", at: [236, 104] },
        { t: "text", text: "m", at: [150, 116] },
      ],
    },
  },
  {
    title: "Signal",
    root: {
      t: "row",
      gap: 60,
      kids: [
        { t: "node", id: "a", label: "Start" },
        { t: "node", id: "b", label: "End" },
        {
          t: "dot",
          id: "pulse",
          tone: 1,
          motion: { kind: "along", from: "a", to: "b", dur: 2, loop: true },
        },
      ],
    },
    edges: [{ from: "a", to: "b" }],
  },
  {
    title: "Built in steps",
    root: {
      t: "column",
      gap: 26,
      kids: [
        { t: "node", id: "s1", label: "Read the name", step: 1 },
        { t: "node", id: "s2", label: "Ask the resolver", step: 2 },
        { t: "node", id: "s3", label: "Cache the answer", step: 3 },
      ],
    },
    edges: [
      { from: "s1", to: "s2", step: 2 },
      { from: "s2", to: "s3", step: 3 },
    ],
  },
  {
    title: "Timed motions",
    root: {
      t: "column",
      gap: 34,
      kids: [
        {
          t: "row",
          gap: 54,
          kids: [
            { t: "node", id: "ask", label: "Ask", step: 1 },
            { t: "node", id: "try", label: "Try", step: 2, motion: { kind: "swap", with: "check", at: 0.4 } },
            { t: "node", id: "check", label: "Check", step: 2 },
          ],
        },
        {
          t: "row",
          gap: 40,
          kids: [
            {
              t: "chart",
              w: 220,
              h: 120,
              step: 3,
              motion: { kind: "grow", at: 0.2, dur: 1.2 },
              data: [
                { label: "a", value: 3 },
                { label: "b", value: 5 },
                { label: "c", value: 8 },
              ],
            },
            {
              t: "dot",
              id: "pulse",
              tone: 1,
              step: 1,
              motion: [
                { kind: "along", from: "ask", to: "try", dur: 1.6, loop: true },
                { kind: "pulse", period: 0.9 },
              ],
            },
          ],
        },
      ],
    },
    edges: [
      { from: "ask", to: "try", step: 1, motion: { kind: "draw", dur: 1.2 } },
      { from: "try", to: "check", step: 2, motion: { kind: "draw", at: 0.2, dur: 1.2, loop: true } },
    ],
  },
];

export default function ScenesQa() {
  return (
    <main className="flex flex-col gap-8 p-6">
      <h1 className="sr-only">Scene QA fixtures</h1>
      <div className="grid gap-6 sm:grid-cols-2">
        {scenes.map((scene) => (
          <figure key={scene.title} className="rounded-2xl border border-border bg-card p-4">
            <figcaption className="mb-2 text-xs text-muted-foreground">{scene.title}</figcaption>
            <SceneView scene={scene} />
          </figure>
        ))}
      </div>
      <section className="max-w-2xl">
        <h2 className="mb-3 text-sm font-medium text-muted-foreground">Board script player</h2>
        <BoardPlayer scene={boardScene} />
      </section>
      <section>
        <h2 className="mb-3 text-sm font-medium text-muted-foreground">Concept patterns</h2>
        <div className="grid gap-6 sm:grid-cols-2">
          {PATTERN_NAMES.map((name) => (
            <figure key={name} className="rounded-2xl border border-border bg-card p-4">
              <figcaption className="mb-2 text-xs text-muted-foreground">
                {name} · {PATTERN_SCENES[name].title}
              </figcaption>
              <BoardPlayer scene={PATTERN_SCENES[name]} preview />
            </figure>
          ))}
        </div>
      </section>
      <section>
        <h2 className="mb-3 text-sm font-medium text-muted-foreground">Pattern variants</h2>
        <div className="grid gap-6 sm:grid-cols-2">
          {VARIANT_SCENES.map((scene) => (
            <figure key={`${scene.pattern}-${scene.variant}`} className="rounded-2xl border border-border bg-card p-4">
              <figcaption className="mb-2 text-xs text-muted-foreground">
                {scene.pattern} · {scene.variant} · {scene.title}
              </figcaption>
              <BoardPlayer scene={scene} preview />
            </figure>
          ))}
        </div>
      </section>
    </main>
  );
}
