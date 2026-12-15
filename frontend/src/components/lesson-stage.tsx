"use client";

import { useAuth } from "@clerk/nextjs";
import { useCallback, useEffect, useRef, useState } from "react";

import { LessonView, type Ask, type Selection } from "@/components/lesson";
import { ProjectChat } from "@/components/project-chat";
import { askLessonStream, type Lesson, type LessonTopic } from "@/lib/lessons";
import type { Depth } from "@/lib/probe";

/** The whiteboard and its composer, sharing what is picked and what has been asked. */
export function LessonStage({
  projectId,
  topicId,
  goal,
  topic,
  lesson,
  depth = "standard",
}: {
  projectId: string;
  topicId: string;
  goal: string;
  topic: LessonTopic;
  lesson?: Lesson;
  depth?: Depth;
}) {
  const { getToken } = useAuth();
  const [selection, setSelection] = useState<Selection | null>(null);
  const [asks, setAsks] = useState<Ask[]>([]);
  const next = useRef(0);
  const section = useRef(0);
  const running = useRef(new Set<AbortController>());

  const onSectionChange = useCallback((index: number) => {
    if (section.current === index) return;
    section.current = index;
    setSelection(null);
  }, []);

  useEffect(() => {
    const controllers = running.current;
    return () => {
      for (const controller of controllers) controller.abort();
    };
  }, []);

  const ask = useCallback(
    async (question: string) => {
      const id = ++next.current;
      const controller = new AbortController();
      running.current.add(controller);
      setAsks((prev) => [
        ...prev,
        { id, question, answer: "", done: false, section: section.current },
      ]);
      const update = (change: (ask: Ask) => Ask) =>
        setAsks((prev) => prev.map((item) => (item.id === id ? change(item) : item)));

      try {
        const token = await getToken();
        if (!token) throw new Error("Sign in to ask a question");
        await askLessonStream(
          token,
          {
            project_id: projectId,
            topic_id: topicId,
            question,
            part: selection?.part,
            context: selection?.context,
          },
          {
            onDelta: (text) => update((item) => ({ ...item, answer: item.answer + text })),
            onDone: () => update((item) => ({ ...item, done: true })),
            onError: (message) => update((item) => ({ ...item, done: true, error: message })),
          },
          controller.signal,
        );
      } catch (error) {
        update((item) => ({
          ...item,
          done: true,
          error: error instanceof Error ? error.message : "Request failed",
        }));
      } finally {
        running.current.delete(controller);
      }
    },
    [getToken, projectId, topicId, selection],
  );

  return (
    <>
      <LessonView
        projectId={projectId}
        topicId={topicId}
        goal={goal}
        topic={topic}
        lesson={lesson}
        depth={depth}
        selection={selection}
        onSelect={setSelection}
        onAsk={ask}
        onSectionChange={onSectionChange}
        asks={asks}
      />
      <ProjectChat onAsk={ask} askingAbout={selection?.part ?? null} />
    </>
  );
}
