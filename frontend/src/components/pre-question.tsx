"use client";

import { useState } from "react";

import { CheckCard, shuffled, type Pick } from "@/components/review-session";
import { Button } from "@/components/ui/button";
import type { ReviewQuestion } from "@/lib/lessons";

/** One ungraded retrieval question about the previous topic, before a fresh lesson. */
export function PreQuestion({ question, onDone }: { question: ReviewQuestion; onDone: () => void }) {
  const [order] = useState(() => shuffled(question.options.length));
  const [pick, setPick] = useState<Pick>({});
  const [answered, setAnswered] = useState(false);
  const correct = pick.choice !== undefined && order[pick.choice] === question.answer;

  return (
    <div className="mx-auto flex min-h-0 w-full max-w-3xl flex-1 flex-col overflow-y-auto px-4 pt-10 pb-6">
      <h1 className="text-3xl font-semibold tracking-tight">Quick question before today&apos;s lesson</h1>
      <p className="mt-2 mb-6 text-sm text-muted-foreground">From {question.title}. Not graded.</p>
      <CheckCard
        topicId={question.topic_id}
        checkIndex={question.index}
        check={question}
        pick={pick}
        order={order}
        answered={answered}
        correct={correct}
        locked={answered}
        onPick={(patch) => setPick((prev) => ({ ...prev, ...patch }))}
      />
      <div className="mt-4 flex items-center justify-end gap-2">
        {answered ? (
          <Button className="h-10 px-4" onClick={onDone}>Start lesson</Button>
        ) : (
          <>
            <Button variant="ghost" onClick={onDone}>
              Skip
            </Button>
            <Button
              className="h-10 px-4"
              disabled={pick.choice === undefined || pick.confidence === undefined}
              onClick={() => setAnswered(true)}
            >
              Check
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
