import { ClerkProvider } from "@clerk/nextjs";
import { shadcn } from "@clerk/ui/themes";
import { Suspense } from "react";
import type { ReactNode } from "react";

import { SiteHeader } from "@/components/site-header";

import "katex/dist/katex.min.css";
import "./globals.css";

export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <ClerkProvider appearance={{ theme: shadcn }}>
      <Suspense>
        <SiteHeader />
      </Suspense>
      {children}
    </ClerkProvider>
  );
}
