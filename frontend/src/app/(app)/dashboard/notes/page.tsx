import type { Metadata } from "next";
import { auth } from "@clerk/nextjs/server";
import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";

import { NotesProjectSwitcher } from "@/components/notes-project-switcher";
import { ProjectLogo } from "@/components/project-logo";
import { ProjectNotes } from "@/components/project-notes";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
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
      <h1 id="notes-heading" className="text-3xl font-semibold tracking-tight">
        Notes
      </h1>
      <p className="mt-1 mb-6 text-sm text-muted-foreground">
        One continuous note per project, with a heading for every lesson.
      </p>

      {!selected ? (
        <Empty className="rounded-2xl bg-card px-6 py-14 ring-1 ring-foreground/10">
          <EmptyHeader>
            <EmptyTitle className="text-lg font-semibold">Nothing to take notes on yet</EmptyTitle>
            <EmptyDescription>
              Start a project and its notes appear here, already split into a section for every lesson.
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button asChild className="h-10 px-4">
              <Link href="/dashboard/new">
                Start a project
                <ArrowRight />
              </Link>
            </Button>
          </EmptyContent>
        </Empty>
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
                  <h2 className="text-xl font-semibold text-balance">{selected.title}</h2>
                  {selected.goal && (
                    <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">{selected.goal}</p>
                  )}
                  {total > 0 && (
                    <p className="mt-2 text-sm text-muted-foreground tabular-nums">
                      {total} {total === 1 ? "lesson" : "lessons"}
                      <span aria-hidden="true"> · </span>
                      <span className="text-success">{done} done</span>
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
