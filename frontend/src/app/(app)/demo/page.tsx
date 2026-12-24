import type { Metadata } from "next";

import { DemoBoard } from "@/components/live-board/demo-board";

export const metadata: Metadata = { title: "Demo" };

export default function DemoPage() {
  return (
    // The site header above is 57px tall, so the board fills the rest of the viewport.
    <main className="flex h-[calc(100dvh-57px)] flex-col">
      <h1 className="sr-only">Live whiteboard demo</h1>
      <DemoBoard />
    </main>
  );
}
