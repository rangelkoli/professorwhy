"use client";

import { LessonView } from "@/components/lesson";

import { lessonFixture } from "../lesson-fixture";

export default function LessonQa() {
  return (
    <main className="min-h-0 flex-1 overflow-y-auto">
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
