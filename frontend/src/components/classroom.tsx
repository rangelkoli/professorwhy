"use client";

import {
  ArrowLeft,
  Check,
  Hand,
  MessageCircleQuestion,
  NotebookPen,
  Users,
} from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";

import { Avatar } from "@/components/classroom/avatar";
import { Board } from "@/components/classroom/board";
import { Scene } from "@/components/classroom/scene";
import { Button } from "@/components/ui/button";
import {
  covered,
  initialClass,
  pointsFor,
  STATE_LABEL,
  type ClassroomTopic,
  type Classmate,
  type StudentState,
} from "@/lib/classroom";

const DOT: Record<StudentState, string> = {
  listening: "bg-[#b6a892]",
  hand: "bg-amber-500",
  notes: "bg-[#3c8f86]",
  speaking: "bg-[#7251FA]",
};

function RosterCard({
  student,
  onState,
  onAnswer,
}: {
  student: Classmate;
  onState: (state: StudentState) => void;
  onAnswer: () => void;
}) {
  const { state } = student;
  const urgent = state === "hand" || state === "speaking";

  return (
    <li
      className={`rounded-2xl border bg-white/70 p-3 transition-colors ${
        urgent ? "border-amber-400/70 bg-amber-50/60" : "border-[#e6dcc9]"
      }`}
    >
      <div className="flex items-center gap-3">
        <Avatar look={student.look} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13.5px] font-semibold text-[#2b2320]">{student.name}</p>
          <p className="mt-0.5 flex items-center gap-1.5 text-[11.5px] text-[#8a7d6b]">
            <span className={`size-1.5 rounded-full ${DOT[state]}`} />
            <span className={urgent ? "font-medium text-[#8a5a00]" : undefined}>{STATE_LABEL[state]}</span>
            <span className="text-[#c9bda9]">·</span>
            {student.seat}
          </p>
        </div>
      </div>

      {state === "speaking" && (
        <p className="mt-2 rounded-lg bg-white px-2.5 py-2 text-[12px] leading-4 text-[#5d5346] ring-1 ring-[#e6dcc9]">
          “{student.question}”
        </p>
      )}

      <div className="mt-2.5 flex flex-wrap gap-1.5">
        {state === "listening" && (
          <>
            <Button size="sm" variant="outline" onClick={() => onState("hand")}>
              <Hand />
              Raise hand
            </Button>
            <Button size="sm" variant="outline" onClick={() => onState("notes")}>
              <NotebookPen />
              Take notes
            </Button>
          </>
        )}
        {state === "hand" && (
          <>
            <Button size="sm" onClick={() => onState("speaking")}>
              <MessageCircleQuestion />
              Call on
            </Button>
            <Button size="sm" variant="ghost" onClick={() => onState("listening")}>
              Lower hand
            </Button>
          </>
        )}
        {state === "notes" && (
          <>
            <Button size="sm" variant="ghost" onClick={() => onState("listening")}>
              Stop notes
            </Button>
            <Button size="sm" variant="outline" onClick={() => onState("hand")}>
              <Hand />
              Raise hand
            </Button>
          </>
        )}
        {state === "speaking" && (
          <>
            <Button size="sm" onClick={onAnswer}>
              <Check />
              Answer
            </Button>
            <Button size="sm" variant="ghost" onClick={() => onState("listening")}>
              Sit down
            </Button>
          </>
        )}
      </div>
    </li>
  );
}

export function Classroom({
  projectId,
  projectTitle,
  topic,
}: {
  projectId: string;
  projectTitle: string;
  topic: ClassroomTopic;
}) {
  const points = useMemo(() => pointsFor(topic), [topic]);
  const [students, setStudents] = useState<Classmate[]>(() => initialClass(topic));
  const [landed, setLanded] = useState<string[]>([]);
  const [miss, setMiss] = useState<string | null>(null);
  const [focusKey, setFocusKey] = useState(0);

  const done = points.length > 0 && landed.length === points.length;
  const hands = students.filter((student) => student.state === "hand").length;
  const asking = students.find((student) => student.state === "speaking");
  const pulse = done
    ? "Lesson landed"
    : hands > 0
      ? `${hands} hand up`
      : asking
        ? `${asking.name} has a question`
        : "Class is listening";

  function setState(id: string, state: StudentState) {
    setStudents((list) => list.map((student) => (student.id === id ? { ...student, state } : student)));
  }

  // One pass over the class after every explanation: a landed point settles the room, a missed one
  // hands the floor to whoever has not spoken yet.
  function teach(said: string) {
    if (done) return;
    const next = covered(said, points, landed);

    if (next.length > landed.length) {
      const all = next.length === points.length;
      setLanded(next);
      setMiss(null);
      setStudents((list) =>
        list.map((student) => {
          if (all) return { ...student, state: "notes" };
          if (student.state === "hand" || student.state === "speaking") return { ...student, state: "listening" };
          if (student.state === "listening") return { ...student, state: "notes" };
          return student;
        }),
      );
      return;
    }

    const missing = points.find((point) => !next.includes(point.id));
    setMiss(missing ? `you didn’t say “${missing.label}”` : "try naming the idea out loud");
    setStudents((list) => {
      if (list.some((student) => student.state === "hand" || student.state === "speaking")) return list;
      const target = list.find((student) => student.state === "listening") ?? list[0];
      return list.map((student) => (student.id === target.id ? { ...student, state: "hand" } : student));
    });
  }

  function reset() {
    setStudents(initialClass(topic).map((student) => ({ ...student, state: "listening" })));
    setLanded([]);
    setMiss(null);
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex h-12 shrink-0 items-center gap-2 border-b border-[#e6dcc9] bg-[#fbf7ef] px-3">
        <Button asChild variant="ghost" size="icon-sm" aria-label="Back to project">
          <Link href={`/dashboard/projects/${projectId}`}>
            <ArrowLeft />
          </Link>
        </Button>
        <div className="min-w-0">
          <p className="truncate text-[13px] leading-4 font-semibold text-[#2b2320]">{projectTitle}</p>
          <p className="truncate text-[11px] leading-4 text-[#8a7d6b]">Classroom · {topic.title}</p>
        </div>
        <span className="ml-1 hidden rounded-full bg-[#7251FA]/10 px-2 py-0.5 text-[10.5px] font-semibold text-[#5b3fd0] sm:inline">
          Preview
        </span>
        <span className="ml-auto hidden items-center gap-1.5 text-[11px] text-[#8a7d6b] sm:flex">
          <Users className="size-3.5" />
          3 students
        </span>
      </header>

      <div className="grid min-h-0 flex-1 grid-cols-1 grid-rows-[52vh_auto_auto] lg:grid-cols-[304px_minmax(0,1fr)] lg:grid-rows-1">
        <aside className="row-start-3 flex flex-col border-t border-[#e6dcc9] bg-[#fbf7ef] p-4 lg:col-start-1 lg:row-start-1 lg:overflow-y-auto lg:border-t-0 lg:border-r">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-[13px] font-semibold text-[#2b2320]">Your class</h2>
            <span
              className={`flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                done
                  ? "bg-emerald-600/10 text-emerald-700"
                  : hands > 0
                    ? "bg-amber-500/15 text-amber-800"
                    : asking
                      ? "bg-[#7251FA]/10 text-[#5b3fd0]"
                      : "bg-[#2b2320]/5 text-[#6b5f50]"
              }`}
            >
              <span
                className={`size-1.5 rounded-full ${
                  done
                    ? "bg-emerald-600"
                    : hands > 0
                      ? "bg-amber-500"
                      : asking
                        ? "bg-[#7251FA]"
                        : "bg-[#a89b88]"
                }`}
              />
              {pulse}
            </span>
          </div>
          <p className="mt-1 text-[12px] leading-[1.5] text-[#8a7d6b]">
            They react as you teach. A hand up means a point did not land.
          </p>

          <ul className="mt-3.5 space-y-2.5">
            {students.map((student) => (
              <RosterCard
                key={student.id}
                student={student}
                onState={(state) => setState(student.id, state)}
                onAnswer={() => {
                  setState(student.id, "listening");
                  setFocusKey((key) => key + 1);
                }}
              />
            ))}
          </ul>

          <p className="mt-4 rounded-xl border border-dashed border-[#d9ccb6] px-3 py-2 text-[11px] leading-4 text-[#8a7d6b] lg:mt-auto">
            {done
              ? "Lesson landed. Reset the board to run the class again."
              : "Teach one point at a time. The board checks what you said, not how you said it."}
          </p>
        </aside>

        <div className="relative row-start-1 min-h-0 overflow-hidden lg:col-start-2 lg:row-start-1">
          <Scene students={students} title={topic.title} />
        </div>

        <div className="row-start-2 px-3 pt-3 pb-4 lg:col-start-2 lg:row-start-1 lg:z-20 lg:m-4 lg:w-[min(420px,44%)] lg:self-end lg:justify-self-end lg:px-0 lg:pt-0 lg:pb-3">
          <Board
            topic={topic}
            points={points}
            landed={landed}
            miss={miss}
            focusKey={focusKey}
            onTeach={teach}
            onReset={reset}
          />
        </div>
      </div>
    </div>
  );
}
