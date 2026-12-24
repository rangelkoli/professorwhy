import { ClerkProvider } from "@clerk/nextjs";
import { shadcn } from "@clerk/ui/themes";
import { Suspense } from "react";
import type { Metadata } from "next";
import type { ReactNode } from "react";

import { SiteHeader } from "@/components/site-header";

import "katex/dist/katex.min.css";
import "./globals.css";

// Signed-in surfaces and QA pages are private, so only the landing page is indexed.
export const metadata: Metadata = { robots: { index: false, follow: false } };

export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <ClerkProvider
      appearance={{
        theme: shadcn,
        variables: {
          colorInput: "var(--card)",
          colorInputForeground: "var(--foreground)",
        },
      }}
    >
      <Suspense>
        <SiteHeader />
      </Suspense>
      {children}
    </ClerkProvider>
  );
}
