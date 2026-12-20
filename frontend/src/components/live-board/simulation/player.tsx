import { useEffect, useRef, useState } from 'react'
import { HTMLContainer, useEditor, useValue } from 'tldraw'
import { timeAt, type Simulation } from './scene'
import { sandbox } from './sandbox'
import './simulation.css'

export function Player({ shape }: { shape: Simulation }) {
  const editor = useEditor()
  const { id, props: p } = shape
  const { code, duration, space } = p
  const canvas = useRef<HTMLCanvasElement>(null)
  const [error, setError] = useState('')
  const dark = useValue('dark mode', () => editor.getColorMode() === 'dark', [editor])
  const darkRef = useRef(dark)
  useEffect(() => { darkRef.current = dark }, [dark])

  useEffect(() => {
    const runner = sandbox({ code, duration, space })
    const ctx = canvas.current!.getContext('2d')!
    let closed = false
    let frame = 0
    let last = -Infinity
    let previous: Simulation['props'] | undefined
    let painted = darkRef.current
    async function draw(now: number) {
      const props = editor.getShape<Simulation>(id)?.props
      if (closed || !props) return
      if ((previous !== props || painted !== darkRef.current || (!props.paused && now - last >= 30)) && !editor.getCulledShapes().has(id)) {
        last = now
        previous = props
        painted = darkRef.current
        const t = timeAt(props, now)
        try {
          const bitmap = await runner.frame(t, props.value, false, painted)
          if (closed) { bitmap.close(); return }
          ctx.clearRect(0, 0, 1800, 960)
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
      runner.stop()
    }
  }, [code, duration, space, editor, id])

  return (
    <HTMLContainer>
      <div className="simulation" style={{ transform: `scale(${p.w / 900}, ${p.h / 480})` }}>
        <canvas ref={canvas} width="1800" height="960" aria-label={p.title} role="img" />
        {error && <div role="alert" className="sim-error">Frame stopped: {error}</div>}
      </div>
    </HTMLContainer>
  )
}
