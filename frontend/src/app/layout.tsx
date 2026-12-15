import { ClerkProvider } from "@clerk/nextjs";
import { shadcn } from "@clerk/ui/themes";
import { Suspense } from "react";

import { SiteHeader } from "@/components/site-header";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { Metadata } from "next";
import { Gabarito, Geist, Geist_Mono, Shantell_Sans } from "next/font/google";
import "./globals.css";

// ponytail: the landing page draws in Gabarito and Shantell only, so the app fonts load when used
const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
  preload: false,
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
  preload: false,
});

const shantellSans = Shantell_Sans({
  variable: "--font-shantell-sans",
  subsets: ["latin"],
});

const gabarito = Gabarito({
  variable: "--font-gabarito",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "professorwhy",
  description: "Next.js + FastAPI + LangGraph starter",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} ${shantellSans.variable} ${gabarito.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        <ClerkProvider appearance={{ theme: shadcn }}>
          <TooltipProvider>
            <Suspense>
              <SiteHeader />
            </Suspense>
            {children}
          </TooltipProvider>
        </ClerkProvider>
      </body>
    </html>
  );
}
