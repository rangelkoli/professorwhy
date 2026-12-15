"use client";

import { SceneView } from "@/components/scene";
import type { Scene } from "@/lib/scene";

const scenes: Scene[] = [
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
    <main className="grid gap-6 p-6 sm:grid-cols-2">
      {scenes.map((scene) => (
        <figure key={scene.title} className="rounded-2xl border border-border bg-card p-4">
          <figcaption className="mb-2 text-xs text-muted-foreground">{scene.title}</figcaption>
          <SceneView scene={scene} />
        </figure>
      ))}
    </main>
  );
}
