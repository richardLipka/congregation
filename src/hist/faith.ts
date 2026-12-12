import { DAYS_PER_YEAR } from "./calendar";
import { NONE, type HistoryEngine, type Polity } from "./engine";
import { HIST } from "./params";
import { T } from "./people";
import { DOCTRINES } from "./record";

/**
 * Faiths and cults (history-engine-design.md §10.1, milestone 7).
 *
 * - A faith is a name and a few doctrines that rulers and laws react to: whether baubles are gifts to
 *   be mined or sacred, whether AIs are gods, demons or tools, whether slavery is allowed or abhorred,
 *   whether the long leaf is blessed or forbidden, and whether other faiths are tolerated.
 * - Each habitat follows one faith, with a devotion. Faiths spread along the lanes (zealous faiths and
 *   the state faith of a realm faster) and go with colonists. A realm's faith is its ruler's; a ruler
 *   may convert to the faith of the realm's majority.
 * - Prophets (charismatic and zealous people at court) found new faiths: schisms of their own faith
 *   with a doctrine or two turned. Cults grow around baubles that open often. Zealous rulers persecute
 *   other faiths in their realm and wage holy wars on realms of another faith.
 */

export type Doctrine = keyof typeof DOCTRINES;
const KEYS = Object.keys(DOCTRINES) as Doctrine[];

export interface Faith {
  id: number;
  name: string;
  founded: number;
  /** Founder (a person, −1: none), the faith it broke from (−1: none), the habitat it began at. */
  founder: number;
  parent: number;
  origin: number;
  /** Index into DOCTRINES[key] for each doctrine. */
  doctrine: Record<Doctrine, number>;
  /** A cult of a bauble (its index), or −1. */
  bauble: number;
}

const ROOTS = ["Covenant", "Way", "Witness", "Assembly", "Lantern", "Vigil", "Communion", "Path", "Choir"];
const QUAL = [
  "Quiet",
  "Open",
  "Second",
  "Hollow",
  "Patient",
  "Burning",
  "Silver",
  "Reformed",
  "Deep",
  "Old",
  "Free",
  "Waking",
];

export class Faiths {
  readonly list: Faith[] = [];
  /** Faith and devotion (0–1) of each habitat. */
  readonly of: Int32Array;
  readonly devotion: Float32Array;
  /** Log: day, habitat, faith (a habitat's faith changed). */
  readonly log: number[] = [];
  /** Log of realms' faiths: day, polity, faith. */
  readonly realmLog: number[] = [];
  /** The cult that grew around each bauble (one at most). */
  readonly cultOf = new Map<number, number>();

  constructor(n: number) {
    this.of = new Int32Array(n).fill(NONE);
    this.devotion = new Float32Array(n);
  }

  is(f: number, d: Doctrine, v: number): boolean {
    return f >= 0 && this.list[f]!.doctrine[d] === v;
  }
}

/** Faiths of the landing: the cradles brought two or three. */
export function firstFaiths(e: HistoryEngine, cradles: number[]): void {
  const r = e.rng;
  const k = Math.min(cradles.length, r.int(2, 3));
  const ds: Record<Doctrine, number>[] = [];
  for (let i = 0; i < k; i++) {
    const d = {} as Record<Doctrine, number>;
    for (const key of KEYS) d[key] = Math.floor(r.next() * DOCTRINES[key].length);
    // Most of the landing faiths saw the baubles as gifts: they were what brought people here.
    d.baubles = r.next() < 0.25 ? 1 : 0;
    ds.push(d);
  }
  // The landing peoples were not of one mind: one creed meant to convert the others, and one kept
  // bonded labour (without them a world would never know holy wars or slave raids).
  if (!ds.some((d) => d.others === 1)) ds[ds.length - 1]!.others = 1;
  if (!ds.some((d) => d.slavery === 0)) ds[0]!.slavery = 0;
  ds.forEach((d, i) => foundFaith(e, d, NONE, NONE, cradles[i]!, NONE, `the ${ROOTS[i]} of the Landing`));
  cradles.forEach((h, i) => setFaith(e, h, i % k, 0.8));
}

export function foundFaith(
  e: HistoryEngine,
  doctrine: Record<Doctrine, number>,
  founder: number,
  parent: number,
  origin: number,
  bauble: number,
  name?: string,
): Faith {
  const F = e.faiths;
  const r = e.rng;
  const f: Faith = {
    id: F.list.length,
    name:
      name ?? `the ${QUAL[Math.floor(r.next() * QUAL.length)]} ${ROOTS[Math.floor(r.next() * ROOTS.length)]}`,
    founded: e.day,
    founder,
    parent,
    origin,
    doctrine,
    bauble,
  };
  F.list.push(f);
  return f;
}

export function setFaith(e: HistoryEngine, h: number, f: number, devotion: number): void {
  const F = e.faiths;
  if (F.of[h] !== f) F.log.push(e.day, h, f);
  F.of[h] = f;
  F.devotion[h] = devotion;
}

/** A newly settled habitat keeps the faith of the colonists. */
export function colonistsFaith(e: HistoryEngine, to: number, from: number): void {
  const f = e.faiths.of[from]!;
  if (f >= 0) setFaith(e, to, f, 0.7);
}

/** Monthly: the faiths of a habitat's lanes press on it; the state faith presses harder. */
export function faithMonth(e: HistoryEngine, h: number): void {
  const F = e.faiths;
  const r = e.rng;
  const mine = F.of[h]!;
  const o = e.owner[h]!;
  const state = o >= 0 ? e.polities[o]!.faith : NONE;
  const L = e.lanes;
  const deg = L.start[h + 1]! - L.start[h]!;
  let rival = NONE;
  let push = 0;
  if (deg > 0) {
    const j = L.other(L.list[L.start[h]! + Math.floor(r.next() * deg)]!, h);
    const fj = F.of[j]!;
    if (fj >= 0 && fj !== mine && e.owner[j]! >= 0) {
      rival = fj;
      push = F.devotion[j]! * (F.is(fj, "others", 1) ? 1.6 : 1);
    }
  }
  if (state >= 0 && state !== mine && r.next() < 0.5) {
    rival = state;
    push = Math.max(push, 0.8 * (F.is(state, "others", 1) ? 1.6 : 1));
  }
  if (rival >= 0 && r.next() < HIST.conversion * push) {
    F.devotion[h] = F.devotion[h]! - 0.15;
    if (F.devotion[h]! < 0.2 || mine < 0) setFaith(e, h, rival, 0.4);
  } else F.devotion[h] = Math.min(0.9, F.devotion[h]! + 0.01);
}

/**
 * Yearly, for a realm: its faith follows its ruler's; a ruler may convert to the majority; prophets found
 * faiths; zealous rulers persecute.
 */
export function faithYear(e: HistoryEngine, p: Polity): void {
  const F = e.faiths;
  const P = e.people;
  const r = e.rng;
  if (p.ruler < 0 || p.members.length === 0) return;
  // The majority faith of the realm.
  const count = new Map<number, number>();
  for (const h of p.members) {
    const f = F.of[h]!;
    if (f >= 0) count.set(f, (count.get(f) ?? 0) + e.pop[h]!);
  }
  let major = NONE;
  let most = 0;
  let total = 0;
  for (const [f, n] of count) {
    total += n;
    if (n > most) {
      most = n;
      major = f;
    }
  }
  if (p.faith < 0 && major >= 0) setRealmFaith(e, p, major);
  else if (major >= 0 && major !== p.faith && most > 0.6 * total) {
    // A ruler converts to the faith of the many, unless zealous or traditional.
    const stub = P.has(p.ruler, T.zealous) || P.has(p.ruler, T.traditional);
    if (!stub && r.next() < 0.15) {
      const old = p.faith;
      setRealmFaith(e, p, major);
      if (p.members.length >= 10)
        e.event(
          "faith",
          `${e.people.name(p.ruler)} of the ${p.name} converts from ${F.list[old]?.name ?? "the old faith"} to ${F.list[major]!.name}`,
          [p.capital],
          [p.id],
          [p.ruler],
        );
    }
  }
  // Prophets: a charismatic and zealous person at court founds a new faith.
  for (const x of [p.ruler, ...p.seats]) {
    if (x < 0 || !P.alive(x) || !P.has(x, T.charismatic) || !P.has(x, T.zealous)) continue;
    if (r.next() > HIST.prophetChance) continue;
    const base = p.faith >= 0 ? F.list[p.faith]! : null;
    const d = { ...(base?.doctrine ?? { baubles: 0, ai: 0, slavery: 0, leaf: 0, others: 1 }) };
    let k = KEYS[Math.floor(r.next() * KEYS.length)]!;
    // Few prophets turn against the mines that feed their people.
    if (k === "baubles" && d.baubles === 0 && r.next() < 0.6) k = "leaf";
    d[k] = (d[k] + 1 + Math.floor(r.next() * (DOCTRINES[k].length - 1))) % DOCTRINES[k].length;
    d.others = 1;
    const f = foundFaith(e, d, x, p.faith, p.capital, NONE);
    setFaith(e, p.capital, f.id, 0.8);
    if (x === p.ruler) setRealmFaith(e, p, f.id);
    e.event(
      "faith",
      `${e.people.name(x)} of the ${p.name} preaches that ${k === "baubles" ? "the baubles are " : k === "ai" ? "the old minds are " : k === "slavery" ? "slavery is " : k === "leaf" ? "the long leaf is " : "other faiths are "}${DOCTRINES[k][d[k]]}, founding ${f.name}${base ? ` and breaking with ${base.name}` : ""}`,
      [p.capital],
      [p.id],
      [x],
    );
    break;
  }
  // Persecution: a zealous ruler of a faith that converts others turns on the other faiths of the realm.
  if (
    p.faith >= 0 &&
    P.has(p.ruler, T.zealous) &&
    F.is(p.faith, "others", 1) &&
    major !== NONE &&
    r.next() < HIST.persecution
  ) {
    let hit = 0;
    for (const h of p.members)
      if (F.of[h]! >= 0 && F.of[h] !== p.faith) {
        e.unrest[h] = e.unrest[h]! + 0.2;
        e.pop[h] = e.pop[h]! * 0.97;
        if (r.next() < 0.3) setFaith(e, h, p.faith, 0.3);
        hit++;
      }
    if (hit >= 3)
      e.event(
        "faith",
        `${e.people.name(p.ruler)} of the ${p.name} persecutes the other faiths of the realm (${hit} habitats)`,
        [p.capital],
        [p.id],
        [p.ruler],
      );
  }
}

export function setRealmFaith(e: HistoryEngine, p: Polity, f: number): void {
  if (p.faith === f) return;
  p.faith = f;
  e.faiths.realmLog.push(e.day, p.id, f);
}

/** Yearly: cults grow around baubles that open often, near habitats that watch them. */
export function cults(e: HistoryEngine): void {
  const B = e.baubles;
  const r = e.rng;
  for (let b = 0; b < B.count; b++) {
    if (B.openFrac[b]! < 0.02 || e.faiths.cultOf.has(b) || r.next() > HIST.cultChance) continue;
    // Worship needs generations of watching the openings.
    const near = B.near[b]!.filter((h) => e.owner[h]! >= 0 && e.day - e.settledDay[h]! > 40 * DAYS_PER_YEAR);
    if (!near.length) continue;
    const h = near[Math.floor(r.next() * near.length)]!;
    const old = e.faiths.of[h]!;
    const base =
      old >= 0 ? e.faiths.list[old]!.doctrine : { baubles: 1, ai: 1, slavery: 0, leaf: 0, others: 0 };
    const f = foundFaith(e, { ...base, baubles: 1 }, NONE, old, h, b, `the Cult of ${e.hname(B.hab[b]!)}`);
    setFaith(e, h, f.id, 0.9);
    e.faiths.cultOf.set(b, f.id);
    const o = e.owner[h]!;
    e.event(
      "faith",
      `${f.name.charAt(0).toUpperCase()}${f.name.slice(1)} grows at ${e.hname(h)}: its people worship the bauble's openings`,
      [h, B.hab[b]!],
      o >= 0 ? [o] : [],
      [],
    );
  }
}

/** How a ruler's faith sees another realm: same faith +1, tolerated 0, zealous against −1. */
export function faithAffinity(e: HistoryEngine, p: Polity, q: Polity): number {
  if (p.faith < 0 || q.faith < 0) return 0;
  if (p.faith === q.faith) return 1;
  return e.faiths.is(p.faith, "others", 1) ? -1 : 0;
}
