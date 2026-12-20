import assert from "node:assert/strict";
import { test } from "node:test";

import {
  ARTIFACT_HEIGHT_TYPE,
  artifactKind,
  buildHtmlDocument,
  clampArtifactHeight,
  detectArtifact,
  parseSceneCode,
  svgDataUri,
} from "./artifact.ts";
import { isBeatSimulation } from "./scene.ts";

test("artifactKind only accepts the three visual fences", () => {
  assert.equal(artifactKind("scene"), "scene");
  assert.equal(artifactKind("HTML"), "html");
  assert.equal(artifactKind("svg"), "svg");
  assert.equal(artifactKind("python"), null);
  assert.equal(artifactKind("mermaid"), null);
});

test("parseSceneCode accepts a valid scene and rejects broken shapes", () => {
  const scene = { root: { t: "row", kids: [{ t: "node", id: "a", label: "A" }] } };
  assert.deepEqual(parseSceneCode(JSON.stringify(scene)), scene);
  assert.equal(parseSceneCode("{"), null);
  assert.equal(parseSceneCode(JSON.stringify({ root: { t: "unknown" } })), null);
  assert.equal(parseSceneCode(JSON.stringify({ root: { t: "row", kids: "no" } })), null);
  assert.equal(parseSceneCode(JSON.stringify({ root: { t: "row" }, edges: {} })), null);
});

test("parseSceneCode accepts a board script and rejects malformed beats", () => {
  const scene = {
    title: "Cached answer",
    beats: [
      { say: "A resolver asks upstream.", write: [{ op: "box", at: [40, 80], w: 150, h: 56, label: "Resolver" }] },
      { say: "The answer carries a TTL.", write: [{ op: "arrow", from: [200, 108], to: [330, 108] }] },
    ],
  };
  assert.deepEqual(parseSceneCode(JSON.stringify(scene)), scene);
  assert.deepEqual(
    parseSceneCode(JSON.stringify({ beats: [{ say: "Clear it.", write: [{ op: "clear" }] }] })),
    { beats: [{ say: "Clear it.", write: [{ op: "clear" }] }] },
  );
  assert.equal(parseSceneCode(JSON.stringify({ beats: [] })), null);
  assert.equal(parseSceneCode(JSON.stringify({ beats: [{ say: "No write." }] })), null);
  assert.equal(parseSceneCode(JSON.stringify({ beats: [{ say: "  ", write: [] }] })), null);
  assert.equal(
    parseSceneCode(JSON.stringify({ beats: [{ say: "Bad op.", write: [{ op: "erase" }] }] })),
    null,
  );
  assert.equal(
    parseSceneCode(JSON.stringify({ beats: [{ say: "Bad box.", write: [{ op: "box", at: [1, 2] }] }] })),
    null,
  );
  assert.equal(
    parseSceneCode(JSON.stringify({ beats: [{ say: "Edges.", write: [] }], edges: [] })),
    null,
  );
});

test("beat simulations validate their bounds and survive raw scene parsing", () => {
  const motion = {
    kind: "motion",
    seconds: 2,
    tracks: [
      { label: "Empty cart", object: "cart", speed: 0, acceleration: 4 },
      { label: "Loaded cart", object: "cart", speed: 0, acceleration: 2 },
    ],
  };
  const change = { kind: "change", unit: "m/s²", tracks: [{ label: "Speed", start: 0, end: 12 }] };
  const transfer = { kind: "transfer", label: "Package", stops: ["Depot", "Hub", "Store"] };
  for (const simulation of [motion, change, transfer]) {
    assert.equal(isBeatSimulation(simulation), true);
    const scene = { beats: [{ say: "Watch the result.", write: [{ op: "clear" }], simulation }] };
    assert.deepEqual(parseSceneCode(JSON.stringify(scene)).beats[0].simulation, simulation);
  }
  const pattern = {
    title: "Motion",
    pattern: "flow",
    data: { items: [{ id: "a", label: "Start" }, { id: "b", label: "Finish" }] },
    beats: [{ say: "The carts move.", reveal: ["a"], simulation: motion }],
  };
  assert.deepEqual(parseSceneCode(JSON.stringify(pattern)).beats[0].simulation, motion);
  assert.equal(
    parseSceneCode(JSON.stringify({ ...pattern, beats: [{ ...pattern.beats[0], simulation: { ...motion, seconds: 0 } }] })),
    null,
  );

  const invalid = [
    { ...motion, seconds: 0.09 },
    { ...motion, tracks: [{ ...motion.tracks[0], speed: -1 }] },
    { ...motion, tracks: [{ ...motion.tracks[0], acceleration: 1e9 + 1 }] },
    { ...motion, tracks: [{ ...motion.tracks[0], speed: 0, acceleration: 0 }] },
    { ...change, tracks: [{ label: "Same", start: 2, end: 2 }] },
    { ...change, unit: "meters/sec" },
    { ...transfer, stops: ["Depot", "Depot"] },
    { ...transfer, stops: ["A", "B", "C", "D", "E"] },
  ];
  for (const simulation of invalid) {
    assert.equal(isBeatSimulation(simulation), false);
    assert.equal(
      parseSceneCode(JSON.stringify({ beats: [{ say: "Bad simulation.", write: [{ op: "clear" }], simulation }] })),
      null,
    );
  }
});

test("parseSceneCode accepts pattern scenes and new board actions", () => {
  const pattern = {
    title: "Flow",
    pattern: "flow",
    data: { items: [{ id: "a", label: "One" }, { id: "b", label: "Two" }] },
    beats: [{ say: "One then two.", reveal: ["a"], focus: ["a"] }],
  };
  assert.deepEqual(parseSceneCode(JSON.stringify(pattern)), pattern);
  assert.equal(parseSceneCode(JSON.stringify({ ...pattern, pattern: "unknown" })), null);
  assert.equal(parseSceneCode(JSON.stringify({ ...pattern, beats: [{ say: " " }] })), null);
  const raw = {
    title: "Icons",
    beats: [
      {
        say: "The cache sits between app and database.",
        write: [
          { op: "icon", id: "cache", name: "cache", at: [60, 80], label: "Cache" },
          { op: "arrow", from: [80, 80], to: [200, 80], curve: true, label: "reads" },
          { op: "move", target: "cache", to: [120, 80] },
        ],
        focus: ["cache"],
        hold: 0.5,
      },
    ],
  };
  assert.deepEqual(parseSceneCode(JSON.stringify(raw)), raw);
});

test("buildHtmlDocument wraps fragments with a strict CSP and resize bridge", () => {
  const doc = buildHtmlDocument("<div>hi</div>");
  assert.ok(doc.startsWith("<!doctype html>"));
  assert.ok(doc.includes("default-src 'none'"));
  assert.ok(doc.includes("connect-src 'none'"));
  assert.ok(doc.includes(`type:"${ARTIFACT_HEIGHT_TYPE}"`));
  assert.ok(doc.includes("<div>hi</div>"));
});

test("buildHtmlDocument puts the CSP ahead of all model markup, even a full document", () => {
  const doc = buildHtmlDocument(
    "<script>leak()</script><!doctype html><html><head><style>p{color:red}</style></head><body><p>x</p></body></html>",
  );
  assert.equal((doc.match(/Content-Security-Policy/g) ?? []).length, 1);
  assert.ok(doc.indexOf("Content-Security-Policy") < doc.indexOf("<script>leak()"));
  assert.ok(doc.includes("p{color:red}"));
  assert.ok(doc.endsWith("</body></html>"));
});

test("svgDataUri encodes the svg and clamps heights", () => {
  assert.ok(svgDataUri("<svg/>").startsWith("data:image/svg+xml;charset=utf-8,%3Csvg%2F%3E"));
  assert.equal(clampArtifactHeight(50), 120);
  assert.equal(clampArtifactHeight(5000), 900);
  assert.equal(clampArtifactHeight(320), 320);
  assert.equal(clampArtifactHeight(Number.NaN), 280);
});

test("parseSceneCode rejects malformed pattern scenes and raw moves", () => {
  const base = {
    title: "Flow",
    pattern: "flow",
    data: { items: [{ id: "a", label: "A" }, { id: "b", label: "B" }] },
    beats: [{ say: "A.", reveal: ["a"], focus: ["a"] }],
  };
  assert.ok(parseSceneCode(JSON.stringify(base)));
  assert.equal(parseSceneCode(JSON.stringify({ ...base, data: { items: Array.from({ length: 9 }, (_, i) => ({ id: `i${i}`, label: `I${i}` })) } })), null);
  assert.equal(parseSceneCode(JSON.stringify({ ...base, data: { items: [{ id: "a", label: "A" }, { id: "a", label: "B" }] } })), null);
  assert.equal(parseSceneCode(JSON.stringify({ ...base, beats: [{ say: "A.", reveal: ["a"], focus: ["a"], write: [] }] })), null);
  assert.equal(parseSceneCode(JSON.stringify({ ...base, beats: [{ say: "A.", reveal: ["missing"] }] })), null);
  assert.equal(parseSceneCode(JSON.stringify({ ...base, beats: [{ say: "A.", hold: "long" }] })), null);
  assert.equal(parseSceneCode(JSON.stringify({ ...base, data: { items: [{ id: "a", label: 5 }, { id: "b", label: "B" }] } })), null);
  const plot = {
    title: "Plot",
    pattern: "plot",
    data: { values: [{ label: "A", value: -1 }, { label: "B", value: 2 }] },
    beats: [{ say: "All.", reveal: ["v0"] }],
  };
  assert.equal(parseSceneCode(JSON.stringify(plot)), null);
  const raw = {
    title: "Raw",
    beats: [{ say: "Move.", write: [{ op: "move", target: "ghost", to: [10, 10] }] }],
  };
  assert.equal(parseSceneCode(JSON.stringify(raw)), null);
  const numeric = {
    title: "Numeric",
    beats: [{ say: "One.", write: [{ op: "box", at: [10, 10], w: 40, h: 30, label: 5 }] }],
  };
  assert.equal(parseSceneCode(JSON.stringify(numeric)), null);
});

test("parseSceneCode strips audio and rejects unsafe raw action fields", () => {
  const withAudio = {
    title: "Audio",
    beats: [{ say: "Hi.", write: [{ op: "clear" }], audio: "https://example.com/a.mp3" }],
  };
  const parsed = parseSceneCode(JSON.stringify(withAudio));
  assert.ok(parsed);
  assert.equal("audio" in parsed.beats[0], false);

  const patternAudio = {
    title: "Flow",
    pattern: "flow",
    data: { items: [{ id: "a", label: "A" }, { id: "b", label: "B" }] },
    beats: [{ say: "A.", reveal: ["a"], audio: "/x.mp3" }],
  };
  const parsedPattern = parseSceneCode(JSON.stringify(patternAudio));
  assert.ok(parsedPattern);
  assert.equal("audio" in parsedPattern.beats[0], false);

  const badCue = { title: "Cue", beats: [{ say: "x", write: [{ op: "clear", cue: 5 }] }] };
  assert.equal(parseSceneCode(JSON.stringify(badCue)), null);
  const badIcon = { title: "Icon", beats: [{ say: "x", write: [{ op: "icon", name: "rocket", at: [30, 30] }] }] };
  assert.equal(parseSceneCode(JSON.stringify(badIcon)), null);
  const badBend = {
    title: "Bend",
    beats: [{ say: "x", write: [{ op: "arrow", from: [10, 10], to: [50, 10], curve: true, bend: 100 }] }],
  };
  assert.equal(parseSceneCode(JSON.stringify(badBend)), null);
});

test("parseSceneCode clips long pattern labels and coerces numeric strings", () => {
  const scene = {
    title: "Clip",
    pattern: "quadrant",
    data: {
      xLabel: "Speed",
      yLabel: "Cost",
      items: [{ id: "a", label: "Authoritative name server", x: "50", y: "50" }],
    },
    beats: [{ say: "One.", reveal: ["a"], hold: "1" }],
  };
  const parsed = parseSceneCode(JSON.stringify(scene));
  assert.ok(parsed);
  assert.equal(parsed.data.items[0].label.length, 24);
  assert.equal(parsed.data.items[0].x, 50);
  assert.equal(parsed.beats[0].hold, 1);
});

test("parseSceneCode accepts explicit null optionals and drops them", () => {
  const pattern = {
    title: "Nulls",
    pattern: "flow",
    data: {
      items: [
        { id: "a", label: "A", note: null },
        { id: "b", label: "B", note: null },
      ],
    },
    beats: [{ say: "A.", reveal: ["a"], focus: ["a"], hold: null }],
  };
  const parsed = parseSceneCode(JSON.stringify(pattern));
  assert.ok(parsed);
  assert.equal("note" in parsed.data.items[0], false);
  assert.equal("hold" in parsed.beats[0], false);
  const raw = {
    title: "Raw",
    beats: [{ say: "x", write: [{ op: "box", at: [10, 10], w: 40, h: 30, note: null }], focus: null }],
  };
  const parsedRaw = parseSceneCode(JSON.stringify(raw));
  assert.ok(parsedRaw);
  assert.equal("focus" in parsedRaw.beats[0], false);
  const rawHold = { title: "Hold", beats: [{ say: "x", write: [{ op: "clear" }], hold: "1" }] };
  const parsedHold = parseSceneCode(JSON.stringify(rawHold));
  assert.ok(parsedHold);
  assert.equal(parsedHold.beats[0].hold, 1);
  const bad = { title: "Bad", beats: [{ say: "x", write: [{ op: "icon", name: "cache", at: [30, 30], size: 6 }] }] };
  assert.equal(parseSceneCode(JSON.stringify(bad)), null);
});

test("parseSceneCode rejects unknown pattern names and empty raw text", () => {
  const unknown = {
    title: "Unknown",
    pattern: "unknown",
    beats: [{ say: "x", write: [{ op: "clear" }] }],
  };
  assert.equal(parseSceneCode(JSON.stringify(unknown)), null);
  const emptyText = { title: "Empty", beats: [{ say: "x", write: [{ op: "text", text: "  ", at: [10, 10] }] }] };
  assert.equal(parseSceneCode(JSON.stringify(emptyText)), null);
});

test("detectArtifact recognizes scene JSON behind json, empty, and unknown fences", () => {
  const scene = JSON.stringify({ root: { t: "row", kids: [{ t: "node", id: "a", label: "A" }] } });
  assert.equal(detectArtifact("json", scene), "scene");
  assert.equal(detectArtifact("", scene), "scene");
  assert.equal(detectArtifact("javascript", scene), "scene");
  assert.equal(detectArtifact("text", scene), "scene");
  assert.equal(detectArtifact("json", `\`\`\`json\n${scene}\n\`\`\``), "scene");
  assert.equal(detectArtifact("json", '{"hello":"world"}'), null);
  assert.equal(detectArtifact("json", '{"root":'), null);
  assert.equal(detectArtifact("html", "<div>hi</div>"), "html");
  assert.equal(detectArtifact("svg", "<svg/>"), "svg");
  assert.equal(detectArtifact("scene", "{}"), "scene");
  assert.equal(artifactKind("json"), null);
});

test("parseSceneCode parses a complete scene while streaming and rejects partial JSON", () => {
  const scene = {
    title: "Stream",
    beats: [{ say: "One.", write: [{ op: "box", at: [20, 20], w: 120, h: 60, label: "Box" }] }],
  };
  const json = JSON.stringify(scene);
  assert.deepEqual(parseSceneCode(json), scene);
  assert.equal(parseSceneCode(json.slice(0, json.length - 2)), null);
  assert.equal(parseSceneCode(json.slice(0, 40)), null);
});

test("parseSceneCode clips overlong raw labels and notes", () => {
  const raw = {
    title: "Long",
    beats: [
      {
        say: "Long labels.",
        write: [
          { op: "box", at: [10, 10], w: 100, h: 60, label: "L".repeat(300), note: "N".repeat(100) },
          { op: "icon", name: "cache", at: [60, 60], label: "I".repeat(300), note: "O".repeat(100) },
        ],
      },
    ],
  };
  const parsed = parseSceneCode(JSON.stringify(raw));
  assert.ok(parsed);
  assert.equal(parsed.beats[0].write[0].label.length, 200);
  assert.equal(parsed.beats[0].write[0].note.length, 40);
  assert.equal(parsed.beats[0].write[1].label.length, 200);
  assert.equal(parsed.beats[0].write[1].note.length, 40);

  const pattern = {
    title: "Notes",
    pattern: "flow",
    data: {
      items: [
        { id: "a", label: "A".repeat(80), note: "N".repeat(120) },
        { id: "b", label: "B" },
      ],
    },
    beats: [{ say: "A.", reveal: ["a"], hold: "0.5" }],
  };
  const parsedPattern = parseSceneCode(JSON.stringify(pattern));
  assert.ok(parsedPattern);
  assert.equal(parsedPattern.data.items[0].label.length, 24);
  assert.equal(parsedPattern.data.items[0].note.length, 40);
  assert.equal(parsedPattern.beats[0].hold, 0.5);
});

test("parseSceneCode coerces numeric-string coordinates, sizes, and hold", () => {
  const raw = {
    title: "Coerce",
    beats: [
      {
        say: "Numbers as strings.",
        hold: "1.5",
        write: [
          { op: "box", id: "b", at: ["10", "20"], w: "100", h: "50", label: "Box" },
          { op: "arrow", from: ["110", "45"], to: ["200", "45"], bend: "4" },
          { op: "move", target: "b", to: ["50", "50"] },
          { op: "icon", name: "cache", at: ["300", "100"], size: "28" },
        ],
      },
    ],
  };
  const parsed = parseSceneCode(JSON.stringify(raw));
  assert.ok(parsed);
  assert.equal(parsed.beats[0].hold, 1.5);
  assert.deepEqual(parsed.beats[0].write[0].at, [10, 20]);
  assert.equal(parsed.beats[0].write[0].w, 100);
  assert.deepEqual(parsed.beats[0].write[1].from, [110, 45]);
  assert.equal(parsed.beats[0].write[1].bend, 4);
  assert.deepEqual(parsed.beats[0].write[2].to, [50, 50]);
  assert.equal(parsed.beats[0].write[3].size, 28);
});

test("parseSceneCode extracts scene JSON wrapped in prose or a fence", () => {
  const scene = { root: { t: "row", kids: [{ t: "node", id: "a", label: "A" }] } };
  const json = JSON.stringify(scene);
  assert.deepEqual(parseSceneCode(`Here is the diagram:\n\`\`\`json\n${json}\n\`\`\`\nDone.`), scene);
  assert.deepEqual(parseSceneCode(`Sure! ${json} Hope that helps.`), scene);
  assert.equal(parseSceneCode("Here: {not json}"), null);
});

test("parseSceneCode still rejects malformed scenes after tolerance", () => {
  const badPoint = {
    title: "Bad point",
    beats: [{ say: "x", write: [{ op: "box", at: ["x", "y"], w: 40, h: 30, label: "Box" }] }],
  };
  assert.equal(parseSceneCode(JSON.stringify(badPoint)), null);
  const blankLabel = {
    title: "Blank",
    beats: [{ say: "x", write: [{ op: "box", at: [10, 10], w: 40, h: 30, label: "   " }] }],
  };
  assert.equal(parseSceneCode(JSON.stringify(blankLabel)), null);
  const missingSize = {
    title: "Missing",
    beats: [{ say: "x", write: [{ op: "box", at: [10, 10] }] }],
  };
  assert.equal(parseSceneCode(JSON.stringify(missingSize)), null);
});
