"use client";

import { UserButton } from "@clerk/nextjs";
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
import { useId, useState } from "react";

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

const projects: Project[] = [
  {
    id: "dns",
    title: "Understand DNS",
    topics: [
      { id: "lookup", title: "How lookup works", status: "done" },
      { id: "caching", title: "Caching and reuse", status: "current" },
      { id: "expiry", title: "Expiry and change", status: "todo" },
    ],
  },
  {
    id: "fractions",
    title: "Fractions, properly",
    topics: [
      { id: "parts", title: "Parts of a whole", status: "todo" },
      { id: "equivalent", title: "Equivalent fractions", status: "todo" },
      { id: "compare", title: "Comparing fractions", status: "todo" },
      { id: "operations", title: "Adding and subtracting", status: "todo" },
    ],
  },
];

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
  const [activeTopic, setActiveTopic] = useState("caching");
  return (
    <Sidebar id={sidebarId} collapsible="icon">
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton asChild size="lg" tooltip="professorwhy">
              <Link href="/dashboard" aria-label="professorwhy">
                <Image src="/logo.svg" alt="" width={26} height={26} />
                <span className="truncate font-semibold tracking-tight group-data-[collapsible=icon]:hidden">
                  professorwhy
                </span>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>

        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              onClick={toggleSidebar}
              aria-label={toggleLabel}
              tooltip={toggleLabel}
            >
              {isCollapsed ? <PanelLeftOpen /> : <PanelLeftClose />}
              <span className="group-data-[collapsible=icon]:hidden">
                {toggleLabel}
              </span>
            </SidebarMenuButton>
          </SidebarMenuItem>
          <SidebarMenuItem>
            <SidebarMenuButton
              variant="outline"
              aria-label="New project"
              tooltip="New project"
              className="font-medium"
            >
              <Plus />
              <span className="group-data-[collapsible=icon]:hidden">
                New project
              </span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>

      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel>Projects</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {projects.map((project) => {
                const done = project.topics.filter(
                  (topic) => topic.status === "done",
                ).length;

                return (
                  <Collapsible
                    key={project.id}
                    asChild
                    defaultOpen={project.id === "dns"}
                    className="group/project"
                  >
                    <SidebarMenuItem>
                      <CollapsibleTrigger asChild>
                        <SidebarMenuButton
                          aria-label={project.title}
                          tooltip={project.title}
                          className="font-medium"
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
                          <ChevronRight className="ml-1 size-3.5 shrink-0 text-sidebar-foreground/45 transition-transform group-data-[collapsible=icon]:hidden group-data-[state=open]/project:rotate-90" />
                        </SidebarMenuButton>
                      </CollapsibleTrigger>

                      <CollapsibleContent asChild>
                        <SidebarMenuSub>
                          {project.topics.map((topic, index) => (
                            <SidebarMenuSubItem key={topic.id}>
                              <SidebarMenuSubButton
                                asChild
                                isActive={activeTopic === topic.id}
                                className="w-full pr-1.5"
                              >
                                <button
                                  type="button"
                                  onClick={() => setActiveTopic(topic.id)}
                                >
                                  <TopicMark status={topic.status} />
                                  <span className="min-w-0 flex-1 truncate">
                                    {topic.title}
                                  </span>
                                  <span className="shrink-0 font-mono text-[11px] text-sidebar-foreground/45">
                                    {String(index + 1).padStart(2, "0")}
                                  </span>
                                </button>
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
