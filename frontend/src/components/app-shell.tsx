import { cookies } from "next/headers";
import type { ReactNode } from "react";

import { AppMobileHeader } from "@/components/app-mobile-header";
import { ProjectSidebar } from "@/components/project-sidebar";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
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
        <SidebarInset id="main-content" tabIndex={-1} className="has-active-canvas:h-dvh has-active-canvas:overflow-hidden">
          <AppMobileHeader />
          <div className="flex w-full flex-1 flex-col p-6 has-active-canvas:min-h-0 has-active-canvas:p-0 has-data-[dashboard-shell]:p-0">{children}</div>
        </SidebarInset>
      </SidebarProvider>
    </TooltipProvider>
  );
}
