const HOUR = 3_600_000;
const DAY = 24 * HOUR;

export type ReviewDue = Record<string, string>;

// ponytail: a missing or unparsable due time is a legacy done topic, which is due immediately
function dueTime(due: string | null | undefined): number | null {
  if (!due) return null;
  const time = Date.parse(due);
  return Number.isNaN(time) ? null : time;
}

export function isDue(due: string | null | undefined, now = new Date(), slackMs = 0): boolean {
  const time = dueTime(due);
  return time === null || time <= now.getTime() + slackMs;
}

function startOfDay(time: number): number {
  const day = new Date(time);
  day.setHours(0, 0, 0, 0);
  return day.getTime();
}

export function dueLabel(due: string | null | undefined, now = new Date()): string {
  const time = dueTime(due);
  if (time === null) return "Due now";
  const ms = time - now.getTime();

  if (ms <= 0) {
    const late = -ms;
    if (late < HOUR) return "Due now";
    if (late < DAY) return `Overdue ${Math.floor(late / HOUR)}h`;
    return `Overdue ${Math.floor(late / DAY)}d`;
  }
  if (ms < HOUR) return `Due in ${Math.max(1, Math.ceil(ms / 60_000))}m`;
  if (ms < 12 * HOUR) return `Due in ${Math.ceil(ms / HOUR)}h`;

  const days = Math.round((startOfDay(time) - startOfDay(now.getTime())) / DAY);
  if (days <= 0) return "Due today";
  if (days === 1) return "Due tomorrow";
  return `Due in ${days}d`;
}

export function dueCount(reviewDue: ReviewDue | undefined, now = new Date()): number {
  if (!reviewDue) return 0;
  return Object.values(reviewDue).filter((due) => isDue(due, now)).length;
}

export function nextDue(reviewDue: ReviewDue | undefined): string | null {
  let best: string | null = null;
  let bestTime = Infinity;
  for (const due of Object.values(reviewDue ?? {})) {
    const time = dueTime(due) ?? -Infinity;
    if (time < bestTime) {
      best = due;
      bestTime = time;
    }
  }
  return best;
}
