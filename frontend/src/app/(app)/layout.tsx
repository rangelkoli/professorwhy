import { ClerkProvider } from "@clerk/nextjs";
import { shadcn } from "@clerk/ui/themes";
import { Suspense } from "react";
import type { ReactNode } from "react";

import { SiteHeader } from "@/components/site-header";
import { TooltipProvider } from "@/components/ui/tooltip";

import "./globals.css";

export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <ClerkProvider appearance={{ theme: shadcn }}>
      <TooltipProvider>
        <Suspense>
          <SiteHeader />
        </Suspense>
        {children}
      </TooltipProvider>
    </ClerkProvider>
  );
}
