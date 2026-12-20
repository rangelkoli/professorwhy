type Illustration = {
  paths: { d: string; fill: string }[];
};

type Illustrations = {
  status: "pending" | "ready" | "failed";
  cover: Illustration | null;
  topics: ReadonlyMap<string, Illustration>;
};

type Load = (signal: AbortSignal) => Promise<unknown>;
type Listener = () => void;
type Entry = {
  data: Illustrations | null;
  listeners: Set<Listener>;
  controller: AbortController;
  timer?: ReturnType<typeof setTimeout>;
};

const entries = new Map<string, Entry>();
const pollDelays = [500, 1_000, 2_000, 4_000, 8_000];
const MAX_POLLS = 40;
const pathData = /^\s*[Mm][MmLlHhVvCcSsQqTtAaZz0-9eE.,+\s-]+$/;
const paint = /^(?:none|transparent|#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8}))$/i;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseArt(value: unknown): Illustration | null {
  if (!isRecord(value) || !Array.isArray(value.paths)) return null;
  const paths: Illustration["paths"] = [];
  for (const path of value.paths) {
    if (!isRecord(path) || typeof path.d !== "string" || typeof path.fill !== "string") {
      continue;
    }
    if (pathData.test(path.d) && paint.test(path.fill)) {
      paths.push({ d: path.d, fill: path.fill });
    }
  }
  return paths.length > 0 ? { paths } : null;
}

function parseIllustrations(value: unknown): Illustrations | null {
  if (!isRecord(value)) return null;
  const { status, cover, topics } = value;
  if (status !== "pending" && status !== "ready" && status !== "failed") return null;
  const topicArt = new Map<string, Illustration>();
  if (isRecord(topics)) {
    for (const [id, value] of Object.entries(topics)) {
      const art = parseArt(value);
      if (art) topicArt.set(id, art);
    }
  }
  return { status, cover: parseArt(cover), topics: topicArt };
}

export function getProjectArt(key: string, topicId?: string | null) {
  const data = entries.get(key)?.data;
  if (!data) return null;
  return topicId == null ? data.cover : (data.topics.get(topicId) ?? null);
}

export function subscribeProjectArt(key: string, load: Load, onChange: Listener) {
  let entry = entries.get(key);
  if (!entry) {
    const created: Entry = { data: null, listeners: new Set(), controller: new AbortController() };
    entries.set(key, created);
    const { signal } = created.controller;

    async function poll(attempt: number) {
      if (signal.aborted) return;
      const raw = await load(signal).catch(() => null);
      if (signal.aborted) return;
      const data = parseIllustrations(raw);
      if (data) {
        created.data = data;
        for (const notify of created.listeners) notify();
      }
      if (!signal.aborted && (!data || data.status === "pending") && attempt < MAX_POLLS) {
        const delay = pollDelays[Math.min(attempt, pollDelays.length - 1)];
        created.timer = setTimeout(() => void poll(attempt + 1), delay);
      }
    }

    queueMicrotask(() => void poll(0));
    entry = created;
  }

  const active = entry;
  active.listeners.add(onChange);
  return () => {
    active.listeners.delete(onChange);
    if (active.listeners.size > 0 || active.controller.signal.aborted) return;
    entries.delete(key);
    clearTimeout(active.timer);
    active.controller.abort();
  };
}
