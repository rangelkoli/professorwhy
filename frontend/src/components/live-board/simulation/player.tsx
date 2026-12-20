import { useEffect, useRef, useState } from 'react'
import type { SimulationData } from '../board'
import { useDark } from '../colors'
import { SIM_H, SIM_W, timeAt } from './scene'
import { sandbox } from './sandbox'
import './simulation.css'

export function Player({ data, width, height }: { data: SimulationData; width: number; height: number }) {
  const { code, duration, space } = data
  const canvas = useRef<HTMLCanvasElement>(null)
  const [error, setError] = useState('')
  const dark = useDark()
  const live = useRef({ data, dark })
  useEffect(() => { live.current = { data, dark } }, [data, dark])

  useEffect(() => {
    const runner = sandbox({ code, duration, space })
    const element = canvas.current!
    const ctx = element.getContext('2d')!
    let visible = true
    const observer = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting })
    observer.observe(element)
    let closed = false
    let frame = 0
    let last = -Infinity
    let previous: SimulationData | undefined
    let painted = live.current.dark
    async function draw(now: number) {
      if (closed) return
      const { data: props, dark } = live.current
      if ((previous !== props || painted !== dark || (!props.paused && now - last >= 30)) && visible) {
        last = now
        previous = props
        painted = dark
        try {
          const bitmap = await runner.frame(timeAt(props, now), props.value, false, painted)
          if (closed) { bitmap.close(); return }
          ctx.clearRect(0, 0, 2 * SIM_W, 2 * SIM_H)
          ctx.drawImage(bitmap, 0, 0)
          bitmap.close()
        } catch (e) {
          if (!closed) setError(e instanceof Error ? e.message : 'Unable to play simulation.')
          return
        }
      }
      frame = requestAnimationFrame(draw)
    }
    frame = requestAnimationFrame(draw)
    return () => {
      closed = true
      cancelAnimationFrame(frame)
      observer.disconnect()
      runner.stop()
    }
  }, [code, duration, space])

  return (
    <div className="simulation" style={{ transform: `scale(${width / SIM_W}, ${height / SIM_H})` }}>
      <canvas ref={canvas} width={2 * SIM_W} height={2 * SIM_H} aria-label={data.title} role="img" />
      {error && <div role="alert" className="sim-error">Frame stopped: {error}</div>}
    </div>
  )
}
