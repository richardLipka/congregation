import { Rng } from "../sim/rng";
import { DAYS_PER_YEAR } from "./calendar";
import { NONE, type HistoryEngine } from "./engine";
import { FAMILY, GIVEN } from "./names";
import { F, TRAITS } from "./people";
import { guess, predictNext, type PatternMap } from "./baubles";

/**
 * The captain's ship's company in the live world (ship-systems-design.md §4): the hands the captain
 * signs on become people of the history (born at their port, some of them younger kin of the realm's
 * court), and their deaths and desertions enter the chronicle. The augur reads the baubles from the
 * openings the world has seen.
 */

/** A hand as the page offers them to the engine. */
export interface Recruit {
  /** The page's key of the offer, echoed back. */
  key: string;
  name: string;
  born: number;
  home: number;
  traits: string[];
  role: string;
}

export interface Enlisted {
  key: string;
  person: number;
  /** The name the world knows them by (kin of a notable house take its name). */
  name: string;
  /** A notable parent, if any (−1: none). */
  parent: number;
}

const mixSeed = (...xs: number[]) =>
  xs.reduce((h, x) => Math.imul(h ^ (x | 0), 0x9e3779b1) >>> 0, 0x2545f491);

/** Signs a hand on: they become a person of the world, of the realm that holds their port. */
export function enlist(e: HistoryEngine, r: Recruit): Enlisted {
  const ppl = e.people;
  const home = r.home >= 0 && r.home < e.n ? r.home : 0;
  const pol = e.owner[home]!;
  const rng = new Rng(mixSeed(e.day, home, r.born, r.key.length));
  // Now and then a younger child of the realm's court goes to sea.
  let parent = NONE;
  if (pol >= 0 && rng.next() < 0.15) {
    const p = e.polities[pol]!;
    const court = [p.ruler, ...p.seats].filter(
      (x) => x >= 0 && ppl.alive(x) && ppl.age(x, e.day) - (e.day - r.born) / DAYS_PER_YEAR > 18,
    );
    if (court.length) parent = court[Math.floor(rng.next() * court.length)]!;
  }
  const sp = r.name.indexOf(" ");
  const given = Math.max(0, GIVEN.indexOf(r.name.slice(0, sp)));
  const fam = FAMILY.indexOf(r.name.slice(sp + 1));
  const x = ppl.create(
    e.day,
    (e.day - r.born) / DAYS_PER_YEAR,
    home,
    pol,
    parent,
    parent >= 0 ? undefined : Math.max(0, fam),
  );
  ppl.given[x] = given;
  ppl.born[x] = r.born;
  let traits = 0;
  for (const t of r.traits) {
    const k = TRAITS.indexOf(t as (typeof TRAITS)[number]);
    if (k >= 0) traits |= 1 << k;
  }
  ppl.traits[x] = traits;
  if (parent >= 0) ppl.children[parent]?.push(x);
  return { key: r.key, person: x, name: ppl.plainName(x), parent };
}

/** A hand is lost: dead (aboard) or gone ashore (deserted, paid off). */
export function crewLost(
  e: HistoryEngine,
  person: number,
  how: "died" | "deserted",
  habitat: number,
  text: string,
): void {
  const ppl = e.people;
  if (person < 0 || person >= ppl.count || !ppl.alive(person)) return;
  if (how === "died") {
    ppl.died[person] = e.day;
    ppl.fate[person] = F.illness;
  } else if (habitat >= 0) ppl.home[person] = habitat;
  const cap = e.captain >= 0 ? e.people.plainName(e.captain) : "the captain";
  e.event(
    "captain",
    `${text}, of the crew of ${cap}`,
    habitat >= 0 ? [habitat] : [],
    [],
    [person, e.captain],
  );
}

/** What an augur foresees of one bauble. */
export interface AugurReading {
  bauble: number;
  habitat: number;
  /** Open now: the day it opened (−1: closed). */
  openSince: number;
  /** Predicted start of the next opening and the half-width of its window (days); −1: no pattern. */
  next: number;
  window: number;
  /** Guessed period (days) and confidence 0–1. */
  period: number;
  conf: number;
  /** Openings the augur has to go on. */
  seen: number;
}

/**
 * The augur's readings: for every bauble, the openings of the years they have studied (more years and
 * a sharper eye with craft), fitted as a realm fits its pattern maps. A master reads decades back and
 * narrows the window; a novice reads a few years and guesses wide.
 *
 * `openings` are the recorded openings of each bauble (pairs: start, end), `openSince` the day each
 * field opened if it is open today (−1: closed).
 */
export function augurReadings(
  openings: (b: number) => number[],
  habitats: ArrayLike<number>,
  openSince: ArrayLike<number>,
  day: number,
  craft: number,
): AugurReading[] {
  const years = 5 + 2.5 * craft;
  const since = day - years * DAYS_PER_YEAR;
  const sharp = 1.6 - craft / 20;
  const out: AugurReading[] = [];
  for (let b = 0; b < habitats.length; b++) {
    const o = openings(b);
    const s: number[] = [];
    for (let k = 0; k < o.length; k += 2) if (o[k]! >= since && o[k]! <= day) s.push(o[k]!);
    const open = openSince[b] ?? -1;
    if (open >= since && open <= day && s[s.length - 1] !== open) s.push(open);
    const m: PatternMap = {
      since,
      starts: s.slice(-24),
      meanLen: 0,
      period: 0,
      tol: 0,
      conf: 0,
      busyUntil: 0,
    };
    guess(m, day);
    const next = predictNext(m, day);
    out.push({
      bauble: b,
      habitat: habitats[b]!,
      openSince: open,
      next,
      window: next >= 0 ? Math.round(m.tol * sharp * (1 + Math.max(0, (next - day) / m.period) * 0.5)) : 0,
      period: m.period,
      conf: m.conf * Math.min(1, 0.4 + craft / 20),
      seen: s.length,
    });
  }
  return out;
}

/** Openings of each bauble in an engine (pairs: start, end), as the record keeps them. */
export function engineOpenings(e: HistoryEngine): (b: number) => number[] {
  const by: number[][] = Array.from({ length: e.baubles.count }, () => []);
  const op = e.baubles.openings;
  for (let k = 0; k < op.length; k += 3) by[op[k]!]!.push(op[k + 1]!, op[k + 2]!);
  return (b) => by[b] ?? [];
}
