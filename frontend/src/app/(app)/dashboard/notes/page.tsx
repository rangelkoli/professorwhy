import type { Metadata } from "next";
import { auth } from "@clerk/nextjs/server";
import { ArrowRight, NotebookPen } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";

import { NotesProjectSwitcher } from "@/components/notes-project-switcher";
import { ProjectLogo } from "@/components/project-logo";
import { ProjectNotes } from "@/components/project-notes";
import { Button } from "@/components/ui/button";
import { loadProjects } from "@/lib/projects";

export const metadata: Metadata = { title: "Notes" };

// ponytail: auth() needs the request, so this route can't prerender
export const instant = false;

export default async function NotesPage({
  searchParams,
}: {
  searchParams: Promise<{ project?: string | string[] }>;
}) {
  const { userId } = await auth();
  if (!userId) redirect("/sign-in");

  const [projects, { project }] = await Promise.all([
    loadProjects().catch(() => []),
    searchParams,
  ]);
  const wanted = typeof project === "string" ? project : null;
  const selected = projects.find((item) => item.id === wanted) ?? projects[0];
  const total = selected?.topics.length ?? 0;
  const done = selected?.topics.filter((topic) => topic.status === "done").length ?? 0;

  return (
    <section aria-labelledby="notes-heading" className="notes-page mx-auto w-full max-w-3xl">
      <h1 id="notes-heading" className="text-2xl font-semibold tracking-tight">
        Notes
      </h1>
      <p className="mt-0.5 mb-6 text-sm text-muted-foreground">
        One continuous note per project, with a heading for every lesson.
      </p>

      {!selected ? (
        <div className="flex flex-col items-center rounded-xl bg-card px-6 py-14 text-center ring-1 ring-foreground/10">
          <span className="flex size-11 items-center justify-center rounded-full bg-brand/10 text-brand">
            <NotebookPen aria-hidden="true" className="size-5" />
          </span>
          <p className="mt-4 font-marker text-lg leading-snug">Nothing to take notes on yet</p>
          <p className="mt-1 max-w-sm text-sm text-muted-foreground">
            Start a project and its notes appear here, already split into a section for every lesson.
          </p>
          <Button asChild size="lg" className="mt-5 bg-brand-solid text-white hover:bg-brand-solid-hover">
            <Link href="/dashboard/new">
              Start a project
              <ArrowRight />
            </Link>
          </Button>
        </div>
      ) : (
        <>
          {projects.length > 1 && (
            <NotesProjectSwitcher projects={projects} selectedId={selected.id} />
          )}

          <ProjectNotes
            key={selected.id}
            projectId={selected.id}
            heading={
              <header className="flex items-start gap-3 px-5 pt-5 pb-4 sm:px-14 sm:pt-7">
                <ProjectLogo
                  projectId={selected.id}
                  title={selected.title}
                  logo={selected.logo}
                  className="mt-0.5 size-7 shrink-0"
                />
                <div className="min-w-0 flex-1">
                  <h2 className="font-marker text-xl leading-snug text-balance">{selected.title}</h2>
                  {selected.goal && (
                    <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">{selected.goal}</p>
                  )}
                  {total > 0 && (
                    <p className="mt-2 text-xs text-muted-foreground tabular-nums">
                      {total} {total === 1 ? "lesson" : "lessons"}
                      <span aria-hidden="true"> · </span>
                      <span className="text-emerald-700 dark:text-emerald-400">{done} done</span>
                    </p>
                  )}
                </div>
              </header>
            }
          />
        </>
      )}
    </section>
  );
}
