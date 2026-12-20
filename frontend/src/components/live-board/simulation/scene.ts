import { createShapeId, type Editor, type TLShape, type TLShapeId } from 'tldraw'
import { checkProgram, type Program } from './sandbox'

type Lesson = Program & {
  title: string
  parameter: string
  min: number
  max: number
  value: number
}

type Clock = { paused: boolean; start: number; offset: number; speed: number }

declare module '@tldraw/tlschema' {
  interface TLGlobalShapePropsMap {
    simulation: Lesson & Clock & { w: number; h: number }
  }
}

export type Simulation = TLShape<'simulation'>
export const initialProps: Simulation['props'] = {
  w: 900, h: 480, title: 'Simulation', duration: 12, space: false, code: '',
  parameter: '', min: 0, max: 100, value: 50, paused: false, start: 0, offset: 0, speed: 1,
}

export const actions = ['pause', 'resume', 'replay', 'seek', 'speed', 'set_parameter'] as const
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
  }
}

function current(editor: Editor, id: unknown) {
  return editor.getCurrentPageShapesSorted().findLast((s): s is Simulation => s.type === 'simulation' && (!id || id === s.id))
}

// Fits the fixed 900 by 480 card inside the requested page box, keeping its aspect ratio.
export async function runSimulation(editor: Editor, args: Record<string, unknown>, signal?: AbortSignal) {
  const page = editor.getCurrentPageId()
  const id = (args.shape_id as TLShapeId | undefined) ?? createShapeId()
  const previous = editor.getShape<Simulation>(id)
  const spec = lesson(args)
  await checkProgram(spec, spec.value)
  if (signal?.aborted || editor.isDisposed || page !== editor.getCurrentPageId() || editor.getShape(id) !== previous) {
    return { error: 'The board changed while preparing this simulation. Try again.' }
  }
  const paused = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const scale = Math.min(
    bounded(args.width, 120, 2400, initialProps.w) / initialProps.w,
    bounded(args.height, 80, 1600, initialProps.h) / initialProps.h,
  )
  const props = { ...spec, w: initialProps.w * scale, h: initialProps.h * scale, start: performance.now(), offset: 0, speed: 1, paused }
  const x = typeof args.x === 'number' && Number.isFinite(args.x) ? args.x : previous?.x ?? 0
  const y = typeof args.y === 'number' && Number.isFinite(args.y) ? args.y : previous?.y ?? 0
  editor.markHistoryStoppingPoint('Run simulation')
  if (previous) editor.updateShape({ id, type: 'simulation', x, y, props })
  else editor.createShape({ id, type: 'simulation', x, y, props })
  return { shape_id: id, duration: spec.duration, paused, parameter: spec.parameter, value: spec.value }
}

export function timeAt(props: Simulation['props'], now: number) {
  if (props.paused) return props.offset
  return (props.offset + Math.max(0, now - props.start) * props.speed / 1000) % props.duration
}

// Only user/tool commands change shape state. Animation frames never touch the store or undo history.
export function controlSimulation(editor: Editor, args: Record<string, unknown>) {
  const scene = current(editor, args.shape_id)
  if (!scene) return { error: 'No simulation on this page.' }
  const p = scene.props
  const start = performance.now()
  let offset = timeAt(p, start)
  let { paused, speed, value } = p
  const n = args.value
  if (['speed', 'seek', 'set_parameter'].includes(String(args.action)) && !Number.isFinite(n)) return { error: 'Supply a numeric value.' }
  switch (args.action) {
    case 'pause': paused = true; break
    case 'resume': paused = false; break
    case 'replay': offset = 0; paused = false; break
    case 'speed': speed = bounded(n, 0.25, 4, speed); break
    case 'seek': offset = bounded(n, 0, p.duration, offset); paused = true; break
    case 'set_parameter':
      if (!p.parameter) return { error: 'This simulation does not have a slider.' }
      value = bounded(n, p.min, p.max, value)
      break
    default: return { error: 'Unknown simulation control.' }
  }
  editor.run(() => editor.updateShape({ id: scene.id, type: 'simulation', props: { start, offset, speed, paused, value } }), { history: 'ignore' })
  return { shape_id: scene.id, time: offset, speed, paused, value }
}
