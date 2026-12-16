import type { PatternItem, PatternName, PatternScene } from "./scene.ts";

const item = (id: string, label: string, extra: Partial<PatternItem> = {}): PatternItem => ({
  id,
  label,
  ...extra,
});
const beat = (say: string, reveal: string[], focus: string[] = reveal) => ({ say, reveal, focus });

export const PATTERN_SCENES: Record<PatternName, PatternScene> = {
  flow: {
    title: "Request path",
    pattern: "flow",
    data: { items: [item("a", "Request"), item("b", "Resolver", { tone: 2 }), item("c", "Cache", { icon: "cache" })] },
    beats: [beat("A request arrives.", ["a"]), beat("A resolver asks.", ["b"]), beat("The cache answers.", ["c"])],
  },
  compare: {
    title: "Cache versus database",
    pattern: "compare",
    data: {
      left: { title: "Cache", items: [item("l1", "Fast"), item("l2", "Small")] },
      right: { title: "Database", items: [item("r1", "Slow"), item("r2", "Large")] },
    },
    beats: [
      beat("Two stores sit side by side.", ["left:title", "right:title"]),
      beat("The cache is fast and small.", ["l1", "l2"]),
      beat("The database is slow and large.", ["r1", "r2"]),
    ],
  },
  cycle: {
    title: "Scientific loop",
    pattern: "cycle",
    data: { items: [item("a", "Observe"), item("b", "Hypothesise"), item("c", "Test"), item("d", "Revise")] },
    beats: [
      beat("Start by observing.", ["a"]),
      beat("Form a hypothesis.", ["b"]),
      beat("Test it.", ["c"]),
      beat("Revise and repeat.", ["d"]),
    ],
  },
  trace: {
    title: "Scan the array",
    pattern: "trace",
    data: { items: [item("a", "3"), item("b", "7"), item("c", "2")], pointerLabel: "i" },
    beats: [
      beat("Start at the first cell.", ["a"], ["a"]),
      beat("Move to the second cell.", ["b"], ["b"]),
      beat("Then the third.", ["c"], ["c"]),
    ],
  },
  transform: {
    title: "Before and after",
    pattern: "transform",
    data: {
      before: { title: "Before", items: [item("b1", "Uncached")] },
      after: { title: "After", items: [item("a1", "Cached")] },
      label: "store",
    },
    beats: [
      beat("Every lookup hits the database.", ["before:title", "b1"]),
      beat("Storing the answer changes that.", ["transform:arrow"]),
      beat("Now lookups hit the cache.", ["after:title", "a1"]),
    ],
  },
  cause: {
    title: "Why a cache misses",
    pattern: "cause",
    data: {
      trigger: item("t", "TTL ends"),
      mechanism: [item("m1", "Entry dropped")],
      effect: item("e", "Next call misses"),
    },
    beats: [
      beat("The lifetime ends.", ["t"]),
      beat("The entry is dropped.", ["m1"]),
      beat("The next call misses.", ["e"]),
    ],
  },
  plot: {
    title: "Latency by tier",
    pattern: "plot",
    data: {
      kind: "bars",
      values: [{ label: "cache", value: 2 }, { label: "disk", value: 8 }, { label: "remote", value: 30 }],
      yLabel: "ms",
      threshold: 10,
      thresholdLabel: "budget",
    },
    beats: [
      beat("The axes frame the comparison.", ["axes"]),
      beat("The cache is fastest.", ["v0"]),
      beat("Disk is slower.", ["v1"]),
      beat("Remote is slowest.", ["v2"]),
    ],
  },
  hierarchy: {
    title: "Storage types",
    pattern: "hierarchy",
    data: {
      root: {
        ...item("root", "Storage"),
        children: [
          { ...item("c1", "Memory"), children: [item("g1", "Cache")] },
          { ...item("c2", "Disk") },
        ],
      },
    },
    beats: [
      beat("Storage splits in two.", ["root", "c1", "c2"]),
      beat("Memory holds the cache.", ["g1"]),
    ],
  },
  timeline: {
    title: "Deploy steps",
    pattern: "timeline",
    data: { events: [item("e1", "Build"), item("e2", "Test"), item("e3", "Ship")] },
    beats: [
      beat("The steps run in order.", ["timeline:line"]),
      beat("Build first.", ["e1"]),
      beat("Then test.", ["e2"]),
      beat("Then ship.", ["e3"]),
    ],
  },
  build: {
    title: "Stack layers",
    pattern: "build",
    data: { layers: [item("l1", "Hardware"), item("l2", "Kernel"), item("l3", "App")] },
    beats: [
      beat("Start at the bottom.", ["l1"]),
      beat("The kernel sits on top.", ["l2"]),
      beat("The app sits on top.", ["l3"]),
    ],
  },
};
