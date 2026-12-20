import { createContext, useContext, useEffect, useRef, useState } from 'react'
import type { Board, SimulationData } from '../board'
import { useDark } from '../colors'
import { hit, type Hotspot } from './paint'
import { SIM_H, SIM_W, showStage, timeAt } from './scene'
import { sandbox } from './sandbox'
import { stageAt } from './stages'
import './simulation.css'

/** The board simulations live on, and, on boards with a tutor, a way to ask it about a part. */
export const SimulationContext = createContext<{ board: Board | null; ask?: (question: string) => void }>({ board: null })

const question = (label: string) => `Tell me more about ${label}.`

export function Player({ id, data, width, height }: { id: string; data: SimulationData; width: number; height: number }) {
  const { code, duration, space } = data
  const stages = data.stages ?? []
  const count = stages.length
  const canvas = useRef<HTMLCanvasElement>(null)
  const [error, setError] = useState('')
  const [stage, setStage] = useState(0)
  const [hovered, setHovered] = useState('')
  const [labels, setLabels] = useState<string[]>([])
  const tip = useRef<HTMLDivElement>(null)
  const { board, ask } = useContext(SimulationContext)
  const dark = useDark()
  const live = useRef({ data, dark, ask })
  useEffect(() => { live.current = { data, dark, ask } }, [data, dark, ask])

  useEffect(() => {
    const runner = sandbox({ code, duration, space, stages: count })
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
    let shown = -1
    let spots: Hotspot[] = []
    let point: { x: number; y: number } | null = null
    let label = ''
    let known = ''
    let pressed = false
    function aim() {
      const spot = point && hit(spots, point.x, point.y)
      element.classList.toggle('nodrag', !!spot)
      element.classList.toggle('nopan', !!spot)
      element.style.cursor = spot ? 'pointer' : ''
      if (spot && tip.current) tip.current.style.translate = `${point!.x}px ${point!.y}px`
      if ((spot?.label ?? '') !== label) setHovered(label = spot?.label ?? '')
      return spot
    }
    function move(event: PointerEvent) {
      const box = element.getBoundingClientRect()
      point = { x: (event.clientX - box.left) / box.width * SIM_W, y: (event.clientY - box.top) / box.height * SIM_H }
      aim()
    }
    function press(event: PointerEvent) {
      move(event)
      pressed = label !== ''
    }
    function leave() {
      point = null
      aim()
    }
    function click(event: MouseEvent) {
      const spot = pressed && aim()
      if (!spot) return
      event.stopPropagation()
      live.current.ask?.(question(spot.label))
    }
    element.addEventListener('pointermove', move)
    element.addEventListener('pointerdown', press)
    element.addEventListener('pointerleave', leave)
    element.addEventListener('click', click)
    async function draw(now: number) {
      if (closed) return
      const { data: props, dark } = live.current
      if ((previous !== props || painted !== dark || (!props.paused && now - last >= 30)) && visible) {
        last = now
        previous = props
        painted = dark
        const time = timeAt(props, now)
        const { stage } = stageAt(time / duration, count)
        if (stage !== shown) setStage(shown = stage)
        try {
          const { bitmap, hotspots } = await runner.frame(time, props.value, false, painted)
          if (closed) { bitmap.close(); return }
          ctx.clearRect(0, 0, 2 * SIM_W, 2 * SIM_H)
          ctx.drawImage(bitmap, 0, 0)
          bitmap.close()
          spots = hotspots
          if (point) aim()
          const unique = [...new Set(hotspots.map(s => s.label))]
          if (unique.join('\n') !== known) {
            known = unique.join('\n')
            setLabels(unique)
          }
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
      element.removeEventListener('pointermove', move)
      element.removeEventListener('pointerdown', press)
      element.removeEventListener('pointerleave', leave)
      element.removeEventListener('click', click)
      runner.stop()
    }
  }, [code, duration, space, count])

  return (
    <div className="simulation" style={{ transform: `scale(${width / SIM_W}, ${height / SIM_H})` }}>
      <canvas ref={canvas} width={2 * SIM_W} height={2 * SIM_H} aria-label={data.title} role="img" />
      {count > 0 && (
        <div className="sim-stages">
          <div className="sim-dots">
            {stages.map((s, i) => (
              <button
                key={i}
                type="button"
                className={`nodrag nopan${i < stage ? ' past' : i === stage ? ' active' : ''}`}
                aria-label={`Play stage ${i + 1} of ${count}: ${s}`}
                aria-current={i === stage ? 'step' : undefined}
                disabled={!board}
                onClick={event => {
                  event.stopPropagation()
                  if (board) showStage(board, id, i)
                }}
              />
            ))}
          </div>
          <p aria-live="polite">{stages[Math.min(stage, count - 1)]}</p>
        </div>
      )}
      <div ref={tip} className="sim-tip" hidden={!hovered}>{ask ? `Ask about ${hovered}` : hovered}</div>
      {ask && labels.length > 0 && (
        <div className="sim-asks">
          {labels.map(label => (
            <button
              key={label}
              type="button"
              className="nodrag nopan"
              onClick={event => {
                event.stopPropagation()
                ask(question(label))
              }}
            >
              Ask about {label}
            </button>
          ))}
        </div>
      )}
      {error && <div role="alert" className="sim-error">Frame stopped: {error}</div>}
    </div>
  )
}
