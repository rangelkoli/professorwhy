"use client";

import dynamic from "next/dynamic";
import { useEffect } from "react";

const loadLessonStage = () => import("@/components/lesson-stage");

// The roadmap, concept graph and lesson are separate views of one route; each loads only its own code.
export const KnowledgeGraph = dynamic(() => import("@/components/knowledge-graph").then((m) => m.KnowledgeGraph));
export const LessonStage = dynamic(() => loadLessonStage().then((m) => m.LessonStage));
export const RoadmapMap = dynamic(() => import("@/components/roadmap-map").then((m) => m.RoadmapMap));

/** Downloads the lesson view once the page settles, so opening the whiteboard waits on no chunk. */
export function WarmLessonView() {
  useEffect(() => {
    const timer = setTimeout(() => void loadLessonStage().catch(() => {}), 1000);
    return () => clearTimeout(timer);
  }, []);
  return null;
}
