"use client";

import { useCallback, useSyncExternalStore } from "react";

import { dueCount, dueLabel, type ReviewDue } from "@/lib/review";

// ponytail: a minute tick keeps labels fresh without per-component timers
function useMinuteTick() {
  return useCallback((notify: () => void) => {
    const id = setInterval(notify, 60_000);
    return () => clearInterval(id);
  }, []);
}

// The server snapshot is empty so the first client render matches the server HTML.
export function DueLabel({
  due,
  className,
}: {
  due: string | null | undefined;
  className?: string;
}) {
  const subscribe = useMinuteTick();
  const label = useSyncExternalStore(
    subscribe,
    () => dueLabel(due),
    () => "",
  );
  return <span className={className}>{label}</span>;
}

export function DueCount({
  reviewDue,
  className,
}: {
  reviewDue: ReviewDue | undefined;
  className?: string;
}) {
  const subscribe = useMinuteTick();
  const count = useSyncExternalStore(
    subscribe,
    () => dueCount(reviewDue),
    () => 0,
  );
  if (count === 0) return null;
  return (
    <span className={className}>
      <span aria-hidden="true">{count}</span>
      <span className="sr-only">{count} due for revision</span>
    </span>
  );
}
