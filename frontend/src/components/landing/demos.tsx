import Link from "next/link"

import { demoLabel, demoSlug, lessons } from "@/components/live-board/simulation/demos"

export function Demos() {
  return (
    <section className="demos" id="demos" aria-labelledby="demos-title">
      <div className="wrap">
        <h2 id="demos-title">Try it now, no sign-in</h2>
        <p>Each one plays on the same whiteboard the live tutor draws on, narrated in the tutor’s voice. Pick one to open it, then drag, zoom, or draw on the board.</p>
        <ul>
          {Object.keys(lessons).map((name) => (
            <li key={name}>
              <Link href={`/demo?play=${demoSlug(name)}`}>
                {demoLabel(name)}
                <span aria-hidden="true">→</span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}
