import { atom, getArrowInfo, type Atom, type Editor, type TLPageId, type TLShape, type TLShapeId } from 'tldraw'

export const directions = ['forward', 'backward', 'both'] as const
export const flowActions = [...directions, 'pause', 'resume', 'replay'] as const
export type FlowAction = (typeof flowActions)[number]
// path limits the signals to arrows between consecutive shapes in it; null animates every arrow.
type Playback = { direction: (typeof directions)[number]; paused: boolean; restart: number; path: TLShapeId[] | null }

// Playback belongs to the viewer, not the document or its undo stack.
const players = new WeakMap<Editor, Map<TLPageId, Atom<Playback>>>()

export function playback(editor: Editor) {
  let pages = players.get(editor)
  if (!pages) {
    pages = new Map()
    players.set(editor, pages)
  }
  const page = editor.getCurrentPageId()
  let player = pages.get(page)
  if (!player) {
    player = atom<Playback>('diagram playback', {
      direction: 'forward',
      paused: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
      restart: 0,
      path: null,
    })
    pages.set(page, player)
  }
  return player
}

export function controlFlow(editor: Editor, action: FlowAction, path?: TLShapeId[] | null) {
  const player = playback(editor)
  const prev = { ...player.get(), ...(path === undefined ? {} : { path }) }
  if (action === 'pause' || action === 'resume') {
    player.set({ ...prev, paused: action === 'pause' })
  } else {
    const direction = action === 'replay' ? prev.direction : action
    player.set({ ...prev, direction, paused: action === 'replay' ? false : prev.paused, restart: prev.restart + 1 })
  }
  const { direction, paused } = player.get()
  return { direction, paused }
}

function outline(editor: Editor, shape: TLShape) {
  return {
    id: shape.id,
    d: editor.getShapeGeometry(shape).getSvgPathData(true),
    transform: editor.getShapePageTransform(shape).toCssString(),
  }
}

type Outline = ReturnType<typeof outline>
type Route = Outline & { from?: Outline; to?: Outline; red: boolean }

// Each layer fires together. Break a cycle at its first arrow if there is no root.
function groupRoutes(routes: Route[]) {
  const steps: Route[][] = []
  let pending = routes
  while (pending.length) {
    const targets = new Set(pending.map(edge => edge.to?.id))
    const ready = pending.filter(edge => !edge.from || !targets.has(edge.from.id))
    if (!ready.length) ready.push(pending[0])
    steps.push(ready)
    const done = new Set(ready)
    pending = pending.filter(edge => !done.has(edge))
  }
  return steps
}

function onPath(path: TLShapeId[] | null, from?: TLShapeId, to?: TLShapeId) {
  if (!path) return true
  return path.some((id, i) => i > 0 && ((path[i - 1] === from && id === to) || (path[i - 1] === to && id === from)))
}

export function readRoutes(editor: Editor) {
  const { path } = playback(editor).get()
  const nodes = new Map<TLShapeId, Outline>()
  const routes: Route[] = []
  for (const shape of editor.getCurrentPageShapesSorted()) {
    if (shape.type !== 'arrow' || editor.isShapeHidden(shape) || !shape.opacity) continue
    const info = getArrowInfo(editor, shape)
    if (!info?.isValid) continue
    const matrix = editor.getShapePageTransform(shape)
    const terminal = (side: 'start' | 'end') => {
      // Hand-drawn arrows can be bound. Models often leave a gap before the node.
      const binding = info.bindings[side]
      const node = binding ? editor.getShape(binding.toId) : editor.getShapeAtPoint(
        matrix.applyToPoint(info[side].point),
        { filter: s => s.type === 'geo', hitInside: true, hitLocked: true, margin: 32 },
      )
      if (node?.type !== 'geo' || !node.opacity || editor.isShapeHidden(node)) return
      if (!nodes.has(node.id)) nodes.set(node.id, outline(editor, node))
      return nodes.get(node.id)
    }
    const edge = {
      ...outline(editor, shape), from: terminal('start'), to: terminal('end'),
      red: shape.props.color === 'red' || shape.props.color === 'light-red',
    }
    if (edge.d && onPath(path, edge.from?.id, edge.to?.id)) routes.push(edge)
  }
  return groupRoutes(routes)
}
