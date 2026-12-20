import { useLayoutEffect, useRef } from "react";
import { cancelRender, useCurrentFrame } from "remotion";
import type { Storyboard } from "./types";

export function useLabelCheck(story: Storyboard, preview?: boolean) {
  const frame = useCurrentFrame();
  const host = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!preview || !host.current) return;
    const canvas = host.current.getBoundingClientRect();
    if (!canvas.width || !canvas.height) return;
    const labels = Array.from(host.current.querySelectorAll("svg text")).filter(
      (el) => el.textContent?.trim() && el.getBoundingClientRect().width > 0,
    );
    const boxes = labels.map((el) => el.getBoundingClientRect());
    const beat = story.beats.filter((b) => b.from <= frame).length;
    for (const [index, box] of boxes.entries()) {
      const name = labels[index].textContent;
      if (
        box.left < canvas.left ||
        box.right > canvas.right ||
        box.top < canvas.top ||
        box.bottom > canvas.bottom
      ) {
        cancelRender(
          new Error(`Beat ${beat}: shorten clipped label "${name}"`),
        );
      }
      for (let j = 0; j < index; j++) {
        const other = boxes[j];
        const width =
          Math.min(box.right, other.right) - Math.max(box.left, other.left);
        const height =
          Math.min(box.bottom, other.bottom) - Math.max(box.top, other.top);
        if (
          width > 0 &&
          height > 0 &&
          width * height >
            0.35 * Math.min(box.width * box.height, other.width * other.height)
        ) {
          cancelRender(
            new Error(
              `Beat ${beat}: overlapping text "${name}" and "${labels[j].textContent}"`,
            ),
          );
        }
      }
    }
  }, [frame, preview, story]);
  return host;
}
