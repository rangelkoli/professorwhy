import { paint } from './paint'
import { compileProgram } from './program'
import type { Frame } from './sandbox'

const canvas = new OffscreenCanvas(1800, 960)
// Transparent, so the lesson is drawn straight onto the board's paper.
const ctx = canvas.getContext('2d')!
let guest: Awaited<ReturnType<typeof compileProgram>>
let duration: number
let stages: number

self.onmessage = async ({ data }: MessageEvent<Frame>) => {
  try {
    if (data.program) {
      const program = data.program
      guest = await compileProgram(program.code)
      duration = program.duration
      stages = program.stages
    }
    ctx.setTransform(2, 0, 0, 2, 0, 0)
    const hotspots = paint(ctx, guest.frame(data.time, duration, data.value, stages), data.dark)
    if (data.check) {
      const n = Math.max(1, stages)
      for (let i = 0; i < n; i++) paint(ctx, guest.frame(duration * (i + 0.5) / n, duration, data.value, stages), data.dark)
      paint(ctx, guest.frame(duration * 0.999, duration, data.value, stages), data.dark)
    }
    const bitmap = canvas.transferToImageBitmap()
    self.postMessage({ bitmap, hotspots }, { transfer: [bitmap] })
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message.slice(0, 220) : 'Invalid simulation.' })
  }
}
