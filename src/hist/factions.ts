import type { HistoryEngine, Polity } from "./engine";
import { GOV } from "./govern";
import { HIST } from "./params";
import { FACTION_END, GRIEVANCES } from "./record";

export { FACTION_END, GRIEVANCES };
import { FAMILY } from "./names";
import { F, O } from "./people";

/**
 * Factions (history-engine-design.md, factions): habitats of one realm united by a grievance.
 *
 * Famine, plague, war, flares, neglect, crushing taxes and a disputed succession leave a grievance on a
 * habitat, which fades over a few years. An aggrieved or disloyal habitat may found a faction. It
 * recruits the aggrieved and disloyal of its realm near enough to its seat to meet and act together.
 * A faction of weight finds a leader, and a rival realm that hates its government may back it.
 *
 * The court answers with concessions (if it can pay) or a crackdown (if it is harsh). A faction whose
 * grievances are met dissolves. One whose members have lost all loyalty rises: a large one secedes as a
 * new realm under its leader; a small one riots.
 */

export const G = {
  famine: 1,
  plague: 2,
  war: 3,
  neglect: 4,
  distance: 5,
  flare: 6,
  succession: 7,
  taxes: 8,
} as const;

export interface Faction {
  id: number;
  name: string;
  polity: number;
  seat: number;
  /** GRIEVANCES index. */
  cause: number;
  members: number[];
  founded: number;
  /** Day it ended (−1: goes on) and how (FACTION_END). */
  ended: number;
  outcome: number;
  peak: number;
  /** A rival realm backing it (−1: none), its leader (person, −1: none yet), the realm it became (−1). */
  sponsor: number;
  leader: number;
  became: number;
  riots: number;
}

const WORDS: Record<string, string[]> = {
  famine: ["Ration League", "Full Holds Movement", "Garden Committee"],
  plague: ["Quarantine Front", "Clean Air Party", "Sealed Locks Society"],
  war: ["Peace Party", "Veterans' League", "Ceasefire Front"],
  neglect: ["Hull Guard", "Safe Lanes Society", "Spinwardens"],
  distance: ["Free Orbit League", "Home Rule Party", "Autonomists"],
  flare: ["Shield Committee", "Shade League", "Sunward Front"],
  succession: ["Partisans", "Pretender's Party", "True Succession"],
  taxes: ["Tithe Rebels", "Open Purse League", "Free Hold Party"],
};

export class Factions {
  /** Grievance of each habitat (0–2) and its main cause (GRIEVANCES index). */
  readonly grievance: Float32Array;
  readonly cause: Uint8Array;
  /** Faction each habitat belongs to (−1: none). */
  readonly of: Int32Array;
  readonly list: Faction[] = [];

  constructor(n: number) {
    this.grievance = new Float32Array(n);
    this.cause = new Uint8Array(n);
    this.of = new Int32Array(n).fill(-1);
  }
}

/** A wrong done to a habitat's people. */
export function aggrieve(e: HistoryEngine, h: number, amount: number, cause: number): void {
  const F = e.factions;
  if (amount <= 0 || e.owner[h]! < 0) return;
  const g = F.grievance[h]!;
  if (amount > 0.5 * g || F.cause[h] === 0) F.cause[h] = cause;
  F.grievance[h] = Math.min(2, g + amount);
}

/** Monthly, for each settled habitat: grievances fade, and fester as unrest; taxes and ruin aggrieve. */
export function grievanceMonth(e: HistoryEngine, h: number, dt: number, tax: number): void {
  const F = e.factions;
  if (tax > 0.2) aggrieve(e, h, (tax - 0.2) * 1.5 * dt, G.taxes);
  if (e.integrity[h]! < 0.3 && e.wealth[h]! < 0.3) aggrieve(e, h, 0.15 * dt, G.neglect);
  const g = F.grievance[h]!;
  if (g <= 0) return;
  e.unrest[h] = e.unrest[h]! + 0.03 * g * dt;
  F.grievance[h] = g * (1 - HIST.grievanceFade * dt);
  if (F.grievance[h]! < 0.01) {
    F.grievance[h] = 0;
    F.cause[h] = 0;
  }
}

function joins(e: HistoryEngine, h: number): boolean {
  return e.factions.grievance[h]! >= HIST.factionJoin || e.loyalty[h]! < HIST.factionJoinLoyalty;
}

/** Recruit the aggrieved and disloyal of the realm within reach of the seat, along lanes and near neighbours. */
function recruit(e: HistoryEngine, f: Faction): void {
  const Fs = e.factions;
  const cap = e.polities[f.polity]!.capital;
  const L = e.lanes;
  const seen = new Set(f.members);
  for (let q = 0; q < f.members.length && f.members.length < HIST.factionMax; q++) {
    const h = f.members[q]!;
    const next: number[] = e.neighbours(h);
    for (let s = L.start[h]!; s < L.start[h + 1]!; s++) next.push(L.other(L.list[s]!, h));
    for (const j of next) {
      if (seen.has(j)) continue;
      seen.add(j);
      if (e.owner[j] !== f.polity || j === cap || Fs.of[j]! >= 0 || !joins(e, j)) continue;
      if (e.dvEstimate(f.seat, j) > HIST.factionDv) continue;
      Fs.of[j] = f.id;
      f.members.push(j);
      if (f.members.length >= HIST.factionMax) break;
    }
  }
  f.peak = Math.max(f.peak, f.members.length);
}

function end(e: HistoryEngine, f: Faction, outcome: number): void {
  f.ended = e.day;
  f.outcome = outcome;
  for (const h of f.members) if (e.factions.of[h] === f.id) e.factions.of[h] = -1;
  if (f.leader >= 0 && e.people.alive(f.leader) && e.people.office[f.leader] === O.rebel)
    e.people.office[f.leader] = O.none;
}

/** Found a faction at habitat h; it is one only if enough habitats join. */
export function foundFaction(e: HistoryEngine, h: number, cause: number, leader = -1): Faction | null {
  const Fs = e.factions;
  const pol = e.owner[h]!;
  if (pol < 0 || Fs.of[h]! >= 0) return null;
  const r = e.rng;
  const P = e.people;
  const causeName = GRIEVANCES[cause]!;
  const words = WORDS[causeName] ?? WORDS.distance!;
  const claim = cause === G.succession && leader >= 0 ? FAMILY[e.people.family[leader]!]! : null;
  const f: Faction = {
    id: Fs.list.length,
    name: claim
      ? `${claim} ${r.pick(["Partisans", "Claim", "Cause"])}`
      : `${e.hname(h).split(" ")[0]} ${r.pick(words)}`,
    polity: pol,
    seat: h,
    cause,
    members: [h],
    founded: e.day,
    ended: -1,
    outcome: 0,
    peak: 1,
    sponsor: -1,
    leader,
    became: -1,
    riots: 0,
  };
  Fs.of[h] = f.id;
  recruit(e, f);
  if (f.members.length < HIST.factionMin) {
    for (const x of f.members) Fs.of[x] = -1;
    return null;
  }
  Fs.list.push(f);
  if (leader >= 0) P.office[leader] = O.rebel;
  // A realm whose ruler hates this one's may back it in secret.
  const p = e.polities[pol]!;
  for (const j of e.neighbours(h)) {
    const q = e.owner[j]!;
    if (q < 0 || q === pol) continue;
    const Q = e.polities[q]!;
    if (Q.ruler < 0 || p.ruler < 0 || P.opinion(Q.ruler, p.ruler, e.day) > -20) continue;
    if (r.next() < 0.4) f.sponsor = q;
    break;
  }
  if (f.members.length >= 8)
    e.event(
      "faction",
      `The ${f.name} rises on ${e.hname(h)} against the ${p.name} over ${causeText(cause)}, ${f.members.length} habitats strong`,
      [h],
      [pol],
      leader >= 0 ? [leader] : [],
    );
  return f;
}

function causeText(cause: number): string {
  switch (cause) {
    case G.famine:
      return "a famine";
    case G.plague:
      return "the plague";
    case G.war:
      return "the war";
    case G.neglect:
      return "neglect of its habitats";
    case G.flare:
      return "the damage of a solar storm";
    case G.succession:
      return "the succession";
    case G.taxes:
      return "crushing taxes";
    default:
      return "rule from a distant capital";
  }
}

/** Yearly: factions recruit, find leaders, are answered by their courts, and rise or fade; new ones form. */
export function factionYear(e: HistoryEngine): void {
  const Fs = e.factions;
  const P = e.people;
  const r = e.rng;
  for (const f of Fs.list) {
    if (f.ended >= 0) continue;
    const p = e.polities[f.polity]!;
    if (p.ended >= 0) {
      end(e, f, 6);
      continue;
    }
    if (e.owner[f.seat] !== f.polity || p.capital === f.seat) {
      end(e, f, 3);
      continue;
    }
    f.members = f.members.filter((h) => {
      const ok =
        e.owner[h] === f.polity &&
        h !== p.capital &&
        (h === f.seat || e.loyalty[h]! < 0.75 || Fs.grievance[h]! > 0.1) &&
        e.dvEstimate(f.seat, h) <= HIST.factionDv;
      if (!ok && Fs.of[h] === f.id) Fs.of[h] = -1;
      return ok;
    });
    recruit(e, f);
    if ((f.leader < 0 || !P.alive(f.leader)) && f.peak >= 3) {
      f.leader = P.create(e.day, 25 + 30 * r.next(), f.seat, f.polity);
      P.office[f.leader] = O.rebel;
      e.living.push(f.leader);
      if (p.ruler >= 0) P.remember(f.leader, p.ruler, "insulted", e.day);
    }
    let gr = 0;
    let lo = 0;
    for (const h of f.members) {
      gr += Fs.grievance[h]!;
      lo += e.loyalty[h]!;
    }
    gr /= f.members.length;
    lo /= f.members.length;
    // The court answers: concessions if it can pay, a crackdown if it is harsh.
    const g = GOV[p.gov];
    if (f.members.length >= 3 && r.next() < 0.35) {
      const cost = 0.2 * p.income;
      if (g.coop >= 0.55 && p.treasury > cost) {
        p.treasury -= cost;
        for (const h of f.members) {
          Fs.grievance[h] = Fs.grievance[h]! * 0.7;
          e.loyalty[h] = Math.min(1, e.loyalty[h]! + 0.05);
        }
      } else if (g.aggression >= 0.5) {
        for (const h of f.members) {
          Fs.grievance[h] = Fs.grievance[h]! * 0.85;
          e.loyalty[h] = Math.max(0, e.loyalty[h]! - 0.04);
        }
        if (f.leader >= 0 && P.alive(f.leader) && r.next() < 0.25) {
          crush(e, f, p);
          continue;
        }
      }
    }
    if (gr < 0.06 && lo > 0.6) {
      end(e, f, 1);
      continue;
    }
    if (f.members.length < 2) {
      end(e, f, 2);
      continue;
    }
    // A sponsor's gold keeps it going.
    const backed = f.sponsor >= 0 && e.polities[f.sponsor]!.ended < 0 ? 1.5 : 1;
    if (lo < HIST.revoltLoyalty && r.next() < HIST.revoltChance * backed) {
      if (f.members.length >= HIST.factionRise) rise(e, f);
      else riot(e, f, p);
    }
  }
  // Founding.
  for (let h = 0; h < e.n; h++) {
    const pol = e.owner[h]!;
    if (pol < 0 || Fs.of[h]! >= 0) continue;
    const p = e.polities[pol]!;
    if (p.capital === h || p.members.length < 4) continue;
    const aggrieved = Fs.grievance[h]! >= HIST.factionGrievance;
    if (!aggrieved && e.loyalty[h]! >= HIST.factionLoyalty) continue;
    if (r.next() > HIST.factionChance * (aggrieved ? 1 : 0.3)) continue;
    foundFaction(e, h, aggrieved && Fs.cause[h]! > 0 ? Fs.cause[h]! : G.distance);
  }
}

function crush(e: HistoryEngine, f: Faction, p: Polity): void {
  const leader = f.leader;
  e.killPerson(leader, F.executed);
  for (const h of f.members) e.unrest[h] = e.unrest[h]! + 0.1;
  if (f.peak >= 8)
    e.event(
      "faction",
      `The ${p.name} crushes the ${f.name}; its leader ${e.people.name(leader)} is executed`,
      [f.seat],
      [p.id],
      [leader, p.ruler],
    );
  end(e, f, 5);
}

function riot(e: HistoryEngine, f: Faction, p: Polity): void {
  let dead = 0;
  for (const h of f.members) {
    const loss = e.pop[h]! * 0.01;
    e.pop[h] = e.pop[h]! - loss;
    dead += loss;
    e.integrity[h] = e.integrity[h]! * 0.99;
    e.loyalty[h] = Math.min(1, e.loyalty[h]! + 0.1);
    e.factions.grievance[h] = e.factions.grievance[h]! * 0.8;
  }
  f.riots++;
  if (dead > 20000)
    e.event(
      "faction",
      `Riots of the ${f.name} shake ${e.hname(f.seat)}; ${Math.round(dead / 1000)} thousand die`,
      [f.seat],
      [p.id],
      f.leader >= 0 ? [f.leader] : [],
    );
}

/** The faction rises and secedes: its habitats become a realm under its leader. */
function rise(e: HistoryEngine, f: Faction): void {
  const members = [...f.members];
  end(e, f, 4);
  const leader = f.leader >= 0 && e.people.alive(f.leader) ? f.leader : -1;
  const q = e.secede(f.seat, false, { group: members, leader, why: `the ${f.name}` });
  if (!q) return;
  f.became = q.id;
  for (const h of members) e.factions.grievance[h] = e.factions.grievance[h]! * 0.3;
  // Its sponsor stands by it.
  if (f.sponsor >= 0 && e.polities[f.sponsor]!.ended < 0) {
    const s = e.polities[f.sponsor]!;
    s.allies.add(q.id);
    q.allies.add(s.id);
  }
}
