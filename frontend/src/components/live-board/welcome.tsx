import type { Board } from "./board";
import { controlFlow } from "./flow";
import { runSimulation } from "./simulation/scene";
import { demoLabel, lessons } from "./simulation/demos";
import { textBox } from "./tools";

function showNetwork(board: Board) {
  if (board.nodes.length) return;
  const layers = [
    { x: 315, title: "Input pixels", labels: ["0.9", "0.1", "0.6"], color: "blue" },
    { x: 600, title: "Hidden layer", labels: ["h₁", "h₂", "h₃"], color: "violet" },
    { x: 885, title: "Output", labels: ["P(7)\n0.30"], color: "green" },
  ] as const;

  const nodes = layers.map(({ x, title, labels, color }, layer) => {
    board.put({
      id: `layer${layer}`,
      type: "text",
      position: { x: x - 104, y: 132 },
      width: 208,
      height: textBox(title, "m").height,
      data: { text: title, size: "m", color, align: "middle", pulse: 0 },
    });
    const size = labels.length === 1 ? 124 : 82;
    return labels.map((label, i) => {
      const id = `n${layer}${i}`;
      const y = 350 + (i - (labels.length - 1) / 2) * 116;
      board.put({
        id,
        type: "shape",
        position: { x: x - size / 2, y: y - size / 2 },
        width: size,
        height: size,
        data: { kind: "ellipse", label, color, fill: "solid", pulse: 0, fadeIn: false },
      });
      return id;
    });
  });
  for (let i = 1; i < nodes.length; i++) {
    for (const source of nodes[i - 1]) {
      for (const target of nodes[i]) {
        board.putEdge({ id: `${source}-${target}`, type: "arrow", source, target, data: { label: "", color: "grey", pulse: 0 } });
      }
    }
  }
  controlFlow(board, "both", null);
}

export type Demo = { label: string; run: (board: Board) => Promise<string | void> | void };

/** Examples that play on the board without the model; the live composer offers them as starter chips. */
export const DEMOS: Demo[] = [
  ...Object.entries(lessons).map(([name, lesson]) => ({
    label: demoLabel(name),
    run: async (board: Board) => (await runSimulation(board, lesson)).error,
  })),
  { label: "Neural network", run: showNetwork },
];
