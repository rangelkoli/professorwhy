"use client";

import { LessonView } from "@/components/lesson";

import { lessonFixture } from "../lesson-fixture";

export default function LessonQa() {
  return (
    // The site header above is 57px tall, so the board fills the rest of the viewport.
    <main className="h-[calc(100dvh-57px)] overflow-hidden">
      <LessonView
        projectId="1"
        topicId="step-1"
        goal="Understand how a name becomes an address"
        topic={{
          title: "How a name becomes an address",
          objective: lessonFixture.objective,
          known: false,
        }}
        lesson={lessonFixture}
      />
    </main>
  );
}
