"use client"

import { useState } from "react"
import type { CSSProperties } from "react"
import { Air } from "@/components/landing/air"
import { Scene } from "@/components/landing/scene"

type Tone = "red" | "plum" | "violet" | "blue"

type Part = {
  tone: Tone
  air: { x: number; y: number; r: number }
  label: { x: number; y: number; textAnchor: "start" | "middle" | "end"; text: string }
  arrow?: string
  note: [string, string, string]
}

// One part = one idea: a short note, plus one more pocket of air on the painting.
// Positions are in the painting's coordinates and follow the ridge up to the tallest peak.
const parts: Part[] = [
  { tone: "red", air: { x: 2096, y: 378, r: 25 }, label: { x: 2096, y: 330, textAnchor: "middle", text: "25 °C" },
    note: ["Start in the valley. The air here is squeezed by all the air stacked above it. That squeeze is ", "pressure", "."] },
  { tone: "plum", air: { x: 2330, y: 296, r: 38 }, label: { x: 2290, y: 238, textAnchor: "end", text: "less pressure" },
    arrow: "M2134 370Q2214 348 2280 314M2256 314L2280 314L2267 334",
    note: ["Wind pushes the air up the slope. Higher up there is less air on top, so the pressure ", "drops", "."] },
  { tone: "violet", air: { x: 2556, y: 126, r: 54 }, label: { x: 2494, y: 84, textAnchor: "end", text: "spreads out" },
    arrow: "M2372 268Q2450 230 2502 176M2478 182L2502 176L2502 200",
    note: ["With less squeeze, the air ", "spreads out", ". Spreading takes energy, and the air pays with its own heat."] },
  { tone: "blue", air: { x: 2838, y: -14, r: 74 }, label: { x: 2932, y: -112, textAnchor: "end", text: "−1 °C at 4,000 m" },
    arrow: "M2616 92Q2690 44 2754 20M2730 14L2754 20L2742 42",
    note: ["So it cools, about 6.5 °C for every 1,000 m. A 25 °C valley means roughly ", "−1 °C", " at 4,000 m."] },
]

export function Lesson() {
  // 0 is the overview, with the whole drawing on show.
  const [step, setStep] = useState(0)
  const part = parts[step - 1]
  const last = step === parts.length

  return (
    <>
      <Scene>
        <svg className="air" viewBox="0 0 3200 940" role="img" aria-label="A pocket of air climbs the mountain. It starts small at 25 °C in the valley, grows as the pressure drops, and reaches −1 °C at 4,000 m.">
          {parts.map(({ tone, air, label: { text, ...label }, arrow }, i) => (
            // A new key replays the drawing when its step comes up.
            <g key={step === i + 1 ? "now" + i : i} className={`${tone}${step > 0 && i >= step ? " later" : ""}`} style={{ "--i": step ? 0 : i + 2 } as CSSProperties}>
              <g filter="url(#rough)">
                {arrow && <path pathLength="1" d={arrow} />}
                <Air {...air} />
              </g>
              <text {...label}>{text}</text>
            </g>
          ))}
        </svg>
      </Scene>
      <div className="lesson wrap" id="lesson">
        <div aria-live="polite">
          <h2>Why are mountains cold?</h2>
          {part
            ? <p key={step}>{part.note[0]}<b className={part.tone}>{part.note[1]}</b>{part.note[2]}</p>
            : <p>Follow one pocket of air from the warm valley to the freezing summit.</p>}
        </div>
        <div className="dock">
          {step > 0 && <>
            <button type="button" onClick={() => setStep(step - 1)} aria-label="Back">←</button>
            <span>{step} of {parts.length}</span>
          </>}
          {last
            ? <a className="go" href="#check">Take the quiz</a>
            : <button type="button" className="go" onClick={() => setStep(step + 1)}>{step ? "Next" : "Start the lesson"}</button>}
        </div>
      </div>
    </>
  )
}
