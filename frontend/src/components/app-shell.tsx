import { cookies } from "next/headers";
import Link from "next/link";
import type { ReactNode } from "react";

import { ProjectSidebar } from "@/components/project-sidebar";
import { SidebarInset, SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { TooltipProvider } from "@/components/ui/tooltip";
import { loadProjects } from "@/lib/projects";

export async function AppShell({ children }: { children: ReactNode }) {
  const [preferences, projects] = await Promise.all([cookies(), loadProjects().catch(() => [])]);
  const savedWidth = Number(preferences.get("sidebar_width")?.value);

  return (
    <TooltipProvider>
      <SidebarProvider
        defaultOpen={preferences.get("sidebar_state")?.value !== "false"}
        defaultWidth={Number.isFinite(savedWidth) && savedWidth > 0 ? savedWidth : undefined}
      >
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[100] focus:rounded-full focus:bg-background focus:px-3 focus:py-1.5 focus:text-sm focus:shadow"
        >
          Skip to content
        </a>
        <ProjectSidebar projects={projects} />
        <SidebarInset id="main-content" tabIndex={-1} className="has-data-[project-canvas]:h-dvh has-data-[project-canvas]:overflow-hidden">
          <header className="flex h-12 shrink-0 items-center gap-2 border-b border-border px-3 md:hidden">
            <SidebarTrigger id="sidebar-trigger" className="size-10" />
            <Link href="/dashboard" className="text-sm font-semibold tracking-tight">
              professorwhy
            </Link>
          </header>
          <div className="flex w-full flex-1 flex-col p-6 has-data-[project-canvas]:min-h-0 has-data-[project-canvas]:p-0 has-data-[dashboard-shell]:p-0">{children}</div>
        </SidebarInset>
      </SidebarProvider>
    </TooltipProvider>
  );
}
