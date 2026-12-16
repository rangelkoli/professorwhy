"use client";

import Link from "next/link";

import { ProjectLogo } from "@/components/project-logo";
import type { Project } from "@/lib/projects";

export function NotesProjectSwitcher({ projects, selectedId }: { projects: Project[]; selectedId: string }) {
  return (
    <nav aria-label="Project notes" className="-mx-1 mb-4 overflow-x-auto px-1 pb-1 [scrollbar-width:thin]">
      <ul className="inline-flex gap-1 rounded-full border border-border bg-muted/40 p-1 text-xs">
        {projects.map((item) => {
          const on = item.id === selectedId;
          return (
            <li key={item.id} className="shrink-0">
              <Link
                ref={on ? (link) => link?.scrollIntoView({ block: "nearest", inline: "nearest" }) : undefined}
                href={`/dashboard/notes?project=${item.id}`}
                aria-current={on ? "page" : undefined}
                className={`flex min-h-8 max-w-56 items-center gap-1.5 rounded-full py-1.5 pr-3 pl-2 sm:min-h-0 sm:py-1 font-medium transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none ${
                  on
                    ? "bg-card text-foreground shadow-[0_1px_2px_rgba(0,0,0,0.04)]"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <ProjectLogo projectId={item.id} title={item.title} logo={item.logo} />
                <span className="truncate">{item.title}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
