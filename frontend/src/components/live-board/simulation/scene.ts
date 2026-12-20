import type { Board, SimulationData, SimulationNode } from '../board'
import { checkProgram, type Program } from './sandbox'
import { heldTime, parseStages } from './stages'

type Lesson = Omit<Program, 'stages'> & {
  stages: string[]
  title: string
  parameter: string
  min: number
  max: number
  value: number
}

export const SIM_W = 900
export const SIM_H = 480
export const initialData: SimulationData = {
  title: 'Simulation', duration: 12, space: false, code: '',
  parameter: '', min: 0, max: 100, value: 50, paused: false, start: 0, offset: 0, speed: 1, stages: [], held: null,
}

const bounded = (n: unknown, min: number, max: number, fallback: number) =>
  typeof n === 'number' && Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback

function lesson(args: Record<string, unknown>): Lesson {
  const code = typeof args.code === 'string' ? args.code.trim().replace(/^```(?:javascript|js)?\s*|\s*```$/gi, '') : ''
  const min = bounded(args.min, -10000, 10000, 0)
  const max = bounded(args.max, -10000, 10000, 100)
  if (max <= min) throw new Error('Slider max must be greater than min.')
  return {
    code, title: String(args.title || 'Simulation').slice(0, 72),
    duration: bounded(args.duration, 2, 120, 12), space: args.space === true,
    parameter: String(args.parameter ?? '').trim().slice(0, 24), min, max,
    value: bounded(args.value, min, max, (min + max) / 2),
    stages: parseStages(args.stages),
  }
}

function current(board: Board, id: string) {
  const scenes = board.nodes.filter((n): n is SimulationNode => n.type === 'simulation')
  return scenes.find(n => n.id === id) ?? scenes.at(-1)
}

// Fits the fixed 900 by 480 card inside the requested box, keeping its aspect ratio.
export async function runSimulation(board: Board, args: Record<string, unknown>, signal?: AbortSignal) {
  const id = typeof args.shape_id === 'string' && args.shape_id ? args.shape_id : crypto.randomUUID().slice(0, 8)
  const previous = board.node(id)
  const spec = lesson(args)
  await checkProgram({ ...spec, stages: spec.stages.length }, spec.value)
  if (signal?.aborted || board.disposed || board.node(id)?.data !== previous?.data) {
    return { error: 'The board changed while preparing this simulation. Try again.' }
  }
  const paused = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const scale = Math.min(bounded(args.width, 120, 2400, SIM_W) / SIM_W, bounded(args.height, 80, 1600, SIM_H) / SIM_H)
  const x = typeof args.x === 'number' && Number.isFinite(args.x) ? args.x : previous?.position.x ?? 0
  const y = typeof args.y === 'number' && Number.isFinite(args.y) ? args.y : previous?.position.y ?? 0
  board.put({
    id, type: 'simulation', position: { x, y }, width: SIM_W * scale, height: SIM_H * scale,
    data: { ...spec, start: performance.now(), offset: 0, speed: 1, paused, held: spec.stages.length ? 0 : null },
  })
  return { shape_id: id, duration: spec.duration, paused, parameter: spec.parameter, value: spec.value }
}

export function timeAt(data: SimulationData, now: number) {
  const { held } = data
  if (held != null && data.stages?.length) return heldTime({ ...data, held }, now)
  if (data.paused) return data.offset
  return (data.offset + Math.max(0, now - data.start) * data.speed / 1000) % data.duration
}

/** Plays `stage` from its start, then holds it while the tutor talks about it. Ids that match no simulation mean the latest one. */
export function showStage(board: Board, id: string, stage: unknown) {
  const scene = current(board, id)
  const count = scene?.data.stages?.length
  if (!scene || !count) return { error: 'No staged simulation on this page.' }
  if (typeof stage !== 'number' || !Number.isFinite(stage)) return { error: 'show_stage needs a numeric stage.' }
  const held = Math.min(count - 1, Math.max(0, Math.round(stage)))
  board.update(scene.id, () => ({ ...scene, data: { ...scene.data, held, start: performance.now(), offset: 0 } }))
  return { shape_id: scene.id, stage: held }
}
