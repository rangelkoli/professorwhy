"use client";

import Link from "next/link";

import { ProjectLogo } from "@/components/project-logo";
import { Button } from "@/components/ui/button";
import type { Project } from "@/lib/projects";

export function NotesProjectSwitcher({ projects, selectedId }: { projects: Project[]; selectedId: string }) {
  return (
    <nav aria-label="Project notes" className="-mx-1 mb-4 overflow-x-auto px-1 pb-1 [scrollbar-width:thin]">
      <ul className="inline-flex gap-1">
        {projects.map((item) => {
          const on = item.id === selectedId;
          return (
            <li key={item.id} className="shrink-0">
              <Button asChild variant={on ? "secondary" : "ghost"} className="max-w-56">
                <Link
                  ref={on ? (link) => link?.scrollIntoView({ block: "nearest", inline: "nearest" }) : undefined}
                  href={`/dashboard/notes?project=${item.id}`}
                  aria-current={on ? "true" : undefined}
                >
                  <ProjectLogo projectId={item.id} title={item.title} logo={item.logo} />
                  <span className="truncate">{item.title}</span>
                </Link>
              </Button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
