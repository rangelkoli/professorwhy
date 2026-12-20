const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";
const DAY = 86_400_000;

export type Schedule = { target_date: string; days: number[] };

export type ScheduleTopic = { id: string; title: string; status: string };

export type PlannedEntry = {
  topicId: string;
  title: string;
  status: string;
  index: number;
  planned: string | null;
  behind: boolean;
};

export type SchedulePlan = {
  entries: PlannedEntry[];
  total: number;
  done: number;
  remaining: number;
  studyDays: number;
  perWeek: number;
  finish: string | null;
  behind: number;
};

export function isoDay(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function dayTime(day: string): number {
  const [y, m, d] = day.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

function timeDay(time: number): string {
  return new Date(time).toISOString().slice(0, 10);
}

export function addDays(day: string, count: number): string {
  return timeDay(dayTime(day) + count * DAY);
}

/** Weekday of a YYYY-MM-DD day, 0 = Sunday. */
export function weekdayOf(day: string): number {
  return new Date(dayTime(day)).getUTCDay();
}

export function parseSchedule(raw: unknown): Schedule | null {
  if (!raw || typeof raw !== "object") return null;
  const value = raw as { target_date?: unknown; days?: unknown };
  if (typeof value.target_date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value.target_date)) return null;
  if (!Array.isArray(value.days)) return null;
  const days = value.days.filter((d): d is number => Number.isInteger(d) && d >= 0 && d <= 6);
  if (days.length === 0 || days.length !== value.days.length) return null;
  return { target_date: value.target_date, days: [...new Set(days)].sort((a, b) => a - b) };
}

const WEEKDAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function weekdaysLabel(days: number[]): string {
  return days
    .slice()
    .sort((a, b) => a - b)
    .map((d) => WEEKDAY_NAMES[d])
    .join(", ");
}

/** Study days between today and target, inclusive. Empty when target is before today. */
export function studyDaysBetween(today: string, schedule: Schedule): string[] {
  const start = dayTime(today);
  const end = dayTime(schedule.target_date);
  if (end < start) return [];
  const wanted = new Set(schedule.days);
  const out: string[] = [];
  for (let t = start; t <= end; t += DAY) {
    const day = timeDay(t);
    if (wanted.has(weekdayOf(day))) out.push(day);
  }
  return out;
}

export function schedulePlan(
  topics: ScheduleTopic[],
  schedule: Schedule | null,
  today: string,
): SchedulePlan {
  const done = topics.filter((t) => t.status === "done").length;
  const remaining = topics.length - done;
  const base: SchedulePlan = {
    entries: topics.map((topic, index) => ({
      topicId: topic.id,
      title: topic.title,
      status: topic.status,
      index,
      planned: null,
      behind: false,
    })),
    total: topics.length,
    done,
    remaining,
    studyDays: 0,
    perWeek: 0,
    finish: null,
    behind: 0,
  };
  if (!schedule || remaining === 0) {
    return {
      ...base,
      finish: schedule?.target_date ?? null,
      perWeek: schedule ? schedule.days.length : 0,
    };
  }

  const studyDays = studyDaysBetween(today, schedule);
  const open = topics.filter((t) => t.status !== "done");
  const plannedByTopic = new Map<string, string>();

  if (studyDays.length === 0) {
    // Target passed: keep the plan visible in the past so every open topic reads as behind.
    for (const topic of open) plannedByTopic.set(topic.id, schedule.target_date);
  } else {
    open.forEach((topic, i) => {
      const slot = Math.floor((i * studyDays.length) / open.length);
      plannedByTopic.set(topic.id, studyDays[slot]);
    });
  }

  const entries = base.entries.map((entry) => {
    const planned = entry.status === "done" ? null : (plannedByTopic.get(entry.topicId) ?? null);
    return { ...entry, planned, behind: planned !== null && planned < today };
  });

  const lastPlanned = entries.reduce<string | null>(
    (latest, entry) => (entry.planned && (!latest || entry.planned > latest) ? entry.planned : latest),
    null,
  );
  const spanDays = Math.max(1, (dayTime(schedule.target_date) - dayTime(today)) / DAY + 1);
  const perWeek = Math.round((remaining / (spanDays / 7)) * 10) / 10;

  return {
    entries,
    total: topics.length,
    done,
    remaining,
    studyDays: studyDays.length,
    perWeek,
    finish: lastPlanned,
    behind: entries.filter((entry) => entry.behind).length,
  };
}

export type ScheduleBody = { target_date: string; days: number[]; today?: string } | null;

export async function saveSchedule(
  token: string,
  projectId: string,
  schedule: ScheduleBody,
): Promise<unknown> {
  const res = await fetch(`${API_URL}/api/projects/${projectId}/schedule`, {
    method: "PUT",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(schedule),
  });
  if (!res.ok) throw new Error(`Could not save schedule (${res.status})`);
  return res.json();
}
