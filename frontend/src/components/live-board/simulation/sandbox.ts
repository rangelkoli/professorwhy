import type { Hotspot } from './paint'

export type Program = { code: string; duration: number; space: boolean; stages: number }
export type Frame = { program?: Program; time: number; value: number; check?: boolean; dark?: boolean }
type Rendered = { bitmap: ImageBitmap; hotspots: Hotspot[] }
type Reply = Rendered | { error: string }

// Each simulation has an independent runtime. Only one frame may be in flight.
export function sandbox(program: Program) {
  const worker = new Worker(new URL('./render.worker.ts', import.meta.url), { type: 'module' })
  let started = false
  let timer: number
  function stop() {
    window.clearTimeout(timer)
    worker.terminate()
  }
  function frame(time: number, value: number, check = false, dark = false) {
    return new Promise<Rendered>((resolve, reject) => {
      const fail = (message: string) => {
        stop()
        reject(new Error(message))
      }
      worker.onerror = event => fail(event.message || 'Could not start the simulation worker.')
      worker.onmessage = ({ data }: MessageEvent<Reply>) => {
        window.clearTimeout(timer)
        if ('error' in data) fail(data.error)
        else resolve(data)
      }
      // Also covers work outside the VM's interrupt checks, e.g. parsing and rasterization.
      timer = window.setTimeout(() => fail('Simulation timed out. Simplify the code.'), started ? 1800 : 8000)
      worker.postMessage({ time, value, check, dark, program: started ? undefined : program } satisfies Frame)
      started = true
    })
  }
  return { frame, stop }
}

// Try the first frame and a later frame before replacing an existing lesson.
export async function checkProgram(program: Program, value: number) {
  const runner = sandbox(program)
  try {
    const { bitmap } = await runner.frame(0, value, true)
    bitmap.close()
  } finally {
    runner.stop()
  }
}
