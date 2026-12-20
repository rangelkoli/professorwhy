"use client";

import { UserAvatar, useClerk } from "@clerk/nextjs";
import {
  AudioLines,
  Check,
  ChevronRight,
  ListChecks,
  LayoutDashboard,
  LogOut,
  MessageSquare,
  Network,
  NotebookPen,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
} from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useId, useRef, useSyncExternalStore } from "react";

const noopSubscribe = () => () => {};
const groupListeners = new Set<() => void>();

function subscribeGroups(listener: () => void) {
  groupListeners.add(listener);
  return () => {
    groupListeners.delete(listener);
  };
}

function readGroupsSnapshot() {
  try {
    return localStorage.getItem("pw_project_groups") ?? "{}";
  } catch {
    return "{}";
  }
}

function writeGroups(next: Record<string, boolean>) {
  try {
    localStorage.setItem("pw_project_groups", JSON.stringify(next));
  } catch {
    // Storage may be unavailable; grouping still works for this session.
  }
  for (const listener of groupListeners) listener();
}

import type { Project, Topic } from "@/lib/projects";
import { DueCount } from "@/components/due-label";
import { preloadNoteEditor } from "@/components/project-notes";
import { ProjectIllustration } from "@/components/project-illustration";
import { ProjectLogo } from "@/components/project-logo";
import { ThemeToggle } from "@/components/theme-toggle";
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
      <span className="flex size-4 shrink-0 items-center justify-center rounded-full border-2 border-brand bg-sidebar">
        <span className="size-1 rounded-full bg-brand-solid" />
      </span>
    );
  }

  return (
    <span className="flex size-4 shrink-0 items-center justify-center rounded-full border border-sidebar-foreground/45 bg-sidebar">
      <span className="size-1 rounded-full bg-sidebar-foreground/40" />
    </span>
  );
}

export function ProjectSidebar({ projects }: { projects: Project[] }) {
  const { state, isMobile, openMobile, setOpen, setOpenMobile, toggleSidebar } = useSidebar();
  const { openUserProfile, signOut } = useClerk();
  const sidebarId = useId();
  const isCollapsed = !isMobile && state === "collapsed";
  const toggleLabel = isMobile ? "Close sidebar" : isCollapsed ? "Expand sidebar" : "Collapse sidebar";
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const currentProjectId = pathname.match(/^\/dashboard\/projects\/([^/]+)/)?.[1];
  const isDashboardHome = pathname === "/dashboard";
  const isKnowledge = pathname === "/dashboard/knowledge";
  const isNotes = pathname === "/dashboard/notes";
  const isChat = pathname === "/dashboard/chat";
  const isNew = pathname === "/dashboard/new";
  const mounted = useSyncExternalStore(noopSubscribe, () => true, () => false);
  const rawExpanded = useSyncExternalStore(subscribeGroups, readGroupsSnapshot, () => "{}");
  let expanded: Record<string, boolean> = {};
  try {
    const parsed: unknown = JSON.parse(rawExpanded);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      expanded = parsed as Record<string, boolean>;
    }
  } catch {
    expanded = {};
  }
  const expandedReady = mounted;

  const wasMobileOpen = useRef(false);
  useEffect(() => {
    if (wasMobileOpen.current && !openMobile) {
      document.getElementById("sidebar-trigger")?.focus();
    }
    wasMobileOpen.current = openMobile;
  }, [openMobile]);

  useEffect(() => {
    setOpenMobile(false);
  }, [pathname, searchParams, setOpenMobile]);

  if (/^\/dashboard\/projects\/[^/]+$/.test(pathname) && searchParams.get("topic")) return null;

  return (
    <Sidebar id={sidebarId} collapsible="icon">
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem className="flex h-12 items-center gap-1 rounded-lg px-1 transition-colors group-data-[collapsible=icon]:px-0">
            <SidebarMenuButton
              asChild
              isActive={isDashboardHome && !isCollapsed}
              size="lg"
              className="h-10 min-w-0 flex-1 group-data-[collapsible=icon]:hidden"
            >
              <Link
                href="/dashboard"
                aria-label="professorwhy dashboard"
                aria-current={isDashboardHome ? "page" : undefined}
              >
                <Image src="/logo.svg" alt="" width={26} height={26} />
                <span className="truncate font-semibold tracking-tight">
                  professorwhy
                </span>
              </Link>
            </SidebarMenuButton>
            <SidebarMenuButton
              onClick={toggleSidebar}
              aria-label={toggleLabel}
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
              isActive={isNew}
              className="font-medium"
            >
              <Link href="/dashboard/new" aria-current={isNew ? "page" : undefined}>
                <Plus />
                <span className="group-data-[collapsible=icon]:hidden">
                  New project
                </span>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
          <SidebarMenuItem>
            <SidebarMenuButton
              asChild
              aria-label="All You Need to Know"
              tooltip="All You Need to Know"
              isActive={isKnowledge}
              className="font-medium"
            >
              <Link
                href="/dashboard/knowledge"
                aria-current={isKnowledge ? "page" : undefined}
              >
                <Network />
                <span className="group-data-[collapsible=icon]:hidden">
                  All You Need to Know
                </span>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
          <SidebarMenuItem>
            <SidebarMenuButton
              asChild
              aria-label="Notes"
              tooltip="Notes"
              isActive={isNotes}
              className="font-medium"
            >
              <Link
                href="/dashboard/notes"
                aria-current={isNotes ? "page" : undefined}
                onPointerEnter={preloadNoteEditor}
                onFocus={preloadNoteEditor}
              >
                <NotebookPen />
                <span className="group-data-[collapsible=icon]:hidden">Notes</span>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
          <SidebarMenuItem>
            <SidebarMenuButton asChild aria-label="Live whiteboard" tooltip="Live whiteboard" isActive={pathname === "/dashboard/live"} className="font-medium">
              <Link href="/dashboard/live" aria-current={pathname === "/dashboard/live" ? "page" : undefined}>
                <AudioLines />
                <span className="group-data-[collapsible=icon]:hidden">Live whiteboard</span>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
          <SidebarMenuItem className="hidden group-data-[collapsible=icon]:block">
            <SidebarMenuButton asChild tooltip="Overview" isActive={isDashboardHome}>
              <Link
                href="/dashboard"
                aria-label="Overview"
                aria-current={isDashboardHome ? "page" : undefined}
              >
                <LayoutDashboard />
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
              {projects.length === 0 && (
                <p className="px-2 py-1.5 text-xs text-sidebar-foreground/70 group-data-[collapsible=icon]:hidden">
                  No projects yet
                </p>
              )}
              {projects.map((project, projectIndex) => {
                const done = project.topics.filter(
                  (topic) => topic.status === "done",
                ).length;
                const isCurrentProject = currentProjectId === project.id;
                const nextTopic = project.topics.find(
                  (topic) => topic.status !== "done",
                );
                const isReview =
                  pathname === `/dashboard/projects/${project.id}/review`;
                const defaultOpen =
                  isCurrentProject || (projectIndex === 0 && !currentProjectId);
                const isOpen = expandedReady
                  ? (expanded[project.id] ?? defaultOpen)
                  : defaultOpen;

                return (
                  <Collapsible
                    key={project.id}
                    asChild
                    open={isOpen}
                    onOpenChange={(next) => writeGroups({ ...expanded, [project.id]: next })}
                    className="group/project"
                  >
                    <SidebarMenuItem>
                      <SidebarMenuButton
                        asChild
                        isActive={
                          isCurrentProject &&
                          (!searchParams.get("topic") || isCollapsed)
                        }
                        tooltip={project.title}
                        className="font-medium"
                      >
                        <Link
                          href={`/dashboard/projects/${project.id}`}
                          title={project.title}
                          aria-label={`Open ${project.title} dashboard`}
                          aria-current={
                            isCurrentProject &&
                            !searchParams.get("topic") &&
                            !isReview
                              ? "page"
                              : undefined
                          }
                          onClick={(event) => {
                            if (isCollapsed) {
                              event.preventDefault();
                              setOpen(true);
                            }
                          }}
                        >
                          <ProjectIllustration
                            projectId={project.id}
                            alt=""
                            className="size-4 shrink-0 overflow-hidden rounded-[3px]"
                            fallback={
                              <ProjectLogo
                                projectId={project.id}
                                title={project.title}
                                logo={project.logo}
                              />
                            }
                          />
                          <span className="truncate">{project.title}</span>
                          <span className="ml-auto shrink-0 text-[11px] tabular-nums text-sidebar-foreground/65 group-data-[collapsible=icon]:hidden">
                            {done}/{project.topics.length}
                          </span>
                          <DueCount
                            reviewDue={project.review_due}
                            className="flex h-4 min-w-4 shrink-0 items-center justify-center rounded-full bg-brand-solid px-1 text-[10px] font-medium tabular-nums text-white group-data-[collapsible=icon]:hidden"
                          />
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
                                className="w-full pr-2"
                              >
                                <Link
                                  href={`/dashboard/projects/${project.id}?topic=${topic.id}`}
                                  title={topic.title}
                                  aria-label={`Open ${topic.title} on the whiteboard`}
                                  aria-current={
                                    pathname === `/dashboard/projects/${project.id}` &&
                                    searchParams.get("topic") === topic.id
                                      ? "page"
                                      : undefined
                                  }
                                >
                                  <TopicMark
                                    status={
                                      topic.status === "done"
                                        ? "done"
                                        : topic.id === nextTopic?.id
                                          ? "current"
                                          : "todo"
                                    }
                                  />
                                  <span className="min-w-0 flex-1 truncate">
                                    {topic.title}
                                  </span>
                                  <span className="shrink-0 font-mono text-[11px] text-sidebar-foreground/65">
                                    {String(index + 1).padStart(2, "0")}
                                  </span>
                                </Link>
                              </SidebarMenuSubButton>
                            </SidebarMenuSubItem>
                          ))}
                          <SidebarMenuSubItem>
                            <SidebarMenuSubButton asChild isActive={isReview} className="w-full">
                              <Link
                                href={`/dashboard/projects/${project.id}/review${
                                  currentProjectId === project.id && searchParams.get("topic")
                                    ? `?topic=${encodeURIComponent(searchParams.get("topic") ?? "")}`
                                    : ""
                                }`}
                                aria-current={isReview ? "page" : undefined}
                              >
                                <ListChecks className="!text-sidebar-foreground/55" />
                                <span className="min-w-0 flex-1 truncate">Review quiz</span>
                                <DueCount
                                  reviewDue={project.review_due}
                                  className="flex h-4 min-w-4 shrink-0 items-center justify-center rounded-full bg-brand-solid px-1 text-[10px] font-medium tabular-nums text-white"
                                />
                              </Link>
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

      <SidebarFooter className="border-t border-sidebar-border">
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              asChild
              aria-label="Chat"
              tooltip="Chat"
              isActive={isChat}
              className="font-medium"
            >
              <Link
                href="/dashboard/chat"
                aria-current={isChat ? "page" : undefined}
              >
                <MessageSquare />
                <span className="group-data-[collapsible=icon]:hidden">Chat</span>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
          <SidebarMenuItem>
            <div className="flex items-center gap-1 group-data-[collapsible=icon]:flex-col">
              <button
                type="button"
                onClick={() => openUserProfile()}
                aria-label="Open account settings"
                className="flex h-8 min-w-0 flex-1 items-center gap-1 rounded-md px-1 text-left hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-sidebar-ring focus-visible:outline-none group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:px-0"
              >
                {mounted ? (
                  <UserAvatar appearance={{ elements: { avatarBox: "size-6!" } }} />
                ) : (
                  <span aria-hidden="true" className="size-6 shrink-0 rounded-full bg-muted" />
                )}
                <span className="truncate text-sm text-sidebar-foreground/70 group-data-[collapsible=icon]:hidden">
                  Account
                </span>
              </button>
              <ThemeToggle className="size-8 text-sidebar-foreground/60 hover:bg-sidebar-accent hover:text-sidebar-foreground focus-visible:ring-sidebar-ring" />
              <button
                type="button"
                onClick={() => signOut({ redirectUrl: "/" })}
                aria-label="Sign out"
                title="Sign out"
                className="flex size-8 shrink-0 items-center justify-center rounded-md text-sidebar-foreground/60 hover:bg-sidebar-accent hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring focus-visible:outline-none"
              >
                <LogOut className="size-4" />
              </button>
            </div>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>

      <SidebarResizeHandle controls={sidebarId} />
    </Sidebar>
  );
}
