import Link from "next/link"

export function Start({ note }: { note?: string }) {
  return (
    <div className="start">
      <div className="actions">
        <Link className="button" href="/sign-up">Start learning</Link>
        <Link className="button ghost" href="/demo">Try a demo</Link>
      </div>
      <p>{note}</p>
    </div>
  )
}
