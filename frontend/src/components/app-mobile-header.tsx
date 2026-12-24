"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";

import { SidebarTrigger } from "@/components/ui/sidebar";

export function AppMobileHeader() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  if (/^\/dashboard\/projects\/[^/]+$/.test(pathname) && searchParams.get("topic")) return null;

  return (
    <header className="flex h-12 shrink-0 items-center gap-2 border-b border-border px-3 md:hidden">
      <SidebarTrigger id="sidebar-trigger" className="size-10" />
      <Link href="/dashboard" className="font-heading text-base font-semibold tracking-tight">
        professorwhy
      </Link>
    </header>
  );
}
