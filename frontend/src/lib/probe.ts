export type Clarify = { kind: "clarify"; question: string; options: string[] };
export type Quiz = {
  kind: "quiz";
  strand: string;
  question: string;
  options: string[];
  explanation: string;
  answer: number;
};
export type Conclusion = {
  kind: "conclusion";
  title: string;
  summary: string;
  strands: { strand: string; assessment: string }[];
  roadmap: { title: string; objective: string; known: boolean }[];
};
export type Reply = Clarify | Quiz | Conclusion;
export type Confidence = 25 | 50 | 75 | 95;
export type Answer =
  | { chosen: number; confidence: Confidence; reasoning: string }
  | { chosen: null; confidence: null; reasoning: "" };
export type Turn = (Clarify & { reply: string }) | (Quiz & Answer);
export type Row = { id: string; title: string; body: string; known: boolean };
export type Topic = {
  id: string;
  title: string;
  body: string;
  status: "done" | "current" | "todo";
};

export function topicsFrom(rows: Row[]): Topic[] {
  const current = rows.findIndex((row) => !row.known);
  return rows.map((row, index) => ({
    id: row.id,
    title: row.title.trim(),
    body: row.body,
    status: row.known ? "done" : index === current ? "current" : "todo",
  }));
}

export function blockedReason(rows: Row[]): string | null {
  if (rows.length === 0) return "Add at least one topic to start.";
  if (rows.some((row) => !row.title.trim())) return "Every topic needs a title.";
  if (rows.every((row) => row.known)) return "Nothing here is left to learn. Add a topic to start.";
  return null;
}
