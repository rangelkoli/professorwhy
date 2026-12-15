export function Start({ id, note }: { id?: string; note?: string }) {
  return (
    <div className="waitlist" id={id}>
      <a className="button" href="/sign-up">Start asking</a>
      <p>{note}</p>
    </div>
  )
}
