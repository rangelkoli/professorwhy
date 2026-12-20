import type { SimulationData } from '../board'

export function stageAt(progress: number, count: number) {
  const n = Math.max(1, count)
  const stage = Math.min(n - 1, Math.floor(progress * n))
  return { stage, stageProgress: Math.min(1, progress * n - stage) }
}

export function parseStages(stages: unknown): string[] {
  if (!Array.isArray(stages)) return []
  return stages.filter((s): s is string => typeof s === 'string').map(s => s.trim().slice(0, 90)).filter(Boolean).slice(0, 8)
}

/** Seconds a held stage may keep its final frame before the loop resumes on its own. */
export const GRACE = 12

/** Plays the held stage once and keeps its final frame; the last stage, the big picture, holds forever. */
export function heldTime({ held, stages, duration, paused, start, speed }: SimulationData & { held: number }, now: number) {
  const len = duration / stages.length
  const from = held * len
  const end = len * 0.999
  if (paused) return from + end
  const elapsed = Math.max(0, now - start) * speed / 1000
  if (held === stages.length - 1 || elapsed <= len + GRACE) return from + Math.min(elapsed, end)
  return (from + elapsed - GRACE) % duration
}
