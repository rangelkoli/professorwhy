"use client";

import { UserButton, useAuth } from "@clerk/nextjs";
import {
  BookOpen,
  Check,
  ChevronRight,
  ListChecks,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
} from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useId, useState } from "react";

import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  SidebarResizeHandle,
  useSidebar,
} from "@/components/ui/sidebar";

type Topic = {
  id: string;
  title: string;
  status: "done" | "current" | "todo";
};

type Project = {
  id: string;
  title: string;
  topics: Topic[];
};

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

function TopicMark({ status }: { status: Topic["status"] }) {
  if (status === "done") {
    return (
      <span className="flex size-4 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white">
        <Check className="size-2.5" strokeWidth={2.5} />
      </span>
    );
  }

  if (status === "current") {
    return (
      <span className="flex size-4 shrink-0 items-center justify-center rounded-full border-2 border-[#7251FA] bg-sidebar">
        <span className="size-1 rounded-full bg-[#7251FA]" />
      </span>
    );
  }

  return (
    <span className="flex size-4 shrink-0 items-center justify-center rounded-full border border-sidebar-border bg-sidebar">
      <span className="size-1 rounded-full bg-sidebar-foreground/25" />
    </span>
  );
}

export function ProjectSidebar() {
  const { state, isMobile, setOpen, toggleSidebar } = useSidebar();
  const sidebarId = useId();
  const isCollapsed = !isMobile && state === "collapsed";
  const toggleLabel = isMobile ? "Close sidebar" : isCollapsed ? "Expand sidebar" : "Collapse sidebar";
  const [projects, setProjects] = useState<Project[] | null>(null);
  const { getToken } = useAuth();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const token = await getToken();
        if (!token) return;
        const res = await fetch(`${API_URL}/api/projects`, {
          cache: "no-store",
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok) throw new Error(`Could not load projects (${res.status})`);
        const data: { projects: Project[] } = await res.json();
        if (!cancelled) setProjects(data.projects);
      } catch {
        if (!cancelled) setProjects([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [getToken, pathname]);

  return (
    <Sidebar id={sidebarId} collapsible="icon">
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem className="flex items-center gap-1">
            <SidebarMenuButton
              asChild
              size="lg"
              tooltip="professorwhy"
              className="min-w-0 flex-1 group-data-[collapsible=icon]:hidden"
            >
              <Link href="/dashboard" aria-label="professorwhy">
                <Image src="/logo.svg" alt="" width={26} height={26} />
                <span className="truncate font-semibold tracking-tight">
                  professorwhy
                </span>
              </Link>
            </SidebarMenuButton>
            <SidebarMenuButton
              onClick={toggleSidebar}
              aria-label={toggleLabel}
              tooltip={toggleLabel}
              className="size-8 shrink-0 p-2"
            >
              {isCollapsed ? <PanelLeftOpen /> : <PanelLeftClose />}
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>

        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              asChild
              variant="outline"
              aria-label="New project"
              tooltip="New project"
              className="font-medium"
            >
              <Link href="/dashboard/new">
                <Plus />
                <span className="group-data-[collapsible=icon]:hidden">
                  New project
                </span>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>

      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel>Projects</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {projects?.map((project, projectIndex) => {
                const done = project.topics.filter(
                  (topic) => topic.status === "done",
                ).length;

                return (
                  <Collapsible
                    key={project.id}
                    asChild
                    defaultOpen={projectIndex === 0}
                    className="group/project"
                  >
                    <SidebarMenuItem>
                      <SidebarMenuButton
                        asChild
                        isActive={
                          pathname === `/dashboard/projects/${project.id}` &&
                          !searchParams.get("topic")
                        }
                        tooltip={project.title}
                        className="font-medium"
                      >
                        <Link
                          href={`/dashboard/projects/${project.id}`}
                          aria-label={`Open ${project.title} dashboard`}
                          onClick={(event) => {
                            if (isCollapsed) {
                              event.preventDefault();
                              setOpen(true);
                            }
                          }}
                        >
                          <BookOpen />
                          <span className="truncate">{project.title}</span>
                          <span className="ml-auto shrink-0 text-xs tabular-nums text-sidebar-foreground/55 group-data-[collapsible=icon]:hidden">
                            {done}/{project.topics.length}
                          </span>
                        </Link>
                      </SidebarMenuButton>

                      <CollapsibleTrigger asChild>
                        <SidebarMenuAction
                          aria-label={`Toggle ${project.title} topics`}
                          className="text-sidebar-foreground/45"
                        >
                          <ChevronRight className="transition-transform group-data-[state=open]/project:rotate-90" />
                        </SidebarMenuAction>
                      </CollapsibleTrigger>

                      <CollapsibleContent asChild>
                        <SidebarMenuSub>
                          {project.topics.map((topic, index) => (
                            <SidebarMenuSubItem key={topic.id}>
                              <SidebarMenuSubButton
                                asChild
                                isActive={
                                  pathname === `/dashboard/projects/${project.id}` &&
                                  searchParams.get("topic") === topic.id
                                }
                                className="w-full pr-1.5"
                              >
                                <Link
                                  href={`/dashboard/projects/${project.id}?topic=${topic.id}`}
                                  aria-label={`Open ${topic.title} on the whiteboard`}
                                >
                                  <TopicMark status={topic.status} />
                                  <span className="min-w-0 flex-1 truncate">
                                    {topic.title}
                                  </span>
                                  <span className="shrink-0 font-mono text-[11px] text-sidebar-foreground/45">
                                    {String(index + 1).padStart(2, "0")}
                                  </span>
                                </Link>
                              </SidebarMenuSubButton>
                            </SidebarMenuSubItem>
                          ))}
                          <SidebarMenuSubItem>
                            <SidebarMenuSubButton asChild>
                              <button type="button">
                                <ListChecks className="text-sidebar-foreground/55" />
                                <span>Review quiz</span>
                              </button>
                            </SidebarMenuSubButton>
                          </SidebarMenuSubItem>
                        </SidebarMenuSub>
                      </CollapsibleContent>
                    </SidebarMenuItem>
                  </Collapsible>
                );
              })}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>

      <SidebarFooter>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton asChild tooltip="General chat">
              <Link href="/dashboard" aria-label="General chat">
                <MessageSquare />
                <span className="group-data-[collapsible=icon]:hidden">
                  General chat
                </span>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
          <SidebarMenuItem>
            <div className="flex items-center gap-2 px-2 py-1 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:px-0">
              <UserButton />
              <span className="text-sm text-sidebar-foreground/70 group-data-[collapsible=icon]:hidden">
                Account
              </span>
            </div>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>

      <SidebarResizeHandle controls={sidebarId} />
    </Sidebar>
  );
}
