"use client";

import { createContext, useContext, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";

import type { Board } from "./board";
import { controlFlow, directions, readRoutes, type Step } from "./flow";
import "./flow-player.css";

type FlowEdge = { active: boolean; reverse: boolean; warm: boolean; beat: number };
type Frame = { nodes: Map<string, "start" | "end">; edges: Map<string, FlowEdge> };

const FlowContext = createContext<Frame | null>(null);

export const useFlowNode = (id: string) => useContext(FlowContext)?.nodes.get(id) ?? null;
export const useFlowEdge = (id: string) => useContext(FlowContext)?.edges.get(id) ?? null;

const idle: Frame = { nodes: new Map(), edges: new Map() };
const none: Step = [];

export function FlowLayer({ board, children }: { board: Board; children: ReactNode }) {
  const state = useSyncExternalStore(board.subscribe, board.getState, board.getState);
  const { nodes, edges, playback } = state;
  const { direction, paused, restart, path } = playback;
  // eslint-disable-next-line react-hooks/exhaustive-deps -- selection and drags replace `state` but not the routes' inputs
  const steps = useMemo(() => readRoutes(state), [nodes, edges, path]);
  const count = steps.length;

  // A replay, or routes appearing after none, starts the sequence over.
  const run = count ? restart : null;
  const [beat, setBeat] = useState({ run, beat: 0 });
  if (beat.run !== run) setBeat({ run, beat: 0 });
  const current = beat.run === run ? beat.beat : 0;

  const done = current >= (direction === "both" ? 2 * count : count);
  const index = done ? count - 1 : current % count;
  const back = direction === "backward" || (direction === "both" && Math.floor(current / count) % 2 === 1);
  const routes = count ? steps[back ? count - 1 - index : index] : none;
  const warm = back || routes.every((route) => route.red);

  const frame = useMemo<Frame>(() => {
    if (done || !routes.length) return idle;
    const nodes = new Map<string, "start" | "end">();
    for (const route of routes) nodes.set(back ? route.to : route.from, "start");
    for (const route of routes) nodes.set(back ? route.from : route.to, "end");
    const edges = new Map(
      routes.map((route) => [route.id, { active: true, reverse: back, warm: warm || route.red, beat: current }]),
    );
    return { nodes, edges };
  }, [done, routes, back, warm, current]);

  const toggle = paused ? "Play" : "Pause";

  return (
    <FlowContext.Provider value={frame}>
      <div className={`flow-player${paused ? " paused" : ""}${warm ? " warm" : ""}`}>
        {children}
        {count > 0 && !done && (
          <div
            key={current}
            className="flow-clock"
            aria-hidden="true"
            onAnimationEnd={() => setBeat((prev) => (prev.run === run && prev.beat === current ? { run, beat: current + 1 } : prev))}
          />
        )}
        {count > 0 && (
          <div className="flow-panel" role="group" aria-label="Diagram animation">
            <button
              type="button"
              title={`${toggle} animation`}
              aria-label={`${toggle} animation`}
              onClick={() => controlFlow(board, paused ? "resume" : "pause")}
            >
              <svg viewBox="0 0 20 20" aria-hidden="true" fill="currentColor">
                <path d={paused ? "M5 3 L17 10 5 17 Z" : "M4 3h4v14H4zm8 0h4v14h-4z"} />
              </svg>
            </button>
            <button type="button" title="Replay animation" aria-label="Replay animation" onClick={() => controlFlow(board, "replay")}>
              <svg
                viewBox="0 0 20 20"
                aria-hidden="true"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M3 3v5h5M3 8a7 7 0 1 1 1 6" />
              </svg>
            </button>
            <span className="flow-phase">
              {back ? "Backward" : "Forward"} {index + 1}/{count}
            </span>
            <select
              aria-label="Signal direction"
              value={direction}
              onChange={(event) => controlFlow(board, directions[event.currentTarget.selectedIndex])}
            >
              {directions.map((value) => (
                <option key={value} value={value}>
                  {value === "both" ? "Both ways" : value === "forward" ? "Forward only" : "Backward only"}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>
    </FlowContext.Provider>
  );
}
