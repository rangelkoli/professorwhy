// Nine molecules in a unit circle. Every pocket of air holds the same nine, so a bigger pocket reads as thinner air.
const molecules: Array<[number, number]> = [[0, 0], [.52, .1], [-.5, -.16], [.12, -.56], [-.16, .54], [.5, -.46], [-.56, .36], [.44, .58], [-.4, -.6]]

export function Air({ x, y, r }: { x: number; y: number; r: number }) {
  return (
    <>
      <circle className="pocket" pathLength="1" cx={x} cy={y} r={r} />
      {molecules.map(([dx, dy]) => <circle key={`${dx} ${dy}`} className="molecule" cx={x + dx * r} cy={y + dy * r} r="4.5" />)}
    </>
  )
}
