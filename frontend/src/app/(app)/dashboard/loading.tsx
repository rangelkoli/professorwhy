export default function Loading() {
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-3 px-4 pt-24">
      <div className="h-4 w-24 animate-pulse rounded bg-muted" />
      <div className="h-7 w-2/3 animate-pulse rounded bg-muted" />
      <p role="status" className="text-xs text-muted-foreground">
        Loading…
      </p>
    </div>
  );
}
