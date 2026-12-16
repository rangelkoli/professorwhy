export type Clarify = { kind: "clarify"; question: string; options: string[] };
export type Quiz = {
  kind: "quiz";
  strand: string;
  question: string;
  options: string[];
  explanation: string;
  answer: number;
};
export type Depth = "standard" | "in_depth";
export type Source = { title: string; url: string };
export type RoadmapTopic = {
  title: string;
  objective: string;
  known: boolean;
  requires: number[];
  sources?: Source[];
};
export type Conclusion = {
  kind: "conclusion";
  title: string;
  summary: string;
  strands: { strand: string; assessment: string }[];
  roadmap: RoadmapTopic[];
};
export type Reply = Clarify | Quiz | Conclusion;
export type Confidence = 25 | 50 | 75 | 95;
export type Answer =
  | { chosen: number; confidence: Confidence; reasoning: string }
  | { chosen: null; confidence: null; reasoning: "" };
export type Turn = (Clarify & { reply: string }) | (Quiz & Answer);
export type Row = {
  id: string;
  title: string;
  body: string;
  known: boolean;
  requires: string[];
  sources: Source[];
};
export type Topic = {
  id: string;
  title: string;
  body: string;
  status: "done" | "current" | "todo";
  requires: string[];
  sources: Source[];
};

export function rowsFrom(roadmap: RoadmapTopic[]): Row[] {
  return roadmap.map((topic, index) => ({
    id: `step-${index + 1}`,
    title: topic.title,
    body: topic.objective,
    known: topic.known,
    requires: topic.requires.map((ref) => `step-${ref + 1}`),
    sources: topic.sources ?? [],
  }));
}

export function topicsFrom(rows: Row[]): Topic[] {
  const current = rows.findIndex((row) => !row.known);
  const seen = new Set<string>();
  return rows.map((row, index) => {
    const earlier = new Set(seen);
    seen.add(row.id);
    const requires = [...new Set(row.requires ?? [])].filter((id) => earlier.has(id));
    return {
      id: row.id,
      title: row.title.trim(),
      body: row.body,
      status: row.known ? "done" : index === current ? "current" : "todo",
      requires,
      sources: row.sources ?? [],
    };
  });
}

export function host(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

export function sourcesOf(
  topics: { title: string; sources?: Source[] }[],
): { title: string; url: string; topic: string }[] {
  const seen = new Set<string>();
  const out: { title: string; url: string; topic: string }[] = [];
  for (const topic of topics) {
    for (const source of topic.sources ?? []) {
      if (seen.has(source.url)) continue;
      seen.add(source.url);
      out.push({ title: source.title, url: source.url, topic: topic.title });
    }
  }
  return out;
}

export type Segment =
  | { kind: "text"; text: string }
  | { kind: "code"; block: boolean; text: string };

export function segments(text: string): Segment[] {
  if (!text) return [];
  const out: Segment[] = [];
  const fence = /```[^\n]*\n([\s\S]*?)```/g;
  let last = 0;
  for (let match = fence.exec(text); match; match = fence.exec(text)) {
    prose(out, text.slice(last, match.index));
    out.push({ kind: "code", block: true, text: match[1].replace(/\n$/, "") });
    last = match.index + match[0].length;
  }
  prose(out, text.slice(last));
  return out;
}

function prose(out: Segment[], text: string) {
  const inline = /`([^`\n]+)`/g;
  let last = 0;
  for (let match = inline.exec(text); match; match = inline.exec(text)) {
    if (match.index > last) out.push({ kind: "text", text: text.slice(last, match.index) });
    out.push({ kind: "code", block: false, text: match[1] });
    last = match.index + match[0].length;
  }
  if (last < text.length) out.push({ kind: "text", text: text.slice(last) });
}

export function runs(text: string): Segment[][] {
  const out: Segment[][] = [[]];
  for (const part of segments(text)) {
    if (part.kind === "code" && part.block) out.push([part], []);
    else out[out.length - 1].push(part);
  }
  return out
    .filter((run) => run.length > 0)
    .map(trim)
    .filter((run) => run.length > 0);
}

function trim(run: Segment[]): Segment[] {
  const out = run.map((part) => ({ ...part }));
  const first = out[0];
  const last = out[out.length - 1];
  if (first.kind === "text") first.text = first.text.trimStart();
  if (last.kind === "text") last.text = last.text.trimEnd();
  return out.filter((part) => part.kind === "code" || part.text !== "");
}

export function blockedReason(rows: Row[]): string | null {
  if (rows.length === 0) return "Add at least one topic to start.";
  if (rows.some((row) => !row.title.trim())) return "Every topic needs a title.";
  if (rows.every((row) => row.known)) return "Nothing here is left to learn. Add a topic to start.";
  return null;
}
