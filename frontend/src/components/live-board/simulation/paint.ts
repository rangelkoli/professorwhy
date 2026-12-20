// Only these bounded, scalar commands can reach the real drawing context.
function number(n: unknown, limit = 4096): number {
  if (typeof n !== 'number' || !Number.isFinite(n) || Math.abs(n) > limit) throw new Error('Invalid drawing coordinate or size.')
  return n
}

function color(c: unknown = '#1e1e1e'): string {
  if (typeof c !== 'string' || !/^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i.test(c)) {
    throw new Error('Use hex colors like #1971c2 or #1971c280.')
  }
  return c
}

// Dark mode flips lightness and keeps hue, so dark ink on paper becomes light ink on the dark board.
export function night(c: string): string {
  const hex = c.length < 6 ? c.slice(1).replace(/./g, d => d + d) : c.slice(1)
  const [r, g, b] = [0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2
  const shift = 1 - 2 * l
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

export function paint(ctx: Context, commands: unknown, dark = false) {
  const ink = (c?: unknown) => (dark ? night(color(c)) : color(c))
  if (!Array.isArray(commands) || !commands.length || commands.length > 600) throw new Error('Draw 1–600 elements per frame.')
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.textBaseline = 'middle'
  for (const cmd of commands) {
    if (!Array.isArray(cmd) || cmd.length > 9) throw new Error('Invalid drawing command.')
    const [kind, a, b, c, d, e, f, dashed] = cmd
    if (kind === 'text') {
      if (typeof a !== 'string' && typeof a !== 'number') throw new Error('Use text(label, x, y, size, color, align).')
      ctx.font = `500 ${Math.max(8, number(d ?? 18, 96))}px system-ui, sans-serif`
      ctx.textAlign = f === 'left' || f === 'right' ? f : 'center'
      ctx.fillStyle = ink(e)
      ctx.fillText(String(a).slice(0, 160), number(b), number(c))
      continue
    }
    const x = number(a), y = number(b)
    ctx.beginPath()
    switch (kind) {
      case 'line':
      case 'arrow':
      case 'ellipse': {
        const u = number(c), v = number(d)
        ctx.lineWidth = Math.max(0.5, number(f ?? 2, 60))
        ctx.strokeStyle = ink(e)
        if (dashed === true) ctx.setLineDash([5, 6])
        if (kind === 'ellipse') ctx.ellipse(x, y, Math.abs(u), Math.abs(v), 0, 0, tau)
        else {
          ctx.moveTo(x, y)
          ctx.lineTo(u, v)
        }
        ctx.stroke()
        ctx.setLineDash([])
        if (kind === 'arrow') {
          const angle = Math.atan2(v - y, u - x)
          const len = 8 + ctx.lineWidth * 1.4
          ctx.beginPath()
          for (const delta of [-0.5, 0.5]) {
            ctx.moveTo(u, v)
            ctx.lineTo(u - len * Math.cos(angle + delta), v - len * Math.sin(angle + delta))
          }
          ctx.stroke()
        }
        break
      }
      case 'rect':
        ctx.fillStyle = ink(e)
        ctx.beginPath()
        ctx.roundRect(x, y, number(c), number(d), Math.abs(number(f ?? 0, 500)))
        ctx.fill()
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
        if (kind === 'sphere') {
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
        }
        break
      }
      default: throw new Error('Unknown drawing command.')
    }
  }
}
