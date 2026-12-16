"use client";

import { PanelLeft } from "lucide-react";
import { useState, type ReactNode } from "react";

import { ChatListSidebar } from "@/components/chat-list-sidebar";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useIsMobile } from "@/hooks/use-mobile";

export function ChatShell({ children }: { children: ReactNode }) {
  const isMobile = useIsMobile();
  const [open, setOpen] = useState(false);

  return (
    <div data-dashboard-shell className="flex min-h-0 flex-1">
      {!isMobile && <ChatListSidebar />}
      <div className="flex min-w-0 flex-1 flex-col">
        {isMobile && (
          <div className="sticky top-0 z-10 flex h-11 shrink-0 items-center border-b border-border bg-background px-2">
            <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(true)}>
              <PanelLeft />
              Chats
            </Button>
          </div>
        )}
        {children}
      </div>
      {isMobile && (
        <Sheet open={open} onOpenChange={setOpen}>
          <SheetContent side="left" className="w-[280px] max-w-[85vw] gap-0 p-0 sm:max-w-[280px]">
            <SheetHeader className="sr-only">
              <SheetTitle>Chats</SheetTitle>
            </SheetHeader>
            <ChatListSidebar onNavigate={() => setOpen(false)} />
          </SheetContent>
        </Sheet>
      )}
    </div>
  );
}
