import { useState } from 'react'
import { useEditor, useValue } from 'tldraw'
import { controlFlow, directions, playback, readRoutes } from './flow'
import './flow-player.css'

export function FlowPlayer() {
  const editor = useEditor()
  const page = useValue('flow page', () => editor.getCurrentPageId(), [editor])
  const steps = useValue('signal routes', () => readRoutes(editor), [editor])
  const { restart } = useValue(playback(editor))
  if (!steps.length) return null
  return <Sequence key={`${page}:${restart}`} steps={steps} />
}

function Sequence({ steps }: { steps: ReturnType<typeof readRoutes> }) {
  const editor = useEditor()
  const { direction, paused } = useValue(playback(editor))
  const viewBox = useValue('flow viewport', () => {
    const { x, y, w, h } = editor.getViewportPageBounds()
    return `${x} ${y} ${w} ${h}`
  }, [editor])
  const [beat, setBeat] = useState(0)
  const count = steps.length
  const done = beat >= (direction === 'both' ? 2 * count : count)
  const index = done ? count - 1 : beat % count
  const back = direction === 'backward' || (direction === 'both' && Math.floor(beat / count) % 2 === 1)
  const routes = steps[back ? count - 1 - index : index]
  const start = new Set(routes.map(r => back ? r.to : r.from))
  const end = new Set(routes.map(r => back ? r.from : r.to))
  const warm = back || routes.every(r => r.red)
  const toggle = paused ? 'Play' : 'Pause'

  return (
    <div className={`flow-player${paused ? ' paused' : ''}${warm ? ' warm' : ''}`}>
      <svg className="flow-layer" aria-hidden="true" viewBox={viewBox}>
        {!done && <g key={beat} className={`flow-step${back ? ' reverse' : ''}`}
          onAnimationEnd={event => {
            if (event.target === event.currentTarget) setBeat(b => b + 1)
          }}>
          {[...start].map(node => node && <path key={node.id} className="flow-node" d={node.d} transform={node.transform} />)}
          {routes.map(route => (
            <g key={route.id} className={route.red ? 'warm' : undefined} transform={route.transform}>
              <path className="flow-tail" d={route.d} pathLength="1" strokeDasharray="0.17 2" />
              <g className="flow-dot" strokeDasharray="0.001 2">
                <path d={route.d} pathLength="1" strokeWidth="27" strokeOpacity="0.2" />
                <path d={route.d} pathLength="1" strokeWidth="15" />
                <path d={route.d} pathLength="1" strokeWidth="7" stroke="white" />
              </g>
            </g>
          ))}
          {[...end].map(node => node && <path key={node.id} className="flow-node arriving" d={node.d} transform={node.transform} />)}
        </g>}
      </svg>
      <div className="flow-panel" role="group" aria-label="Diagram animation">
        <button type="button" title={`${toggle} animation`} aria-label={`${toggle} animation`}
          onClick={() => controlFlow(editor, paused ? 'resume' : 'pause')}>
          <svg viewBox="0 0 20 20" aria-hidden="true" fill="currentColor">
            <path d={paused ? 'M5 3 L17 10 5 17 Z' : 'M4 3h4v14H4zm8 0h4v14h-4z'} />
          </svg>
        </button>
        <button type="button" title="Replay animation" aria-label="Replay animation" onClick={() => controlFlow(editor, 'replay')}>
          <svg viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M3 3v5h5M3 8a7 7 0 1 1 1 6" />
          </svg>
        </button>
        <span className="flow-phase">{back ? 'Backward' : 'Forward'} {index + 1}/{count}</span>
        <select aria-label="Signal direction" value={direction}
          onChange={e => controlFlow(editor, directions[e.currentTarget.selectedIndex])}>
          {directions.map(value => (
            <option key={value} value={value}>
              {value === 'both' ? 'Both ways' : value === 'forward' ? 'Forward only' : 'Backward only'}
            </option>
          ))}
        </select>
      </div>
    </div>
  )
}
