import type { Metadata } from "next";
import { Gabarito, Geist, Geist_Mono, Shantell_Sans } from "next/font/google";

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
  // Unset locally, so Next falls back to its own default origin instead of a hard-coded host.
  metadataBase: process.env.NEXT_PUBLIC_SITE_URL ? new URL(process.env.NEXT_PUBLIC_SITE_URL) : undefined,
  title: { default: "professorwhy", template: "%s · professorwhy" },
  description:
    "professorwhy explains your question step by step on a whiteboard, then quizzes you on what stuck.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} ${shantellSans.variable} ${gabarito.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
