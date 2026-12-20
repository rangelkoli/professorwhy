import Link from "next/link";

export default function ProjectNotFound() {
  return (
    <div className="mx-auto w-full max-w-2xl px-4 py-16">
      <h1 className="font-marker text-2xl">Not found</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        This project or topic does not exist. It may have been deleted or renamed.
      </p>
      <Link
        href="/dashboard"
        className="mt-4 inline-flex rounded-full bg-brand-solid px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-brand-solid-hover"
      >
        Back to dashboard
      </Link>
    </div>
  );
}
