import { DAY } from "../sim/constants";

/**
 * Calendar of the history engine. Day 0 is the landing of the cradles, the first day of year 0 of
 * the Occupation; the recorded history ends after HISTORY_YEARS years, at game time t = 0 (the game's
 * clock counts seconds from the end of the history, so the past has negative times).
 */
export const HISTORY_YEARS = 800;
export const DAYS_PER_YEAR = 365.25;
export const HISTORY_DAYS = Math.round(HISTORY_YEARS * DAYS_PER_YEAR);
/** Days in a "month" of the engine's monthly cadences. */
export const MONTH_DAYS = 30;

/** Game time (s) of a history day (fractional days allowed). */
export const tOfDay = (day: number, historyDays = HISTORY_DAYS): number => (day - historyDays) * DAY;
/** History day of a game time. */
export const dayOfT = (t: number, historyDays = HISTORY_DAYS): number => t / DAY + historyDays;

export const yearOfDay = (day: number): number => Math.floor(day / DAYS_PER_YEAR);
export const dayOfYear = (year: number): number => Math.ceil(year * DAYS_PER_YEAR);

/** "Year 312, day 045" (years and days counted from 0, as the Occupation counts them). */
export function formatHistoryDate(day: number): string {
  const y = yearOfDay(day);
  const d = Math.floor(day - y * DAYS_PER_YEAR);
  return `Year ${y}, day ${String(d).padStart(3, "0")}`;
}
