"use client";

import { ChevronLeft, ChevronRight, Layers, X } from "lucide-react";
import { useId, useState } from "react";

import { ProjectIllustration } from "@/components/project-illustration";
import { Button } from "@/components/ui/button";
import type { PracticeCard } from "@/lib/revision";

export function PracticeFlashcards({
  projectId,
  cards,
}: {
  projectId: string;
  cards: PracticeCard[];
}) {
  const [session, setSession] = useState<{ index: number; revealed: boolean } | null>(null);
  const id = useId();
  const panelId = `${id}-panel`;
  const answerId = `${id}-answer`;
  const card = session ? cards[session.index] : undefined;

  function move(index: number) {
    if (index >= 0 && index < cards.length) setSession({ index, revealed: false });
  }

  return (
    <section
      aria-labelledby={`${id}-title`}
      className="mt-6 rounded-2xl border border-brand/25 bg-brand/5 p-3 sm:p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-brand/10 text-brand">
            <Layers className="size-4" aria-hidden="true" />
          </span>
          <div>
            <h2 id={`${id}-title`} className="text-sm font-semibold">Flashcard practice</h2>
            <p className="text-xs text-muted-foreground">
              {cards.length} {cards.length === 1 ? "card" : "cards"} · Ungraded
            </p>
          </div>
        </div>
        <Button
          type="button"
          variant="outline"
          aria-expanded={Boolean(card)}
          aria-controls={panelId}
          onClick={() => setSession(card ? null : { index: 0, revealed: false })}
        >
          {card ? <><X aria-hidden="true" /> Close practice</> : "Practice cards"}
        </Button>
      </div>

      <div id={panelId} hidden={!card}>
        {session && card && (
          <>
            <div className="mt-3 rounded-xl border bg-card p-4 shadow-xs sm:p-5">
              <div aria-live="polite" aria-atomic="true">
                <p className="text-xs font-medium text-muted-foreground tabular-nums">
                  Card {session.index + 1} of {cards.length}
                </p>
                <p className="mt-2 text-lg leading-snug font-semibold break-words whitespace-pre-line">
                  {card.prompt}
                </p>
              </div>
              <Button
                type="button"
                variant="secondary"
                className="mt-4"
                aria-expanded={session.revealed}
                aria-controls={answerId}
                onClick={() => setSession({ ...session, revealed: !session.revealed })}
              >
                {session.revealed ? "Hide answer" : "Reveal answer"}
              </Button>
              <div id={answerId} aria-live="polite">
                {session.revealed && (
                  <div className="mt-4 flex flex-wrap items-start gap-3 border-t pt-4">
                    <div className="min-w-0 flex-1 basis-48">
                      <p className="text-xs font-semibold text-brand">Answer</p>
                      <p className="mt-1 text-sm leading-relaxed break-words whitespace-pre-line">
                        {card.answer}
                      </p>
                    </div>
                    <ProjectIllustration
                      projectId={projectId}
                      topicId={card.topicId}
                      className="size-20 shrink-0 rounded-xl bg-brand/5 p-1 sm:size-24"
                    />
                  </div>
                )}
              </div>
            </div>
            <div className="mt-3 flex items-center justify-between gap-2">
              <Button
                type="button"
                variant="outline"
                aria-disabled={session.index === 0}
                className="aria-disabled:opacity-50"
                onClick={() => move(session.index - 1)}
              >
                <ChevronLeft aria-hidden="true" /> Previous
              </Button>
              <Button
                type="button"
                variant="outline"
                aria-disabled={session.index === cards.length - 1}
                className="aria-disabled:opacity-50"
                onClick={() => move(session.index + 1)}
              >
                Next <ChevronRight aria-hidden="true" />
              </Button>
            </div>
          </>
        )}
      </div>
    </section>
  );
}
