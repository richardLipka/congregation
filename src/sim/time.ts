import { DAY, YEAR } from "./constants";

/** Formats simulation time (seconds since epoch) as "Year 1, day 001, 00:00". */
export function formatSimTime(t: number): string {
  const year = Math.floor(t / YEAR);
  const rem = t - year * YEAR;
  const day = Math.floor(rem / DAY);
  const secs = rem - day * DAY;
  const hh = Math.floor(secs / 3600);
  const mm = Math.floor((secs - hh * 3600) / 60);
  return `Year ${year + 1}, day ${String(day + 1).padStart(3, "0")}, ${pad(hh)}:${pad(mm)}`;
}

/** Formats a duration in seconds compactly, e.g. "42 min 07 s", "3.2 d", "1.41 yr". */
export function formatDuration(s: number): string {
  const a = Math.abs(s);
  if (a < 60) return `${a.toFixed(1)} s`;
  if (a < 3600) return `${Math.floor(a / 60)} min ${pad(Math.floor(a % 60))} s`;
  if (a < DAY) return `${(a / 3600).toFixed(2)} h`;
  if (a < YEAR) return `${(a / DAY).toFixed(1)} d`;
  return `${(a / YEAR).toFixed(2)} yr`;
}

function pad(n: number): string {
  return String(n).padStart(2, "0");
}
