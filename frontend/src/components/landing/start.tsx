import Link from "next/link"

export function Start({ note }: { note?: string }) {
  return (
    <div className="start">
      <Link className="button" href="/sign-up">Start asking</Link>
      <p>{note}</p>
    </div>
  )
}
