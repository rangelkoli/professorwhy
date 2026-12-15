"use client"

import { useRef, useState } from "react"
import type { KeyboardEvent, ReactNode } from "react"
import { Air } from "@/components/landing/air"

type Answer = {
  label: string
  feedback: string
  sketch: ReactNode
  correct?: boolean
}

const answers: Answer[] = [
  {
    label: "The air gets squeezed together.",
    feedback: "Try again. Squeezing air actually warms it up. Think about what happens to pressure as you climb.",
    sketch: <>
      <Air x={150} y={100} r={32} />
      <path d="M62 100H104M92 90L104 100L92 110M238 100H196M208 90L196 100L208 110M150 16V54M140 42L150 54L160 42M150 184V146M140 158L150 146L160 158" />
    </>,
  },
  {
    label: "The air expands as pressure drops.",
    correct: true,
    feedback: "Exactly. As the air expands, it uses energy to push the surrounding air aside. That cools it down.",
    sketch: <>
      <Air x={150} y={100} r={58} />
      <path d="M82 100H40M52 90L40 100L52 110M218 100H260M248 90L260 100L248 110M150 32V4M140 14L150 4L160 14M150 168V196M140 186L150 196L160 186" />
    </>,
  },
  {
    label: "The air moves farther from the sun.",
    feedback: "Try again. The distance to the sun barely changes. What changes is the weight of the air above you.",
    sketch: <>
      <Air x={72} y={142} r={36} />
      <path d="M112 114L190 66M124 118L112 114L115 102M187 78L190 66L178 63" />
      <circle className="sketch-sun" cx="230" cy="44" r="26" />
      <path d="M230 6V-4M268 44H278M257 17L264 10M257 71L264 78M230 82V92M203 71L196 78M203 17L196 10" />
    </>,
  },
]

export function LessonCheck() {
  const [choice, setChoice] = useState<Answer | null>(null)
  const [attempt, setAttempt] = useState(0)
  const buttons = useRef<Array<HTMLButtonElement | null>>([])

  function pick(answer: Answer) {
    setChoice(answer)
    setAttempt(n => n + 1)
  }

  // A radio group moves and selects with the arrow keys, so one tab stop reaches every answer.
  function onKeyDown(event: KeyboardEvent, index: number) {
    const moves: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }
    const move = moves[event.key]
    const next = move ? (index + move + answers.length) % answers.length : event.key === "Home" ? 0 : event.key === "End" ? answers.length - 1 : null
    if (next === null) return
    event.preventDefault()
    buttons.current[next]?.focus()
    pick(answers[next])
  }

  return (
    <section id="check" className="check wrap" aria-labelledby="check-title">
      <h2 id="check-title" tabIndex={-1}>Did it stick? Why does air cool as it rises?</h2>
      <div className="answers" role="radiogroup" aria-labelledby="check-title">
        {answers.map((answer, index) => (
          <button
            key={answer.label}
            ref={el => { buttons.current[index] = el }}
            type="button"
            role="radio"
            aria-checked={choice === answer}
            tabIndex={choice ? (choice === answer ? 0 : -1) : index === 0 ? 0 : -1}
            data-correct={!!answer.correct}
            onClick={() => pick(answer)}
            onKeyDown={event => onKeyDown(event, index)}
          >
            <svg className="sketch" viewBox="0 -10 300 216" aria-hidden="true"><g filter="url(#rough)">{answer.sketch}</g></svg>
            {answer.label}
            {/* The red or green marker that circles your pick, the way a click does in the app. */}
            <svg className="pick-ring" aria-hidden="true"><g filter="url(#rough)"><rect pathLength="1" x="2%" y="2%" width="96%" height="96%" rx="48" /></g></svg>
          </button>
        ))}
      </div>
      <p role="status">
        {choice ? choice.feedback : "Pick the drawing that explains it."}
        {attempt > 1 && <span className="sr-only"> Answer {attempt}.</span>}
      </p>
    </section>
  )
}
