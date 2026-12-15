import { UserButton } from "@clerk/nextjs";
import { MessageSquare } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";

export function AppShell({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-1">
      <aside className="flex w-14 shrink-0 flex-col gap-1 border-r border-border bg-sidebar p-2 md:w-56 md:p-3">
        <Link
          href="/"
          className="mb-2 flex items-center justify-center gap-2 rounded-lg px-2 py-1.5 md:justify-start"
        >
          <Image src="/logo.svg" alt="professorwhy" width={28} height={28} />
          <span className="hidden text-sm font-medium md:inline">
            professorwhy
          </span>
        </Link>
        <span className="hidden px-2 pb-2 text-xs font-medium text-muted-foreground md:block">
          Workspace
        </span>
        <a
          href="/dashboard"
          aria-current="page"
          className="flex items-center gap-2 rounded-lg bg-sidebar-accent px-2 py-1.5 text-sm font-medium text-sidebar-accent-foreground"
        >
          <MessageSquare className="size-4 shrink-0" />
          <span className="hidden md:inline">Chat</span>
        </a>
        <div className="mt-auto flex justify-center px-1 pt-2 md:px-2">
          <UserButton />
        </div>
      </aside>
      <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col p-6">
        {children}
      </main>
    </div>
  );
}
