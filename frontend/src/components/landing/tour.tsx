const features = [
  {
    title: "Plans your course",
    text: "Tell it what you want to learn. A few placement questions find what you already know, then it lays out a roadmap of topics.",
  },
  {
    title: "Teaches on a whiteboard",
    text: "Each topic plays as a narrated lesson drawn step by step, with a quick check after every part.",
  },
  {
    title: "Reteaches when you’re stuck",
    text: "Miss a check or say “lost me” and it detours into a simpler explanation, then picks up where you left off.",
  },
  {
    title: "Talks with you live",
    text: "Ask out loud and a voice tutor answers while it draws diagrams and runs simulations on a shared board.",
  },
  {
    title: "Brings it back before you forget",
    text: "Finished topics become flashcards on a spaced-review schedule, so each review lands right before it would slip.",
  },
  {
    title: "Remembers what you know",
    text: "Chat, notes, and lessons feed a knowledge sheet and a mastery map, so the next lesson starts from where you are.",
  },
]

export function Tour() {
  return (
    <section className="tour" id="how-it-works" aria-labelledby="tour-title">
      <div className="wrap">
        <h2 id="tour-title">What professorwhy does</h2>
        <ol>
          {features.map(({ title, text }) => (
            <li key={title}>
              <strong>{title}</strong>
              <span>{text}</span>
            </li>
          ))}
        </ol>
      </div>
    </section>
  )
}
