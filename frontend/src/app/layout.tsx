import type { Metadata, Viewport } from "next";
import { Gabarito, Geist, Geist_Mono, Shantell_Sans } from "next/font/google";

import { ThemeInit } from "@/components/theme-toggle";

// ponytail: the landing page draws in Gabarito and Shantell only, so Geist loads when used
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

// Headings share the landing page's face, so signing in does not change typeface.
const gabarito = Gabarito({
  variable: "--font-gabarito",
  subsets: ["latin"],
});

const description =
  "Ask any question and professorwhy teaches it as a narrated whiteboard lesson, checks what you understood, and schedules reviews so it sticks.";

export const metadata: Metadata = {
  // Unset locally, so Next falls back to its own default origin instead of a hard-coded host.
  metadataBase: process.env.NEXT_PUBLIC_SITE_URL ? new URL(process.env.NEXT_PUBLIC_SITE_URL) : undefined,
  title: { default: "professorwhy", template: "%s · professorwhy" },
  description,
  applicationName: "professorwhy",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  interactiveWidget: "resizes-content",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${geistSans.variable} ${geistMono.variable} ${shantellSans.variable} ${gabarito.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        <ThemeInit />
        {children}
      </body>
    </html>
  );
}
