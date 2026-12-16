export default function DashboardLoading() {
  return (
    <div data-dashboard-shell className="flex flex-1 flex-col px-4 sm:px-6" aria-busy="true">
      <div className="mx-auto flex w-full max-w-3xl flex-col pt-6 md:pt-8">
        <div className="h-3 w-12 animate-pulse rounded bg-muted" />
        <div className="mt-1.5 h-7 w-32 animate-pulse rounded bg-muted" />
        <div className="mt-1.5 h-4 w-64 animate-pulse rounded bg-muted" />
        <div className="mt-6 h-[68px] animate-pulse rounded-2xl bg-muted" />
        <div className="mt-7 mb-3 h-4 w-28 animate-pulse rounded bg-muted" />
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
          <div className="h-36 animate-pulse rounded-2xl bg-muted" />
          <div className="h-36 animate-pulse rounded-2xl bg-muted" />
        </div>
        <p role="status" className="sr-only">
          Loading
        </p>
      </div>
    </div>
  );
}
