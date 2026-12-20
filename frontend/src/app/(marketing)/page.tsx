import type { Metadata, Viewport } from "next";
import type { CSSProperties } from "react";
import Link from "next/link";

import { Brand } from "@/components/landing/brand";
import { Demos } from "@/components/landing/demos";
import { Lesson } from "@/components/landing/lesson";
import { LessonCheck } from "@/components/landing/lesson-check";
import { Motion } from "@/components/landing/motion";
import { Scene } from "@/components/landing/scene";
import { Start } from "@/components/landing/start";
import { Tour } from "@/components/landing/tour";

const title = "professorwhy · AI tutor that explains anything on a whiteboard";
const description =
  "Ask any question and professorwhy teaches it as a narrated whiteboard lesson, checks what you understood, and schedules reviews so it sticks.";

export const metadata: Metadata = {
  title: { absolute: title },
  description,
  // A relative canonical or og:url is invalid, so both appear only once the site's origin is known.
  ...(process.env.NEXT_PUBLIC_SITE_URL && { alternates: { canonical: "/" } }),
  openGraph: {
    type: "website",
    ...(process.env.NEXT_PUBLIC_SITE_URL && { url: "/" }),
    siteName: "professorwhy",
    title,
    description,
  },
  twitter: { card: "summary_large_image", title, description },
};

const structuredData = {
  "@context": "https://schema.org",
  "@type": "WebApplication",
  name: "professorwhy",
  description,
  applicationCategory: "EducationalApplication",
  operatingSystem: "Web",
  ...(process.env.NEXT_PUBLIC_SITE_URL && { url: process.env.NEXT_PUBLIC_SITE_URL }),
};

export const viewport: Viewport = {
  themeColor: "#b9d1f6",
};

type Star = {
  x: number;
  y: number;
  up?: boolean;
  ask: string;
  // The first and last labels sit on the container's edges, so they are anchored inward instead of centred.
  anchor?: "start" | "end";
  // Phones show three stars only, on their own positions. A star without one is hidden there.
  mobile?: { x: number; y: number };
};

// Left to right across the night sky. x and y are percentages of the sky, and the same points draw the line between them.
const stars: Star[] = [
  { x: 7, y: 76, ask: "Why is the sky blue?", anchor: "start" },
  { x: 24, y: 30, up: true, ask: "How do vaccines work?", mobile: { x: 32, y: 24 } },
  { x: 42, y: 70, ask: "What is entropy?" },
  { x: 59, y: 24, up: true, ask: "What causes the tides?", mobile: { x: 66, y: 50 } },
  { x: 77, y: 66, ask: "How do planes stay up?" },
  { x: 93, y: 30, up: true, ask: "Why do cats purr?", anchor: "end", mobile: { x: 30, y: 76 } },
];

export default function Home() {
  return (
    <div className="landing">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData) }} />
      {/* Gives every hand-drawn SVG on the page its wobble. */}
      <svg className="defs" aria-hidden="true">
        <filter id="rough" x="-10%" y="-10%" width="120%" height="120%">
          <feTurbulence type="fractalNoise" baseFrequency=".02" numOctaves="1" seed="7" result="noise" />
          <feDisplacementMap in="SourceGraphic" in2="noise" scale="4" xChannelSelector="R" yChannelSelector="G" />
        </filter>
        {/* Moonlight: turns the daytime painting into shades of night blue. */}
        <filter id="moonlight" colorInterpolationFilters="sRGB">
          <feColorMatrix values=".1 .2 .08 0 -.03  .15 .28 .12 0 -.02  .2 .4 .2 0 .05  0 0 0 1 0" />
        </filter>
      </svg>
      <Motion />
      <header id="top" className="wrap">
        <Brand />
        <nav aria-label="Primary">
          <a href="#how-it-works">What it does</a>
          <a href="#demos">Demos</a>
          <Link href="/sign-in">Sign in</Link>
        </nav>
      </header>
      <main>
        <section className="hero">
          <div className="pitch wrap">
            <h1>Ask why.<br />See it drawn.</h1>
            <p>professorwhy is an AI tutor for any topic. It plans a course, teaches each step as a narrated whiteboard lesson, checks what you understood, and brings it back for review before you forget.</p>
            <Start note="Free to start. The demos need no account." />
          </div>
          <Lesson />
        </section>
        <LessonCheck />
        <Tour />
        <Demos />
        <section className="night" data-reveal>
          <div className="stars wrap" aria-hidden="true">
            <svg viewBox="0 0 100 100" preserveAspectRatio="none"><path d={"M" + stars.map(({ x, y }) => `${x} ${y}`).join("L")} /></svg>
            {stars.map(({ x, y, up, ask, anchor, mobile }) => (
              <span
                key={ask}
                className={[up && "up", anchor && `edge-${anchor}`, mobile && "sm"].filter(Boolean).join(" ") || undefined}
                style={{ "--x": `${x}%`, "--y": `${y}%`, "--mx": mobile && `${mobile.x}%`, "--my": mobile && `${mobile.y}%` } as CSSProperties}
              >
                {ask}
              </span>
            ))}
          </div>
          <div className="wrap">
            <h2>What will you ask first?</h2>
            <Start note="Ask your first why, or try a demo first." />
          </div>
          <Scene sizes="(max-width: 640px) 300vw, (max-width: 1200px) 120vw, 105vw" />
        </section>
      </main>
      <footer>
        <div className="wrap">
          <Brand />
          <nav aria-label="Footer">
            <a href="#lesson">Sample lesson</a>
            <a href="#check">Quiz</a>
            <a href="#how-it-works">What it does</a>
            <a href="#demos">Demos</a>
          </nav>
          <small>© professorwhy</small>
        </div>
      </footer>
    </div>
  );
}
