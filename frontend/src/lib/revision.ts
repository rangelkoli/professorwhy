const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

export type RevisionState = "learning" | "solid" | "fading" | "lapsed";

type RevisionCard = { prompt: string; answer: string };

export type RevisionTopic = {
  topic_id: string;
  title: string;
  state: RevisionState;
  due: string | null;
  strength: number;
  cards?: RevisionCard[];
};

export type PracticeCard = RevisionCard & { topicId: RevisionTopic["topic_id"] };

export type RevisionSummary = {
  topics: RevisionTopic[];
  taught: number;
  solid: number;
  left: number;
  dueNow: number;
};

export function isRevisionDue(due: string | null, now = new Date()): boolean {
  if (!due) return true;
  const time = Date.parse(due);
  return Number.isNaN(time) || time <= now.getTime();
}

export function revisionPracticeCards(topics: RevisionTopic[]): PracticeCard[] {
  return topics.flatMap((topic) =>
    (topic.cards ?? []).map((card) => ({ ...card, topicId: topic.topic_id })),
  );
}

export function summarizeRevision(topics: RevisionTopic[], now = new Date()): RevisionSummary {
  const solid = topics.filter((topic) => topic.state === "solid").length;
  return {
    topics,
    taught: topics.length,
    solid,
    left: topics.length - solid,
    dueNow: topics.filter((topic) => isRevisionDue(topic.due, now)).length,
  };
}

export async function loadRevision(token: string, projectId: string): Promise<RevisionSummary> {
  const res = await fetch(`${API_URL}/api/projects/${projectId}/revision`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Could not load revision (${res.status})`);
  const data = (await res.json()) as { topics: RevisionTopic[] };
  return summarizeRevision(data.topics);
}
