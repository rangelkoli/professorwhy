import Image from "next/image"
import type { ReactNode } from "react"

const LAYERS = ["peaks", "hills", "forest"]

// The painting is cut into layers by depth, back to front, so they can move apart. Children are drawn on top,
// in the painting's own 3200 by 940 coordinates. Only the hero passes eager, so the night copy loads lazily.
export function Scene({ children, eager, sizes }: { children?: ReactNode; eager?: boolean; sizes: string }) {
  return (
    <div className="landscape">
      <div className="scene">
        <img className="sun" src="/sun.webp" alt="" width={340} height={340} decoding="async" />
        {LAYERS.map(layer => (
          <Image
            key={layer}
            className={layer}
            src={`/alpine/${layer}.webp`}
            alt=""
            fill
            preload={eager}
            loading={eager ? "eager" : "lazy"}
            sizes={sizes}
          />
        ))}
        {children}
      </div>
    </div>
  )
}
