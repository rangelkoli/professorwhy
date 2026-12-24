"use client";

import "./devtools-off";

import { createLibrary, Renderer } from "@openuidev/react-lang";
import { useMemo } from "react";

import { CourseCard, CourseGrid, FinishedCourse, NextLesson, NoCourses, ReviewList, Roadmap, Stack, Stats } from "./app-components";
import { element, type Element } from "./element";

export const library = createLibrary({
  root: "Stack",
  components: [Stack, NextLesson, FinishedCourse, CourseGrid, CourseCard, NoCourses, ReviewList, Stats, Roadmap],
});

/** Renders app components through OpenUI, the same runtime that draws the tutor's cards. */
export function AppUi({ children }: { children: Element[] }) {
  const response = useMemo(() => `root = ${element(Stack, {}, children).source}`, [children]);
  return <Renderer response={response} library={library} />;
}
