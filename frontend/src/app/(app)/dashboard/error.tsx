"use client";

import Link from "next/link";

// ponytail: Next 16.2+ `retry` re-fetches the segment, replacing the router.refresh() + reset() pattern.
export default function DashboardError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <div className="mx-auto w-full max-w-2xl px-4 py-16">
      <h1 className="font-marker text-2xl">Something went wrong</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        The server may be waking up after a quiet spell, so give it a moment and try again.
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={retry}
          className="inline-flex rounded-full bg-brand-solid px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-brand-solid-hover"
        >
          Try again
        </button>
        <Link
          href="/dashboard"
          className="inline-flex rounded-full px-4 py-2 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
        >
          Back to dashboard
        </Link>
      </div>
    </div>
  );
}
