import { FLOW_DIRECTIONS, type ArrowEdge, type Board, type BoardNode, type BoardState } from "./board";

export const directions = FLOW_DIRECTIONS;
export const flowActions = [...directions, "pause", "resume", "replay"] as const;
export type FlowAction = (typeof flowActions)[number];

export type Route = { id: string; from: string; to: string; red: boolean };
/** Routes that fire together. */
export type Step = Route[];

export function controlFlow(board: Board, action: FlowAction, path?: string[] | null) {
  const prev = { ...board.playback, ...(path === undefined ? {} : { path }) };
  if (action === "pause" || action === "resume") {
    board.setPlayback({ ...prev, paused: action === "pause" });
  } else {
    const direction = action === "replay" ? prev.direction : action;
    board.setPlayback({ ...prev, direction, paused: action === "replay" ? false : prev.paused, restart: prev.restart + 1 });
  }
  const { direction, paused } = board.playback;
  return { direction, paused };
}

// Each layer fires together. Break a cycle at its first arrow if there is no root.
function groupRoutes(routes: Route[]) {
  const steps: Step[] = [];
  let pending = routes;
  while (pending.length) {
    const targets = new Set(pending.map((route) => route.to));
    const ready = pending.filter((route) => !targets.has(route.from));
    if (!ready.length) ready.push(pending[0]);
    steps.push(ready);
    const done = new Set(ready);
    pending = pending.filter((route) => !done.has(route));
  }
  return steps;
}

function onPath(path: string[] | null, from: string, to: string) {
  if (!path) return true;
  return path.some((id, i) => i > 0 && ((path[i - 1] === from && id === to) || (path[i - 1] === to && id === from)));
}

const visible = (element: BoardNode | ArrowEdge) => !element.hidden && element.style?.opacity !== 0;

export function readRoutes(state: BoardState): Step[] {
  const shapes = new Set(state.nodes.filter((node) => node.type === "shape" && visible(node)).map((node) => node.id));
  const routes = state.edges
    .filter((edge) => visible(edge) && shapes.has(edge.source) && shapes.has(edge.target))
    .filter((edge) => onPath(state.playback.path, edge.source, edge.target))
    .map((edge) => ({
      id: edge.id,
      from: edge.source,
      to: edge.target,
      red: edge.data?.color === "red" || edge.data?.color === "light-red",
    }));
  return groupRoutes(routes);
}
