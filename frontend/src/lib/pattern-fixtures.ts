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
  state: {
    title: "Request states",
    pattern: "state",
    data: {
      states: [item("idle", "Idle"), item("loading", "Loading"), item("done", "Done")],
      transitions: [
        { id: "t1", from: "idle", to: "loading", label: "fetch" },
        { id: "t2", from: "loading", to: "done", label: "ok" },
        { id: "t3", from: "loading", to: "loading", label: "retry" },
        { id: "t4", from: "done", to: "idle", label: "reset" },
      ],
    },
    beats: [
      beat("Start idle.", ["idle"]),
      beat("A fetch moves to loading.", ["loading", "t1"]),
      beat("A retry loops on loading.", ["t3"]),
      beat("Success moves to done, and reset returns.", ["done", "t2", "t4"]),
    ],
  },
  network: {
    title: "Service network",
    pattern: "network",
    data: {
      nodes: [
        item("app", "App", { icon: "browser" }),
        item("api", "API", { icon: "server" }),
        item("db", "DB", { icon: "database" }),
        item("cache", "Cache", { icon: "cache" }),
      ],
      edges: [
        { id: "e1", from: "app", to: "api", label: "request" },
        { id: "e2", from: "api", to: "cache", label: "read" },
        { id: "e3", from: "api", to: "db", label: "query" },
        { id: "e4", from: "cache", to: "api", label: "hit" },
      ],
    },
    beats: [
      beat("The app calls the API.", ["app", "api", "e1"]),
      beat("The API checks the cache.", ["cache", "e2"]),
      beat("On a miss it queries the database.", ["db", "e3"]),
      beat("A hit returns to the API.", ["e4"]),
    ],
  },
  quadrant: {
    title: "Cost versus speed",
    pattern: "quadrant",
    data: {
      xLabel: "Speed",
      yLabel: "Cost",
      quadrants: ["Slow and costly", "Fast and costly", "Slow and cheap", "Fast and cheap"],
      items: [
        { ...item("cache", "Cache", { tone: 3 }), x: 82, y: 18 },
        { ...item("db", "Database", { tone: 2 }), x: 28, y: 70 },
        { ...item("disk", "Disk", { tone: 1 }), x: 34, y: 30 },
      ],
    },
    beats: [
      beat("The axes separate speed from cost.", ["axes"]),
      beat("The cache is fast and cheap.", ["cache"]),
      beat("The database is slow and costly.", ["db"]),
      beat("Disk is slow and cheap.", ["disk"]),
    ],
  },
  steps: {
    title: "Solve the equation",
    pattern: "steps",
    data: {
      steps: [
        item("s1", "2x + 6 = 14", { note: "start" }),
        item("s2", "2x = 8", { note: "subtract 6" }),
        item("s3", "x = 4", { note: "divide by 2" }),
      ],
    },
    beats: [
      beat("Start with the equation.", ["s1"]),
      beat("Subtract six from both sides.", ["s2"]),
      beat("Divide both sides by two.", ["s3"]),
    ],
  },
};

export const VARIANT_SCENES: PatternScene[] = [
  { ...PATTERN_SCENES.flow, title: "Flow vertical", variant: "vertical" },
  { ...PATTERN_SCENES.flow, title: "Flow snake", variant: "snake", data: { items: [item("a", "Read"), item("b", "Parse"), item("c", "Check"), item("d", "Build")] }, beats: [beat("Read and parse.", ["a", "b"]), beat("Check then build.", ["c", "d"])] },
  { ...PATTERN_SCENES.compare, title: "Compare table", variant: "table" },
  { ...PATTERN_SCENES.cycle, title: "Cycle loop", variant: "loop" },
  { ...PATTERN_SCENES.trace, title: "Trace stack", variant: "stack" },
  { ...PATTERN_SCENES.trace, title: "Trace matrix", variant: "matrix", data: { items: [item("a", "1"), item("b", "2"), item("c", "3"), item("d", "4")] }, beats: [beat("Top row.", ["a", "b"], ["a"]), beat("Bottom row.", ["c", "d"], ["c"])] },
  { ...PATTERN_SCENES.transform, title: "Transform stacked", variant: "stacked" },
  { ...PATTERN_SCENES.cause, title: "Cause fan", variant: "fan", data: { ...PATTERN_SCENES.cause.data, mechanism: [item("m1", "Entry dropped"), item("m2", "Clock stale")] }, beats: [beat("The lifetime ends.", ["t"]), beat("Two things follow.", ["m1", "m2"]), beat("The next call misses.", ["e"])] },
  { ...PATTERN_SCENES.plot, title: "Plot horizontal bars", variant: "horizontalBars" },
  { ...PATTERN_SCENES.plot, title: "Plot line", variant: "line", data: { values: [{ label: "1s", value: 2 }, { label: "5s", value: 6 }, { label: "10s", value: 12 }, { label: "30s", value: 24 }], yLabel: "load" }, beats: [beat("Axes first.", ["axes"]), beat("The curve rises.", ["v0", "v1"]), beat("It keeps climbing.", ["v2", "v3"])] },
  { ...PATTERN_SCENES.hierarchy, title: "Hierarchy columns", variant: "columns" },
  { ...PATTERN_SCENES.timeline, title: "Timeline vertical", variant: "vertical" },
  { ...PATTERN_SCENES.build, title: "Build pyramid", variant: "pyramid" },
];
