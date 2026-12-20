import { createShapeId, toRichText, type Editor } from "tldraw";

import { controlFlow } from "./flow";
import { runSimulation } from "./simulation/scene";
import { lessons } from "./simulation/demos";

function showNetwork(editor: Editor) {
  if (editor.getCurrentPageShapeIds().size) return;
  const layers = [
    { x: 315, title: "Input pixels", labels: ["0.9", "0.1", "0.6"], color: "blue" },
    { x: 600, title: "Hidden layer", labels: ["h₁", "h₂", "h₃"], color: "violet" },
    { x: 885, title: "Output", labels: ["P(7)\n0.30"], color: "green" },
  ] as const;

  editor.markHistoryStoppingPoint("Network demo");
  editor.run(() => {
    const nodes = layers.map(({ x, title, labels, color }) => {
      editor.createShape({
        type: "text",
        x: x - 104,
        y: 132,
        props: { richText: toRichText(title), font: "sans", textAlign: "middle", w: 208, autoSize: false, color },
      });
      const size = labels.length === 1 ? 124 : 82;
      return labels.map((label, i) => {
        const id = createShapeId();
        const y = 350 + (i - (labels.length - 1) / 2) * 116;
        editor.createShape({
          id,
          type: "geo",
          x: x - size / 2,
          y: y - size / 2,
          props: { geo: "ellipse", w: size, h: size, dash: "solid", color, fill: "solid", richText: toRichText(label), font: "sans" },
        });
        return id;
      });
    });
    for (let i = 1; i < nodes.length; i++) {
      for (const start of nodes[i - 1]) {
        for (const end of nodes[i]) {
          const id = createShapeId();
          editor.createShape({ id, type: "arrow", props: { color: "grey", dash: "solid", size: "s" } });
          editor.createBindings([
            { type: "arrow", fromId: id, toId: start, props: { terminal: "start" } },
            { type: "arrow", fromId: id, toId: end, props: { terminal: "end" } },
          ]);
        }
      }
    }
  });
  controlFlow(editor, "both", null);
}

export type Demo = { label: string; run: (editor: Editor) => Promise<string | void> | void };

const sentence = (name: string) => name[0].toUpperCase() + name.slice(1);

/** Examples that play on the board without the model; the live composer offers them as starter chips. */
export const DEMOS: Demo[] = [
  ...Object.entries(lessons).map(([name, lesson]) => ({
    label: sentence(name),
    run: async (editor: Editor) => (await runSimulation(editor, lesson)).error,
  })),
  { label: "Neural network", run: showNetwork },
];
