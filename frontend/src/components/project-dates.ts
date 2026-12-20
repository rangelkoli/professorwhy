const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

export function dayParts(iso: string): { y: number; m: number; d: number } {
  const [y, m, d] = iso.split("-").map(Number);
  return { y, m, d };
}

export function shortDay(iso: string): string {
  const { m, d } = dayParts(iso);
  return `${MONTHS[m - 1].slice(0, 3)} ${d}`;
}

export function longDay(iso: string): string {
  const { y, m, d } = dayParts(iso);
  return `${MONTHS[m - 1].slice(0, 3)} ${d}, ${y}`;
}

export function monthName(month: number): string {
  return MONTHS[month - 1];
}
