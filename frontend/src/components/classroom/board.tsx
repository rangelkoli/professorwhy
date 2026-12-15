"use client";

import { ArrowUp, Check, RotateCcw } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import type { ClassroomTopic, Point } from "@/lib/classroom";

// The whiteboard at the front of the room. It carries the task, the points the class has to hear,
// and the box the teacher writes into. It is the only place that scores the explanation.
export function Board({
  topic,
  points,
  landed,
  miss,
  focusKey,
  onTeach,
  onReset,
}: {
  topic: ClassroomTopic;
  points: Point[];
  landed: string[];
  miss: string | null;
  focusKey: number;
  onTeach: (text: string) => void;
  onReset: () => void;
}) {
  const [text, setText] = useState("");
  const input = useRef<HTMLTextAreaElement>(null);
  const done = points.length > 0 && landed.length === points.length;

  useEffect(() => {
    if (focusKey > 0) input.current?.focus();
  }, [focusKey]);

  function submit(event?: React.FormEvent) {
    event?.preventDefault();
    const said = text.trim();
    if (!said) return;
    onTeach(said);
    setText("");
    input.current?.focus();
  }

  return (
    <div className="relative">
      <div className="rounded-[20px] bg-[#e8ebee] p-[7px] shadow-[0_26px_60px_-22px_rgba(52,36,20,0.55),0_2px_0_rgba(255,255,255,0.6)_inset] ring-1 ring-black/10">
        <div className="rounded-[14px] bg-[#fdfcf8] px-5 pt-4 pb-3.5 ring-1 ring-[#e6e0d2] ring-inset">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-semibold tracking-[0.16em] whitespace-nowrap text-[#8a7d6b] uppercase">
              Teach this to the class
            </span>
            <span
              className={`flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${
                done
                  ? "bg-emerald-600/10 text-emerald-700"
                  : miss
                    ? "bg-amber-500/15 text-amber-700"
                    : "bg-[#2b2320]/6 text-[#6b5f50]"
              }`}
            >
              <span className="flex items-center gap-[3px]">
                {points.map((point) => (
                  <span
                    key={point.id}
                    className={`size-1.5 rounded-full transition-colors ${
                      landed.includes(point.id)
                        ? "bg-emerald-600"
                        : done
                          ? "bg-emerald-600"
                          : miss
                            ? "bg-amber-500/70"
                            : "bg-[#c9bda9]"
                    }`}
                  />
                ))}
              </span>
              {done ? "Landed" : miss ? "Not yet" : `${landed.length}/${points.length}`}
            </span>
          </div>

          <h2 className="mt-2 font-marker text-[22px] leading-7 text-[#26211c]">{topic.title}</h2>
          <p className="mt-1 text-[13px] leading-[1.5] text-[#6b5f50]">{topic.body}</p>

          <ul className="mt-3.5 space-y-2">
            {points.map((point) => {
              const has = landed.includes(point.id);
              return (
                <li key={point.id} className="flex items-start gap-2">
                  <span
                    className={`mt-px flex size-[18px] shrink-0 items-center justify-center rounded-full border transition-colors ${
                      has ? "border-emerald-600 bg-emerald-600 text-white" : "border-[#c9bda9] bg-white"
                    }`}
                  >
                    {has && <Check className="size-3" strokeWidth={3} />}
                  </span>
                  <span
                    className={`text-[13px] leading-5 ${
                      has ? "text-[#4d4438]" : "text-[#8a7d6b]"
                    }`}
                  >
                    {point.label}
                  </span>
                </li>
              );
            })}
          </ul>

          <form onSubmit={submit} className="mt-3.5">
            <div className="rounded-xl border border-[#ded5c5] bg-white/70 px-3 py-2.5 transition-colors focus-within:border-[#b9ab93] focus-within:bg-white">
              <textarea
                ref={input}
                value={text}
                onChange={(event) => setText(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.shiftKey) {
                    event.preventDefault();
                    submit();
                  }
                }}
                rows={2}
                disabled={done}
                placeholder={done ? "Landed — reset to run it again" : "Explain it in your own words…"}
                aria-label="Your explanation"
                className="block w-full resize-none bg-transparent text-[13px] leading-[1.5] text-[#2b2320] outline-none placeholder:text-[#a89b88]"
              />
              <div className="mt-2 flex items-center justify-between gap-2">
                <span className="text-[10.5px] text-[#a89b88]">Enter to teach</span>
                <Button type="submit" size="sm" disabled={done || !text.trim()} className="rounded-md disabled:opacity-40">
                  Teach
                  <ArrowUp />
                </Button>
              </div>
            </div>
          </form>

          <div className="mt-2.5 flex min-h-[18px] items-center justify-between gap-2">
            <p
              aria-live="polite"
              className={`text-[11.5px] leading-4 ${
                done ? "font-medium text-emerald-700" : miss ? "text-amber-700" : "text-[#a89b88]"
              }`}
            >
              {done
                ? "Landed. The class can say it back."
                : miss
                  ? `Not quite — ${miss}`
                  : "Cover every point in your own words."}
            </p>
            <button
              type="button"
              onClick={onReset}
              className="flex shrink-0 items-center gap-1 rounded-md px-1.5 py-1 text-[11px] text-[#a89b88] hover:bg-[#2b2320]/5 hover:text-[#6b5f50]"
            >
              <RotateCcw className="size-3" />
              Reset
            </button>
          </div>
        </div>
      </div>

      {/* marker tray */}
      <div className="mx-auto h-2.5 w-[92%] rounded-b-lg bg-[#d7dde1] shadow-[0_1px_0_rgba(255,255,255,0.7)_inset]" />
      <div className="absolute -bottom-1 left-8 flex items-end gap-1.5">
        <span className="h-2 w-12 rounded-full bg-[#3f6f9e] shadow-sm" />
        <span className="h-2 w-10 rounded-full bg-[#c0553f] shadow-sm" />
      </div>
      <div className="absolute right-3 bottom-0 h-3 w-11 rounded-sm bg-[#f3efe6] ring-1 ring-black/10" />
    </div>
  );
}
