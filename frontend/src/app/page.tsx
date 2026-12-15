import { auth } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";
import Link from "next/link";

import { Button } from "@/components/ui/button";

// ponytail: auth() needs the request, so this route can't prerender
export const instant = false;

const POINTS = [
  {
    title: "Reasoning first",
    body: "Answers come with the why: the steps, the assumptions, the parts that are easy to miss.",
  },
  {
    title: "One saved thread",
    body: "Every conversation is kept to your account, so you can pick up the train of thought later.",
  },
  {
    title: "Ask anything",
    body: "Math, code, history, a stubborn question from class — no setup, just a prompt.",
  },
];

export default async function Home() {
  const { userId } = await auth();
  if (userId) redirect("/dashboard");

  return (
    <main className="flex-1">
      <section className="mx-auto grid w-full max-w-6xl items-center gap-14 px-6 py-20 md:grid-cols-[1.05fr_0.95fr] md:py-28">
        <div>
          <h1 className="text-balance text-5xl font-semibold tracking-tight md:text-6xl">
            Understand the why, not just the answer.
          </h1>
          <p className="mt-6 max-w-md text-pretty text-lg text-muted-foreground">
            professorwhy is a tutor that walks you through the reasoning behind
            an answer — so the next one is yours to solve.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Button asChild size="lg">
              <Link href="/sign-up">Start asking</Link>
            </Button>
            <Button asChild size="lg" variant="outline">
              <Link href="/sign-in">Sign in</Link>
            </Button>
          </div>
        </div>

        <div
          aria-hidden
          className="rounded-2xl border border-border bg-card p-4 shadow-sm"
        >
          <div className="flex items-center gap-2 border-b border-border pb-3">
            <span className="size-2 rounded-full bg-muted-foreground/40" />
            <span className="size-2 rounded-full bg-muted-foreground/40" />
            <span className="size-2 rounded-full bg-muted-foreground/40" />
            <span className="ml-2 text-xs text-muted-foreground">
              professorwhy
            </span>
          </div>
          <div className="space-y-4 pt-4 text-sm">
            <p className="ml-auto w-fit max-w-[85%] rounded-lg bg-primary px-3 py-2 text-primary-foreground">
              Why does the sky look red at sunset?
            </p>
            <p className="max-w-[90%] whitespace-pre-wrap text-muted-foreground">
              Short answer: the light takes a longer path through the
              atmosphere. Rayleigh scattering removes blue first, so what
              reaches your eye near the horizon is the red end of the spectrum.
            </p>
            <p className="max-w-[90%] whitespace-pre-wrap text-muted-foreground">
              Try it: same sun, thicker air — the colour shifts.
            </p>
          </div>
        </div>
      </section>

      <section className="border-t border-border">
        <div className="mx-auto grid w-full max-w-6xl gap-8 px-6 py-16 md:grid-cols-3">
          {POINTS.map((point) => (
            <div key={point.title}>
              <h2 className="text-sm font-semibold">{point.title}</h2>
              <p className="mt-2 text-sm text-muted-foreground">{point.body}</p>
            </div>
          ))}
        </div>
      </section>
    </main>
  );
}
