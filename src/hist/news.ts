import { AU, SUN_GM } from "../sim/constants";
import { DAYS_PER_YEAR, MONTH_DAYS } from "./calendar";
import { NONE, type HistoryEngine, type Polity } from "./engine";
import { HIST } from "./params";
import { S, T } from "./people";
import { DIPLO } from "./record";

/**
 * Information (history-engine-design.md §7, milestone 5). Each realm keeps a knowledge store about the
 * others, and its rulers decide on it, never on the true state.
 *
 * - What is public (who holds which habitats, who rules, wars and peace) goes by radio. Only realms
 *   whose capital keeps long-range transmitters hear it the same day; the rest hear it from ships.
 * - What is secret (the size of a navy) goes by ship: traders bring news of the realms they trade
 *   with, as old as their voyage, and spymasters send couriers to rivals and enemies.
 * - Without fresh news a realm guesses from a realm's size, and the guess has honest errors that
 *   grow with distance.
 * - Treacherous rulers and their spymasters plant false rumours: that a rival is weak (to lure a third
 *   realm into a war with it) or that they themselves are strong. Paranoid rulers seldom believe them;
 *   the next ship with true news undoes them.
 */

const YEAR = DAYS_PER_YEAR;
/** Months of navy history each realm keeps, so news can be as old as its voyage. */
const HISTORY_MONTHS = 48;

/** What one realm knows of another's navy. */
export interface Intel {
  /** Day the facts are from. */
  asOf: number;
  navy: number;
  /** Who planted it (a false rumour), or NONE for true news. */
  src: number;
  /** A planted rumour that the realm is weak (a lure), rather than strong. */
  weak?: boolean;
}

/** Days a ship (or a courier) takes between two orbits: a Hohmann half-ellipse. */
export function shipDays(e: HistoryEngine, i: number, j: number): number {
  const s = (e.semiMajor(i) + e.semiMajor(j)) / 2;
  const courier = 0.6; // couriers and merchants fly faster than the minimum-energy arc
  return Math.max(10, (courier * Math.PI * Math.sqrt((s * s * s) / SUN_GM)) / 86400);
}

/** Ships of a realm: at home and out in fleets. */
export function shipsOf(e: HistoryEngine, p: Polity): number {
  let n = p.navy;
  for (const f of e.liveFleets) if (f.polity === p.id) n += f.ships;
  return n;
}

/** Monthly (at the council): log the navy, refresh radio, and let the spymaster's couriers report. */
export function newsMonth(e: HistoryEngine, p: Polity): void {
  const month = Math.floor(e.day / MONTH_DAYS);
  p.navyLog[month % HISTORY_MONTHS] = shipsOf(e, p);
  p.navyLogMonth = month;
  const radio = e.culture[p.capital]! >= HIST.radioCulture;
  if (radio !== p.radio) {
    p.radio = radio;
    e.radioLog.push(e.day, p.id, radio ? 1 : 0);
  }
  // Couriers from the spymaster bring true news of enemies and rivals.
  const spy = p.seats[2]!;
  if (spy < 0 || !e.people.alive(spy)) return;
  const chance = 0.04 + e.people.skill(spy, S.intrigue) / 120;
  for (const q of watched(e, p))
    if (e.rng.next() < chance) {
      const o = e.polities[q]!;
      hear(e, p, o, e.day - shipDays(e, p.capital, o.capital));
    }
}

/** Realms a court watches: its enemies, the target of its goals, embargoed realms and those at war near it. */
function watched(e: HistoryEngine, p: Polity): number[] {
  const out = new Set<number>();
  for (const w of p.wars) {
    const war = e.wars[w]!;
    for (const q of war.sideA.has(p.id) ? war.sideD : war.sideA) out.add(q);
  }
  if (p.goalTarget >= 0) out.add(p.goalTarget);
  for (const q of p.embargo) out.add(q);
  out.delete(p.id);
  return [...out].filter((q) => e.polities[q]!.ended < 0);
}

/** A realm's navy on a past day (from its log; older than the log: the oldest entry). */
function navyOn(p: Polity, day: number): number {
  const month = Math.floor(day / MONTH_DAYS);
  const back = Math.min(HISTORY_MONTHS - 1, Math.max(0, p.navyLogMonth - month));
  const m = p.navyLogMonth - back;
  return m < 0 ? p.navy : p.navyLog[((m % HISTORY_MONTHS) + HISTORY_MONTHS) % HISTORY_MONTHS]!;
}

/** True news of q reaches p, as of a day (by a ship, a courier or a sighting). */
export function hear(e: HistoryEngine, p: Polity, q: Polity, asOf: number): void {
  if (p.id === q.id) return;
  const old = p.intel.get(q.id);
  if (old && old.src === NONE && old.asOf >= asOf) return;
  // A planted rumour holds for a while against traders' tales; then the truth wins out.
  if (old && old.src !== NONE && e.day - old.asOf < HIST.rumourHoldDays) return;
  p.intel.set(q.id, { asOf: Math.round(asOf), navy: navyOn(q, asOf), src: NONE });
}

/** A deterministic error in [−1, 1] for p's guesses about q this year. */
function noise(p: number, q: number, year: number): number {
  let h = Math.imul(p + 0x9e3779b9, 0x85ebca6b) ^ Math.imul(q + 0x27d4eb2f, 0xc2b2ae35) ^ year;
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  h ^= h >>> 15;
  return ((h >>> 0) / 4294967296) * 2 - 1;
}

/** What p believes q's navy to be: news by ship (aging), a planted rumour, or a guess from q's size. */
export function believedNavy(e: HistoryEngine, p: Polity, q: Polity): number {
  if (p.id === q.id) return shipsOf(e, q);
  const day = e.day;
  // The guess: a realm of that size usually keeps so many ships. The farther, the worse the guess.
  const far = Math.abs(e.semiMajor(p.capital) - e.semiMajor(q.capital)) / AU;
  const sigma = (p.radio && q.radio ? 0.3 : 0.6) + 0.25 * far;
  const guess =
    e.navyPerHabitat * q.members.length * Math.exp(sigma * noise(p.id, q.id, Math.floor(day / YEAR)));
  const intel = p.intel.get(q.id);
  if (!intel) return guess;
  if (intel.src !== NONE) return intel.navy;
  const w = Math.exp(-(day - intel.asOf) / ((HIST.newsHalfYears * YEAR) / Math.LN2));
  return w * intel.navy + (1 - w) * guess;
}

/** Months since p last had true news of q's navy (Infinity: never). */
export function newsAge(e: HistoryEngine, p: Polity, q: Polity): number {
  const intel = p.intel.get(q.id);
  return intel && intel.src === NONE ? (e.day - intel.asOf) / 30 : Infinity;
}

/** Whether p's belief about q rests on a rumour planted by someone. */
export function deceivedBy(p: Polity, q: number): number {
  const intel = p.intel.get(q);
  return intel ? intel.src : NONE;
}

/** Whether p was lately told that q has lost its fleet. */
export function luredAgainst(e: HistoryEngine, p: Polity, q: number): boolean {
  const intel = p.intel.get(q);
  return !!intel && intel.src !== NONE && !!intel.weak && e.day - intel.asOf < HIST.rumourHoldDays;
}

/**
 * A rumour planted by p's court: that its enemy r is weak (told to a third realm that dislikes r, to
 * lure it into a war), or that p itself is stronger than it is (told to its enemies). Paranoid
 * rulers rarely believe it; a failed plant is discovered and resented.
 */
export function rumourOptions(
  e: HistoryEngine,
  p: Polity,
  opts: { u: number; run: () => void }[],
  has: (t: number) => number,
): void {
  const P = e.people;
  const x = p.ruler;
  if (x < 0 || p.radio === false) return;
  const spy = p.seats[2]!;
  const craft = (spy >= 0 && P.alive(spy) ? P.skill(spy, S.intrigue) : 0) + P.skill(x, S.intrigue) / 2;
  const base = -1 + 0.7 * has(T.treacherous) + craft / 40 - 0.5 * has(T.honourable);
  if (base < -0.8 || e.day - p.rumourDay < HIST.rumourYears * YEAR) return;
  const enemies = watched(e, p);
  if (!enemies.length) return;
  const r = e.polities[enemies[Math.floor(e.rng.next() * enemies.length)]!]!;
  // Lure: find a realm that dislikes r and could fight it.
  let lure: Polity | null = null;
  let worst = -20;
  for (const qi of e.neighbourRealms(r)) {
    const q = e.polities[qi]!;
    if (q.id === p.id || q.ended >= 0 || q.ruler < 0 || q.radio === false || q.allies.has(r.id)) continue;
    // Only a realm that could act on it: at peace for a while, with a navy.
    if (q.wars.size > 0 || q.navy < 2 || e.day - q.peaceDay < HIST.peaceYears * YEAR) continue;
    if (r.ruler < 0) continue;
    const op = P.opinion(q.ruler, r.ruler, e.day);
    if (op < worst) {
      worst = op;
      lure = q;
    }
  }
  const tell = (to: Polity, about: Polity, navy: number, weak: boolean) => {
    const y = to.ruler;
    const belief =
      0.45 + craft / 60 - 0.35 * (P.has(y, T.paranoid) ? 1 : 0) + 0.2 * (P.has(y, T.trusting) ? 1 : 0);
    p.rumourDay = e.day;
    if (e.rng.next() < belief) {
      to.intel.set(about.id, { asOf: e.day, navy, src: p.id, weak });
      e.diplo.push(e.day, DIPLO.rumour, p.id, to.id);
      return true;
    }
    P.remember(y, x, "insulted", e.day);
    e.diplo.push(e.day, DIPLO.rumourFound, to.id, p.id);
    return false;
  };
  if (lure) {
    const q = lure;
    opts.push({
      u: base + 0.6 - worst / 200,
      run: () => tell(q, r, shipsOf(e, r) * 0.3, true),
    });
  }
  if (p.wars.size > 0 || p.embargo.size > 0)
    opts.push({
      u: base + 0.1 + 0.3 * has(T.cautious),
      run: () => {
        const fake = Math.max(4, shipsOf(e, p) * 2.5);
        for (const qi of enemies.slice(0, 3)) tell(e.polities[qi]!, p, fake, false);
      },
    });
}
