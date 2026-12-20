// Only these bounded, scalar commands can reach the real drawing context.
function number(n: unknown, limit = 4096): number {
  if (typeof n !== 'number' || !Number.isFinite(n) || Math.abs(n) > limit) throw new Error('Invalid drawing coordinate or size.')
  return n
}

function color(c: unknown): string {
  c ??= '#1e1e1e'
  if (typeof c !== 'string' || !/^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i.test(c)) {
    throw new Error('Use hex colors like #1971c2 or #1971c280.')
  }
  return c
}

// Dark mode flips lightness and keeps hue, so dark ink on paper becomes light ink on the dark board.
// Mid-tone marks (blue, red, violet, grey) would flip to about the same dim lightness, so they are
// lifted to a readable floor instead. Pale tints and dark ink stay outside the band and flip as usual.
// ponytail: hard band edges at 0.3 and 0.7; blend toward the edges if a palette colour lands near one.
export function night(c: string): string {
  const hex = c.length < 6 ? c.slice(1).replace(/./g, d => d + d) : c.slice(1)
  const [r, g, b] = [0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2
  const shift = (l > 0.3 && l < 0.7 ? Math.max(1 - l, 0.62) : 1 - l) - l
  const out = [r, g, b].map(v => Math.round(Math.min(1, Math.max(0, v + shift)) * 255).toString(16).padStart(2, '0'))
  return `#${out.join('')}${hex.slice(6)}`
}

// Fading to 'transparent' would blend through black and leave a grey rim on white paper.
function clear(c: string) {
  const hex = c.length < 6 ? c.slice(1, 4).replace(/./g, d => d + d) : c.slice(1, 7)
  return `#${hex}00`
}

type Context = OffscreenCanvasRenderingContext2D
const tau = 2 * Math.PI
export const MAX_DRAWS = 1500
const MAX_POINTS = 800
const MAX_HOTSPOTS = 24

/** A labelled region of the 900 by 480 canvas that the learner can point at and ask about. */
export type Hotspot = { x: number; y: number; w: number; h: number; label: string }

/** The smallest hotspot containing the point, so a part wins over the whole it sits in. */
export function hit(spots: Hotspot[], x: number, y: number) {
  let best: Hotspot | undefined
  for (const s of spots) {
    if (x < s.x || y < s.y || x > s.x + s.w || y > s.y + s.h) continue
    if (!best || s.w * s.h < best.w * best.h) best = s
  }
  return best
}

function points(p: unknown): number[] {
  if (!Array.isArray(p) || p.length < 4 || p.length % 2 || p.length > MAX_POINTS * 2) {
    throw new Error(`Use path([x1,y1,x2,y2,...]) with 2–${MAX_POINTS} points.`)
  }
  return p.map(n => number(n))
}

// Smooth curves pass through the midpoints between points, so dense samples stay faithful.
function trace(ctx: Context, xy: number[], closed: boolean, smooth: boolean) {
  const n = xy.length / 2
  if (!smooth || n < 3) {
    ctx.moveTo(xy[0], xy[1])
    for (let i = 1; i < n; i++) ctx.lineTo(xy[2 * i], xy[2 * i + 1])
    if (closed) ctx.closePath()
    return
  }
  const mid = (i: number, j: number) => [(xy[2 * i] + xy[2 * j]) / 2, (xy[2 * i + 1] + xy[2 * j + 1]) / 2]
  if (closed) {
    const [sx, sy] = mid(n - 1, 0)
    ctx.moveTo(sx, sy)
    for (let i = 0; i < n; i++) {
      const [mx, my] = mid(i, (i + 1) % n)
      ctx.quadraticCurveTo(xy[2 * i], xy[2 * i + 1], mx, my)
    }
    ctx.closePath()
    return
  }
  ctx.moveTo(xy[0], xy[1])
  for (let i = 1; i < n - 1; i++) {
    const [mx, my] = mid(i, i + 1)
    ctx.quadraticCurveTo(xy[2 * i], xy[2 * i + 1], mx, my)
  }
  ctx.lineTo(xy[2 * n - 2], xy[2 * n - 1])
}

/** Draws the frame and returns its hotspots, which draw nothing. */
export function paint(ctx: Context, commands: unknown, dark = false): Hotspot[] {
  const spots: Hotspot[] = []
  const ink = (c?: unknown) => (dark ? night(color(c)) : color(c))
  const width = (w: unknown, fallback = 2) => Math.max(0.5, number(w ?? fallback, 60))
  function outline(stroke: unknown, w: unknown, dashed = false) {
    if (stroke === undefined || stroke === null) return
    ctx.lineWidth = width(w)
    ctx.strokeStyle = ink(stroke)
    if (dashed) ctx.setLineDash([5, 6])
    ctx.stroke()
    ctx.setLineDash([])
  }
  if (!Array.isArray(commands) || !commands.length || commands.length > MAX_DRAWS) {
    throw new Error(`Draw 1–${MAX_DRAWS} elements per frame.`)
  }
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.textBaseline = 'middle'
  for (const cmd of commands) {
    if (!Array.isArray(cmd) || cmd.length > 9) throw new Error('Invalid drawing command.')
    const [kind, a, b, c, d, e, f, g, h] = cmd
    if (kind === 'hotspot') {
      if (typeof e !== 'string') throw new Error('Use hotspot(x, y, w, h, label).')
      const spot = { x: number(a), y: number(b), w: number(c), h: number(d), label: e.trim().slice(0, 40) }
      if (spot.w > 0 && spot.h > 0 && spot.label && spots.length < MAX_HOTSPOTS) spots.push(spot)
      continue
    }
    if (kind === 'text') {
      if (typeof a !== 'string' && typeof a !== 'number') throw new Error('Use text(label, x, y, size, color, align, bold).')
      ctx.font = `${g === true ? 700 : 500} ${Math.max(8, number(d ?? 18, 96))}px system-ui, sans-serif`
      ctx.textAlign = f === 'left' || f === 'right' ? f : 'center'
      ctx.fillStyle = ink(e)
      ctx.fillText(String(a).slice(0, 160), number(b), number(c))
      continue
    }
    ctx.beginPath()
    if (kind === 'path') {
      trace(ctx, points(a), e === true, g === true)
      if (d !== undefined && d !== null) {
        ctx.fillStyle = ink(d)
        ctx.fill()
      }
      outline(b, c, f === true)
      continue
    }
    const x = number(a), y = number(b)
    switch (kind) {
      case 'line':
      case 'arrow':
      case 'ellipse': {
        const u = number(c), v = number(d)
        if (kind === 'ellipse') ctx.ellipse(x, y, Math.abs(u), Math.abs(v), 0, 0, tau)
        else {
          ctx.moveTo(x, y)
          ctx.lineTo(u, v)
        }
        outline(e ?? '#1e1e1e', f, g === true)
        if (kind === 'arrow') {
          const angle = Math.atan2(v - y, u - x)
          const len = 9 + ctx.lineWidth * 1.8
          ctx.beginPath()
          ctx.moveTo(u + Math.cos(angle) * ctx.lineWidth, v + Math.sin(angle) * ctx.lineWidth)
          for (const delta of [-0.42, 0.42]) ctx.lineTo(u - len * Math.cos(angle + delta), v - len * Math.sin(angle + delta))
          ctx.closePath()
          ctx.fillStyle = ctx.strokeStyle
          ctx.fill()
        }
        break
      }
      case 'arc': {
        const r = Math.abs(number(c, 1200))
        const start = number(d), end = number(e)
        if (h !== undefined && h !== null) {
          ctx.moveTo(x, y)
          ctx.arc(x, y, r, start, end, end < start)
          ctx.closePath()
          ctx.fillStyle = ink(h)
          ctx.fill()
          ctx.beginPath()
        }
        ctx.arc(x, y, r, start, end, end < start)
        outline(f ?? '#1e1e1e', g)
        break
      }
      case 'rect':
        ctx.roundRect(x, y, number(c), number(d), Math.abs(number(f ?? 0, 500)))
        if (e !== undefined && e !== null) {
          ctx.fillStyle = ink(e)
          ctx.fill()
        }
        outline(g, h)
        break
      case 'circle':
      case 'sphere':
      case 'glow': {
        const r = Math.abs(number(c, 1200))
        if (r === 0) break
        const fill = ink(d)
        ctx.arc(x, y, r, 0, tau)
        if (kind === 'glow') {
          const glow = ctx.createRadialGradient(x, y, 0, x, y, r)
          glow.addColorStop(0, fill)
          glow.addColorStop(1, clear(fill))
          ctx.globalAlpha = 0.5
          ctx.fillStyle = glow
          ctx.fill()
          ctx.globalAlpha = 1
          break
        }
        ctx.fillStyle = fill
        ctx.fill()
        if (kind === 'circle') {
          outline(e, f)
          break
        }
        const angle = number(e ?? -2.2)
        const shade = ctx.createRadialGradient(x + r * 0.5 * Math.cos(angle), y + r * 0.5 * Math.sin(angle), 0, x, y, r)
        shade.addColorStop(0, '#ffffffa0')
        shade.addColorStop(0.45, '#ffffff00')
        shade.addColorStop(0.85, '#1e1e1e1c')
        shade.addColorStop(1, '#1e1e1e55')
        ctx.fillStyle = shade
        ctx.fill()
        ctx.lineWidth = 1
        ctx.strokeStyle = ink('#1e1e1e40')
        ctx.stroke()
        break
      }
      default: throw new Error('Unknown drawing command.')
    }
  }
  return spots
}
