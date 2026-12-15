import type { ReactNode } from "react"

// The painting is cut into layers by depth, back to front, so they can move apart. Children are drawn on top,
// in the painting's own 3200 by 940 coordinates.
export function Scene({ children }: { children?: ReactNode }) {
  return (
    <div className="landscape">
      <div className="scene">
        <img className="sun" src="/sun.webp" alt="" />
        {["peaks", "hills", "forest"].map(layer => <img key={layer} className={layer} src={`/alpine/${layer}.webp`} alt="" />)}
        {children}
      </div>
    </div>
  )
}
