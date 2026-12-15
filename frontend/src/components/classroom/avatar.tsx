import type { Look } from "@/lib/classroom";

// A 36px portrait of the same student drawn at the desk, for the roster.
export function Avatar({ look }: { look: Look }) {
  return (
    <svg viewBox="0 0 40 40" className="size-9 shrink-0" aria-hidden="true">
      <circle cx="20" cy="20" r="20" fill={look.shirt} />
      <circle cx="20" cy="23" r="8.6" fill={look.skin} />
      {look.style === "curls" ? (
        <>
          <circle cx="14" cy="17" r="4.6" fill={look.hair} />
          <circle cx="20" cy="15.4" r="4.9" fill={look.hair} />
          <circle cx="26" cy="17" r="4.6" fill={look.hair} />
        </>
      ) : (
        <path
          d="M11.4,23 C11.4,15.6 15,13 20,13 C25,13 28.6,15.6 28.6,23 C27.2,18.8 24.4,17.6 20,17.6 C15.6,17.6 12.8,18.8 11.4,23 Z"
          fill={look.hair}
        />
      )}
      {look.style === "bun" && <circle cx="20" cy="11" r="3.4" fill={look.hair} />}
      {look.style === "ponytail" && <circle cx="28.6" cy="22" r="3.2" fill={look.hair} />}
      <circle cx="17.2" cy="22.4" r="1" fill="#2b2320" />
      <circle cx="22.8" cy="22.4" r="1" fill="#2b2320" />
    </svg>
  );
}
