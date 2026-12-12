import { DAYS_PER_YEAR, HISTORY_DAYS } from "../hist/calendar";
import { DAY, YEAR } from "./constants";

/**
 * Formats game time as a date of the Occupation, "Year 800, day 012, 09:14". The game clock counts
 * seconds from the end of the 800 recorded years (t = 0 is the first day of year 800).
 */
export function formatSimTime(t: number): string {
  const day = t / DAY + HISTORY_DAYS;
  const year = Math.floor(day / DAYS_PER_YEAR);
  const d = day - year * DAYS_PER_YEAR;
  const secs = (d - Math.floor(d)) * DAY;
  const hh = Math.floor(secs / 3600);
  const mm = Math.floor((secs - hh * 3600) / 60);
  return `Year ${year}, day ${String(Math.floor(d)).padStart(3, "0")}, ${pad(hh)}:${pad(mm)}`;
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
