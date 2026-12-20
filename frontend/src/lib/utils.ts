export { cn } from "cn"

/** The API answers 503 when its first database connection after idle fails; the next attempt reconnects. */
export async function fetchRetrying503(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const res = await fetch(input, init)
  return res.status === 503 ? fetch(input, init) : res
}
