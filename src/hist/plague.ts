import { DAYS_PER_YEAR } from "./calendar";
import { NONE, type HistoryEngine } from "./engine";
import { HIST } from "./params";
import { G, aggrieve } from "./factions";
import { hasAcademy } from "./scholars";

/**
 * Plague (history-engine-design.md §9.4, milestone 6). Pathogens live in some bauble layers; miners
 * bring them home, so plague starts where expeditions return. Each strain has its own incubation,
 * contagiousness and lethality. Within a habitat an outbreak follows an SEIR model, stepped daily
 * for a month at a time and only where there is one. It spreads along trade lanes (by the outbreak's
 * prevalence) and with arriving ships. Survivors are immune to that strain for decades; strains
 * mutate on long chains. Quarantine stops a habitat's trade; culture (physicians) lowers lethality.
 */

const YEAR = DAYS_PER_YEAR;

export interface Strain {
  id: number;
  name: string;
  /** Bauble and habitat it came from, and the strain it mutated from (−1: none). */
  bauble: number;
  origin: number;
  parent: number;
  day: number;
  /** Per day: transmission, 1 / incubation, 1 / illness; share of the ill who die. */
  beta: number;
  sigma: number;
  gamma: number;
  lethality: number;
  deaths: number;
  habitats: number;
  /** Chronicle notes made (1: it spread, 2: a million dead). */
  noted: number;
}

const ADJ = ["Grey", "Red", "Weeping", "Glass", "Black", "Quiet", "Burning", "Pale", "Hollow", "Silver"];
const NOUN = ["Cough", "Fever", "Rot", "Sleep", "Pox", "Shakes", "Blight-lung", "Sweat", "Blindness"];

/** Outbreak state of the habitats where there is one. */
export class Plagues {
  readonly strains: Strain[] = [];
  /** Habitat → [strain, S, E, I, R] as shares of the people. */
  readonly active = new Map<number, Float64Array>();
  /** Immunity: habitat → strain → day it wears off. */
  readonly immune = new Map<number, Map<number, number>>();
  /** Log: day, habitat, strain, 1 (outbreak began) or 0 (ended), deaths (ended only). */
  readonly log: number[] = [];
}

/** Miners bring a pathogen home from a bauble. */
export function seedPlague(e: HistoryEngine, h: number, bauble: number): void {
  const r = e.rng;
  const id = e.plagues.strains.length;
  const s: Strain = {
    id,
    name: `the ${ADJ[Math.floor(r.next() * ADJ.length)]} ${NOUN[Math.floor(r.next() * NOUN.length)]}`,
    bauble,
    origin: h,
    parent: NONE,
    day: e.day,
    beta: r.range(0.25, 0.7),
    sigma: 1 / r.range(3, 20),
    gamma: 1 / r.range(5, 25),
    lethality: r.logRange(0.005, 0.3),
    deaths: 0,
    habitats: 0,
    noted: 0,
  };
  e.plagues.strains.push(s);
  infect(e, h, id);
}

/** A habitat catches a strain (unless it has it, or is immune). */
export function infect(e: HistoryEngine, h: number, strain: number): boolean {
  const P = e.plagues;
  if (P.active.has(h) || e.owner[h]! < 0 || e.pop[h]! < 100) return false;
  if ((P.immune.get(h)?.get(strain) ?? -1) > e.day) return false;
  const seed = Math.min(0.01, 20 / e.pop[h]!);
  P.active.set(h, Float64Array.from([strain, 1 - seed, seed, 0, 0]));
  P.log.push(e.day, h, strain, 1, 0);
  const s = e.plagues.strains[strain]!;
  s.habitats++;
  if (s.habitats === 5 && !(s.noted & 1)) {
    s.noted |= 1;
    const root = rootOf(e, s);
    const who = e.owner[root.origin]!;
    const b = e.baubles.hab[root.bauble]!;
    e.event(
      "plague",
      `${cap(s.name)} spreads from ${e.hname(root.origin)}${s.parent >= 0 ? ", a new form of " + root.name : ""}, brought from ${e.hname(b)} by ${who >= 0 ? "miners of the " + e.polities[who]!.name : "miners"}`,
      [root.origin, b, h],
      who >= 0 ? [who] : [],
      [],
    );
  }
  return true;
}

/** Monthly for a habitat with an outbreak: thirty days of SEIR, deaths, spread along its lanes. */
export function plagueMonth(e: HistoryEngine, h: number): void {
  const P = e.plagues;
  const st = P.active.get(h);
  if (!st) return;
  const s = P.strains[st[0]!]!;
  let [, S, E, I, R] = st as unknown as number[];
  // Physicians: culture lowers lethality.
  const leth = s.lethality * (1.2 - 0.7 * e.culture[h]!) * (hasAcademy(e, e.owner[h]!) ? 0.7 : 1);
  let dead = 0;
  let peakI = I!;
  for (let d = 0; d < 30; d++) {
    const inf = s.beta * S! * I!;
    const ill = s.sigma * E!;
    const out = s.gamma * I!;
    S = S! - inf;
    E = E! + inf - ill;
    I = I! + ill - out;
    R = R! + out * (1 - leth);
    dead += out * leth;
    if (I > peakI) peakI = I;
  }
  st[1] = S!;
  st[2] = E!;
  st[3] = I!;
  st[4] = R!;
  const deaths = dead * e.pop[h]!;
  e.pop[h] = Math.max(0, e.pop[h]! - deaths);
  s.deaths += deaths;
  if (s.deaths > 1e6 && !(s.noted & 2)) {
    s.noted |= 2;
    e.event("plague", `${cap(s.name)} has killed a million people`, [h], o0(e, h), []);
  }
  e.unrest[h] = e.unrest[h]! + Math.min(0.2, 3 * dead);
  aggrieve(e, h, Math.min(0.5, 6 * dead), G.plague);
  e.noteDeaths(deaths);
  // Spread along the lanes, by prevalence (quarantined habitats send no ships).
  const o = e.owner[h]!;
  const pol = o >= 0 ? e.polities[o]! : null;
  const quarantined = !!pol && pol.quarantineUntil > e.day;
  if (!quarantined && peakI > 1e-4) {
    const L = e.lanes;
    for (let k = L.start[h]!; k < L.start[h + 1]!; k++) {
      const j = L.other(L.list[k]!, h);
      if (e.owner[j]! < 0) continue;
      const q = e.owner[j]!;
      if (q !== o && e.polities[q]!.quarantineUntil > e.day) continue;
      if (e.rng.next() < 1 - Math.exp(-HIST.plagueLane * peakI * 30 * s.beta)) {
        const strain = e.rng.next() < HIST.mutation ? mutate(e, s) : s.id;
        if (infect(e, j, strain)) blame(e, j, h);
      }
    }
  }
  // Over: survivors are immune to this strain for decades.
  if (E! + I! < 1e-5 || e.pop[h]! < 50) {
    P.active.delete(h);
    let m = P.immune.get(h);
    if (!m) P.immune.set(h, (m = new Map()));
    m.set(s.id, e.day + Math.round(e.rng.range(20, 60) * YEAR));
    P.log.push(e.day, h, s.id, 0, Math.round(deaths));
  }
}

/** A ship arrives from a habitat with an outbreak: it may carry the plague. */
export function shipArrives(e: HistoryEngine, from: number, to: number): void {
  const st = e.plagues.active.get(from);
  if (!st || st[3]! + st[2]! < 1e-4) return;
  if (e.rng.next() < Math.min(0.8, 30 * (st[3]! + st[2]!))) {
    if (infect(e, to, st[0]!)) blame(e, to, from);
  }
}

/** A new strain from an old one. */
function mutate(e: HistoryEngine, s: Strain): number {
  const r = e.rng;
  const id = e.plagues.strains.length;
  e.plagues.strains.push({
    ...s,
    id,
    name: `${s.name.replace(/^the /, "the new ")}`,
    parent: s.id,
    day: e.day,
    beta: s.beta * r.range(0.8, 1.3),
    lethality: Math.min(0.6, s.lethality * r.range(0.6, 1.5)),
    deaths: 0,
    habitats: 0,
    noted: 0,
  });
  return id;
}

/** The ruler of a stricken realm may blame the realm the plague came from. */
function blame(e: HistoryEngine, to: number, from: number): void {
  const a = e.owner[to]!;
  const b = e.owner[from]!;
  if (a < 0 || b < 0 || a === b) return;
  const pa = e.polities[a]!;
  const pb = e.polities[b]!;
  if (pa.ruler >= 0 && pb.ruler >= 0 && e.rng.next() < 0.3)
    e.people.remember(pa.ruler, pb.ruler, "insulted", e.day);
}

const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
const o0 = (e: HistoryEngine, h: number) => (e.owner[h]! >= 0 ? [e.owner[h]!] : []);

/** The first strain of a line of mutations. */
function rootOf(e: HistoryEngine, s: Strain): Strain {
  let x = s;
  while (x.parent >= 0) x = e.plagues.strains[x.parent]!;
  return x;
}

/** Habitats of a realm with an outbreak. */
export function stricken(e: HistoryEngine, p: { members: number[] }): number {
  let n = 0;
  for (const h of p.members) if (e.plagues.active.has(h)) n++;
  return n;
}
