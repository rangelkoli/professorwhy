import { cookies } from "next/headers";
import type { ReactNode } from "react";

import { ProjectSidebar } from "@/components/project-sidebar";
import { SidebarInset, SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";

export async function AppShell({ children }: { children: ReactNode }) {
  const preferences = await cookies();
  const savedWidth = Number(preferences.get("sidebar_width")?.value);

  return (
    <SidebarProvider
      defaultOpen={preferences.get("sidebar_state")?.value !== "false"}
      defaultWidth={Number.isFinite(savedWidth) && savedWidth > 0 ? savedWidth : undefined}
    >
      <ProjectSidebar />
      <SidebarInset>
        <header className="flex h-12 items-center gap-2 border-b border-border px-3 md:hidden">
          <SidebarTrigger />
          <span className="text-sm font-medium">professorwhy</span>
        </header>
        <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col p-6">
          {children}
        </div>
      </SidebarInset>
    </SidebarProvider>
  );
}
