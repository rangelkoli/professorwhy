import Image from "next/image"
import type { ReactNode } from "react"

const LAYERS = ["peaks", "hills", "forest"]

// The painting is cut into layers by depth, back to front, so they can move apart. Children are drawn on top,
// in the painting's own 3200 by 940 coordinates.
export function Scene({ children }: { children?: ReactNode }) {
  return (
    <div className="landscape">
      <div className="scene">
        <img className="sun" src="/sun.webp" alt="" />
        {LAYERS.map(layer => (
          <Image
            key={layer}
            className={layer}
            src={`/alpine/${layer}.webp`}
            alt=""
            fill
            loading="eager"
            sizes="(max-width: 48rem) 170vw, 160vw"
          />
        ))}
        {children}
      </div>
    </div>
  )
}
