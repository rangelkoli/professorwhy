import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const source = readFileSync(new URL("../components/roadmap-map.tsx", import.meta.url), "utf8");
const flow = source.slice(source.indexOf("<ReactFlow"), source.indexOf("</ReactFlow>"));

test("wheel over the roadmap canvas scrolls the page", () => {
  assert.doesNotMatch(flow, /\bpanOnScroll\b/, "panOnScroll consumes wheel events over the roadmap");
  assert.match(flow, /\bpreventScrolling=\{false\}/, "preventScrolling defaults to true and blocks page scroll");
});

test("large linear roadmaps render the graph, not a list", () => {
  assert.doesNotMatch(source, /<ol\b/, "RoadmapMap must not fall back to a flat list");
  assert.match(source, /focusId=\{current\?\.id\}/, "graph should open focused on the current topic");
});
