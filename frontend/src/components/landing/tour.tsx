"use client"

import { useState } from "react"

type Step = {
  title: string
  text: string
}

const steps: Step[] = [
  {
    title: "Ask a question",
    text: "Start with something you want to understand, like “Why are mountains cold?”",
  },
  {
    title: "Follow the path",
    text: "The whiteboard lays out each step in order, so you always know where you are.",
  },
  {
    title: "Ask on any step",
    text: "Pick a step and ask a follow-up without losing your place.",
  },
  {
    title: "Keep your thread",
    text: "Every project and conversation stays with your account.",
  },
]

export function Tour() {
  const [active, setActive] = useState(0)

  return (
    <section className="tour" id="how-it-works" aria-labelledby="tour-title">
      <div className="wrap">
        <h2 id="tour-title">Bring your own question</h2>
        <ol data-playing="true">
          {steps.map(({ title, text }, index) => (
            <li key={title}>
              <button type="button" aria-pressed={index === active} onClick={() => setActive(index)}>
                <strong>{title}</strong>
                <span>{text}</span>
                {index === active && (
                  <svg viewBox="0 0 300 12" preserveAspectRatio="none" aria-hidden="true"
                    onAnimationEnd={() => setActive((index + 1) % steps.length)}>
                    <path d="M3 8C50 3 110 10 170 5S270 3 297 7" />
                  </svg>
                )}
              </button>
            </li>
          ))}
        </ol>
      </div>
    </section>
  )
}
