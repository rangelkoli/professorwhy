"use client";

import Link from "next/link";

import { Button } from "@/components/ui/button";

// ponytail: Next 16.2+ `retry` re-fetches the segment, replacing the router.refresh() + reset() pattern.
export default function DashboardError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <div className="mx-auto w-full max-w-2xl px-4 py-16">
      <h1 className="text-3xl font-semibold tracking-tight">Something went wrong</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        The server may be waking up after a quiet spell, so give it a moment and try again.
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <Button size="lg" onClick={retry}>
          Try again
        </Button>
        <Button asChild size="lg" variant="ghost">
          <Link href="/dashboard">Back to dashboard</Link>
        </Button>
      </div>
    </div>
  );
}
