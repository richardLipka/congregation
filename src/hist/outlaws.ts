import { DAYS_PER_YEAR } from "./calendar";
import { NONE, type HistoryEngine, type Polity } from "./engine";
import { HIST } from "./params";
import { T } from "./people";
import { RAID_LOG } from "./record";

/**
 * Pirates, outcasts and slave hunters (history-engine-design.md §10.3 and §10.5, milestone 7).
 *
 * - Bands of exiles, deserters and the restless of a troubled realm take an empty habitat near its
 *   fringe as a base. Pirates prey on what flies the lanes around it (the trajectories are known):
 *   convoys, the wealth of weak habitats, and expeditions coming home from baubles in reach.
 * - Slave hunters raid weakly defended habitats and carry people off to be sold as forced labour,
 *   where a faith allows it, to mines and shipyards. The labour raises yields and kills. The raids
 *   leave grudges between peoples, send refugees to the pirates, and give realms whose faith abhors
 *   slavery a cause for war. The chronicle records it as the cruelty it is.
 * - Realms hunt the bands down, or hire pirates against their enemies with letters of marque.
 *   Pirate bands near one another may join into a confederacy that rules its bases as a realm.
 */

const YEAR = DAYS_PER_YEAR;

const PIRATE_NOUNS = ["Corsairs", "Free Captains", "Reavers", "Black Sails", "Brethren", "Wolves"];

/** Kinds of the raid log. */
const R = Object.fromEntries(RAID_LOG.map((k, i) => [k, i])) as Record<(typeof RAID_LOG)[number], number>;

export interface Band {
  id: number;
  name: string;
  kind: number;
  base: number;
  /** Realm its first members fled from. */
  origin: number;
  founded: number;
  ended: number;
  ships: number;
  loot: number;
  raids: number;
  captives: number;
  /** Realm whose letter of marque it holds, and its enemy (−1: none). */
  marque: number;
  /** Habitats within its reach. */
  reach: number[];
}

export class Outlaws {
  readonly list: Band[] = [];
  /** Log: day, band, kind (RAID_LOG), habitat, amount (people, or loot × 1000). */
  readonly log: number[] = [];
  readonly baseAt = new Map<number, number>();
  living(): Band[] {
    return this.list.filter((b) => b.ended < 0);
  }
}

function note(e: HistoryEngine, b: Band, kind: number, h: number, amount: number): void {
  e.outlaws.log.push(e.day, b.id, kind, h, Math.round(amount));
}

/** Habitats within a base's reach: its neighbours by Δv. */
function reachOf(e: HistoryEngine, base: number): number[] {
  const out: number[] = [];
  for (const j of e.neighbours(base)) if (e.dvEstimate(base, j) < HIST.raidDv) out.push(j);
  return out;
}

/** Defence of a habitat against a band: the owner's ships per habitat, and its own walls. */
function defence(e: HistoryEngine, h: number): number {
  const o = e.owner[h]!;
  if (o < 0) return 0;
  const p = e.polities[o]!;
  return 0.5 + (3 * p.navy) / Math.max(1, p.members.length) + 2 * e.integrity[h]! * e.culture[h]!;
}

/** A band forms at an empty habitat near a troubled realm. */
function formBand(e: HistoryEngine, p: Polity, kind: number, near: number): Band | null {
  const r = e.rng;
  // The nearest empty habitat or bare rock within reach.
  let base = NONE;
  let best: number = HIST.raidDv;
  for (let j = 0; j < e.n; j++) {
    if (e.owner[j]! >= 0 || e.outlaws.baseAt.has(j) || e.world.habitats[j]!.type === "bauble") continue;
    const dv = e.dvEstimate(near, j);
    if (dv < best) {
      best = dv;
      base = j;
    }
  }
  if (base < 0) return null;
  const b: Band = {
    id: e.outlaws.list.length,
    name:
      kind === 0
        ? `the ${PIRATE_NOUNS[Math.floor(r.next() * PIRATE_NOUNS.length)]} of ${e.hname(base)}`
        : `the slavers of ${e.hname(base)}`,
    kind,
    base,
    origin: p.id,
    founded: e.day,
    ended: NONE,
    ships: r.range(2, 6),
    loot: 0,
    raids: 0,
    captives: 0,
    marque: NONE,
    reach: reachOf(e, base),
  };
  e.outlaws.list.push(b);
  e.outlaws.baseAt.set(base, b.id);
  note(e, b, R["made its base at"], base, 0);
  return b;
}

/** Yearly: bands form from troubled realms and refugees; confederacies; bands decay. */
export function outlawYear(e: HistoryEngine): void {
  const r = e.rng;
  const O = e.outlaws;
  for (const p of e.polities) {
    if (p.ended >= 0 || p.members.length < 2) continue;
    let unrest = 0;
    for (const h of p.members) unrest += e.unrest[h]!;
    unrest /= p.members.length;
    const lost = e.day - p.peaceDay < 2 * YEAR && p.mark.lost > 0 ? 0.5 : 0;
    if (r.next() > HIST.bandChance * (0.2 + unrest + lost)) continue;
    // Slavers rise where the faith allows it and the ruler is cruel or greedy.
    const slaving =
      e.faiths.is(p.faith, "slavery", 0) &&
      p.ruler >= 0 &&
      (e.people.has(p.ruler, T.cruel) || e.people.has(p.ruler, T.greedy)) &&
      r.next() < 0.4;
    const fringe = p.members[Math.floor(r.next() * p.members.length)]!;
    const b = formBand(e, p, slaving ? 1 : 0, fringe);
    if (b && p.members.length >= 8)
      e.event(
        "outlaws",
        slaving
          ? `Slave hunters out of the ${p.name} make ${e.hname(b.base)} their den`
          : `Exiles and deserters of the ${p.name} take ${e.hname(b.base)} as a pirate base: ${b.name}`,
        [b.base, fringe],
        [p.id],
        [],
      );
  }
  for (const b of O.list) {
    if (b.ended >= 0) continue;
    // A base that is settled again is lost; bands without ships scatter.
    if (e.owner[b.base]! >= 0 || b.ships < 0.5 || r.next() < 0.03) {
      endBand(e, b);
      continue;
    }
    b.ships = Math.min(40, b.ships + 0.1 * Math.sqrt(b.loot + 1));
    if (b.marque >= 0 && (e.polities[b.marque]!.ended >= 0 || e.polities[b.marque]!.wars.size === 0))
      b.marque = NONE;
  }
  confederacies(e);
}

function endBand(e: HistoryEngine, b: Band): void {
  b.ended = e.day;
  e.outlaws.baseAt.delete(b.base);
}

/** Monthly (staggered): a band raids within its reach. */
export function bandMonth(e: HistoryEngine, b: Band): void {
  const r = e.rng;
  if (b.ended >= 0 || r.next() > HIST.raidChance) return;
  // Targets: owned habitats in reach; under a letter of marque, only the patron's enemies.
  let target = NONE;
  let best = -Infinity;
  for (const h of b.reach) {
    const o = e.owner[h]!;
    if (o < 0) continue;
    if (b.marque >= 0 && !enemies(e, b.marque, o)) continue;
    if (b.marque === o) continue;
    const prize = b.kind === 0 ? e.wealth[h]! * (0.5 + e.tradeShare[h]!) : Math.min(e.pop[h]!, 2e6) / 1e6;
    const v = prize / (1 + defence(e, h)) + 0.2 * r.next();
    if (v > best) {
      best = v;
      target = h;
    }
  }
  if (target < 0) return;
  const o = e.polities[e.owner[target]!]!;
  const win = b.ships / (b.ships + 3 * defence(e, target));
  o.raidedDay = e.day;
  o.raidedBy = b.id;
  if (r.next() > win) {
    b.ships -= r.range(0.5, 2);
    if (b.ships < 0.5) {
      note(e, b, R["was broken by the defenders of"], target, 0);
      endBand(e, b);
      if (b.raids >= 5)
        e.event(
          "outlaws",
          `The defenders of ${e.hname(target)} break ${b.name}`,
          [target, b.base],
          [o.id],
          [],
        );
    }
    return;
  }
  b.raids++;
  if (b.kind === 0) {
    const loot = 0.15 * e.wealth[target]!;
    e.wealth[target] = e.wealth[target]! - loot;
    e.unrest[target] = e.unrest[target]! + 0.04;
    b.loot += loot;
    e.counters.raids++;
    note(e, b, e.tradeShare[target]! > 0.2 ? R["raided the convoys of"] : R.plundered, target, loot * 1000);
    return;
  }
  slaveRaid(e, b, target, o);
}

function enemies(e: HistoryEngine, p: number, q: number): boolean {
  for (const w of e.polities[p]!.wars) {
    const war = e.wars[w]!;
    if ((war.sideA.has(p) && war.sideD.has(q)) || (war.sideD.has(p) && war.sideA.has(q))) return true;
  }
  return false;
}

/** People carried off and sold; grudges, refugees, and the buyer's forced labour. */
function slaveRaid(e: HistoryEngine, b: Band, h: number, victim: Polity): void {
  const r = e.rng;
  const taken = Math.min(e.pop[h]! * r.range(0.005, 0.03), 5e5);
  e.pop[h] = e.pop[h]! - taken;
  e.unrest[h] = e.unrest[h]! + 0.1;
  b.captives += taken;
  e.counters.captives += taken;
  e.counters.slaveRaids++;
  note(e, b, R["carried off people from"], h, taken);
  // The buyer: the realm the slavers came from, if it still allows it, or one nearby that does.
  const buyer = slaveMarket(e, b);
  if (buyer) sell(e, buyer, taken, victim);
  // Some flee, and join the pirates.
  if (r.next() < 0.15) formBand(e, victim, 0, h);
  if (taken > 2e4 || b.raids === 1)
    e.event(
      "slavery",
      `${cap(b.name)} fall on ${e.hname(h)} of the ${victim.name} and carry off ${fmtK(taken)} people${buyer ? ` to be sold in the ${buyer.name}` : ""}`,
      [h, b.base],
      buyer ? [victim.id, buyer.id] : [victim.id],
      [],
    );
}

function slaveMarket(e: HistoryEngine, b: Band): Polity | null {
  const o = e.polities[b.origin]!;
  if (o.ended < 0 && e.faiths.is(o.faith, "slavery", 0)) return o;
  for (const h of b.reach) {
    const q = e.owner[h]!;
    if (q >= 0 && e.faiths.is(e.polities[q]!.faith, "slavery", 0)) return e.polities[q]!;
  }
  return null;
}

/** A realm buys captives: forced labour raises its yields and kills; the victims remember. */
function sell(e: HistoryEngine, buyer: Polity, taken: number, victim: Polity): void {
  buyer.slaverDay = e.day;
  buyer.treasury += 0.05 * Math.max(buyer.income, 1e-9);
  const h = buyer.capital;
  e.pop[h] = e.pop[h]! + 0.6 * taken;
  e.ind[h] = Math.min(e.potIn[h]!, e.ind[h]! + 0.01);
  if (victim.ruler >= 0 && buyer.ruler >= 0) e.people.remember(victim.ruler, buyer.ruler, "insulted", e.day);
}

/** Council options: hunt the band that raids the realm; hire pirates against an enemy; raid for slaves. */
export function outlawOptions(
  e: HistoryEngine,
  p: Polity,
  opts: { u: number; run: () => void }[],
  has: (t: number) => number,
  income: number,
): void {
  const day = e.day;
  const O = e.outlaws;
  if (p.raidedBy >= 0 && day - p.raidedDay < 2 * YEAR && p.navy >= 2) {
    const b = O.list[p.raidedBy]!;
    if (b.ended < 0)
      opts.push({
        u:
          0.2 +
          0.3 * has(T.bold) +
          0.2 * has(T.wrathful) +
          (b.kind === 1 ? 0.5 : 0) +
          Math.min(1, b.raids / 10),
        run: () => hunt(e, p, b),
      });
  }
  if (p.wars.size && p.treasury > 0.3 * income) {
    let hire: (typeof O.list)[number] | null = null;
    for (const b of O.list)
      if (
        b.ended < 0 &&
        b.kind === 0 &&
        b.marque < 0 &&
        b.reach.some((h) => e.owner[h]! >= 0 && enemies(e, p.id, e.owner[h]!))
      ) {
        hire = b;
        break;
      }
    if (hire) {
      const b = hire;
      opts.push({
        u: -0.1 + 0.3 * has(T.treacherous) + 0.2 * has(T.cruel) - 0.3 * has(T.honourable),
        run: () => {
          p.treasury -= 0.3 * income;
          b.marque = p.id;
          b.loot += 0.3 * income;
          note(e, b, R["took a letter of marque against"], p.capital, 0);
        },
      });
    }
  }
  // A ruler whose faith allows slavery may send raiders against a weak neighbour.
  if (e.faiths.is(p.faith, "slavery", 0) && p.navy >= 2 && day - p.slaverDay > 3 * YEAR) {
    let target = NONE;
    for (const h of p.members.slice(0, 12)) {
      for (const j of e.neighbours(h).slice(0, 8)) {
        const q = e.owner[j]!;
        if (q >= 0 && q !== p.id && !p.allies.has(q) && defence(e, j) < 1.5) {
          target = j;
          break;
        }
      }
      if (target >= 0) break;
    }
    if (target >= 0) {
      const h = target;
      opts.push({
        u: -0.5 + 0.5 * has(T.cruel) + 0.3 * has(T.greedy) - 0.5 * has(T.merciful) - 0.3 * has(T.honourable),
        run: () => {
          const victim = e.polities[e.owner[h]!]!;
          const taken = Math.min(e.pop[h]! * e.rng.range(0.01, 0.04), 5e5);
          e.pop[h] = e.pop[h]! - taken;
          e.unrest[h] = e.unrest[h]! + 0.15;
          e.counters.captives += taken;
          e.counters.slaveRaids++;
          e.outlaws.log.push(day, NONE, R["carried off people from"], h, Math.round(taken));
          sell(e, p, taken, victim);
          victim.raidedDay = day;
          e.event(
            "slavery",
            `Raiders of the ${p.name} carry off ${fmtK(taken)} people from ${e.hname(h)} of the ${victim.name} into forced labour`,
            [h, p.capital],
            [p.id, victim.id],
            [p.ruler],
          );
        },
      });
    }
  }
}

/** A realm's navy hunts a band down at its base. */
function hunt(e: HistoryEngine, p: Polity, b: Band): void {
  const r = e.rng;
  // Finding a base among the rocks is hard: most hunts come back empty-handed.
  const force = 0.2 * p.navy;
  if (r.next() < (0.5 * force) / (force + 2 * b.ships)) {
    p.navy = Math.max(1, p.navy - 0.2 * b.ships);
    note(e, b, R["was hunted down near"], b.base, 0);
    endBand(e, b);
    e.counters.hunted++;
    if (b.raids >= 3)
      e.event(
        "outlaws",
        `The ${p.name} hunts down ${b.name} at ${e.hname(b.base)} after ${b.raids} raids`,
        [b.base, p.capital],
        [p.id],
        [p.ruler],
      );
  } else {
    p.navy = Math.max(1, p.navy - 0.5 * b.ships);
    b.ships *= 0.8;
  }
}

/** Pirate bands close to one another join and rule their bases as a realm. */
function confederacies(e: HistoryEngine): void {
  const live = e.outlaws.list.filter((b) => b.ended < 0 && b.kind === 0);
  for (const b of live) {
    if (b.ended >= 0) continue;
    const near = live.filter((c) => c.ended < 0 && c !== b && e.dvEstimate(b.base, c.base) < HIST.raidDv);
    const ships = near.reduce((s, c) => s + c.ships, b.ships);
    if (near.length < 2 || ships < HIST.confederacyShips) continue;
    const p = e.foundAt(
      b.base,
      2e4 + 50 * (b.raids + near.reduce((s, c) => s + c.raids, 0)),
      "league",
      b.origin,
    );
    if (!p) continue;
    p.name = `Free Captains of ${e.hname(b.base)}`;
    p.navy = ships;
    for (const c of [b, ...near]) {
      note(e, c, R["joined a confederacy at"], b.base, 0);
      endBand(e, c);
    }
    e.counters.confederacies++;
    e.event(
      "outlaws",
      `${near.length + 1} pirate bands join as the ${p.name}, ruling ${e.hname(b.base)} with ${Math.round(ships)} ships`,
      [b.base, ...near.map((c) => c.base)],
      [p.id],
      [p.ruler],
    );
  }
}

/** Pirates waiting on the way home from a bauble take part of an expedition's haul. Returns what is left. */
export function interceptHaul(
  e: HistoryEngine,
  bauble: number,
  home: number,
  polity: number,
  share: number,
): number {
  const r = e.rng;
  const hab = e.baubles.hab[bauble]!;
  for (const b of e.outlaws.list) {
    if (b.ended >= 0 || b.kind !== 0) continue;
    if (e.dvEstimate(b.base, hab) > HIST.raidDv && e.dvEstimate(b.base, home) > HIST.raidDv) continue;
    if (r.next() > HIST.interceptChance) continue;
    const taken = share * r.range(0.3, 1);
    b.loot += taken;
    note(e, b, R["took the haul of an expedition home to"], home, taken * 1000);
    e.counters.intercepted++;
    e.polities[polity]!.raidedDay = e.day;
    e.polities[polity]!.raidedBy = b.id;
    return share - taken;
  }
  return share;
}

const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
const fmtK = (n: number): string =>
  n >= 1e6
    ? `${(n / 1e6).toFixed(1)} million`
    : n >= 1e4
      ? `${Math.round(n / 1000)} thousand`
      : String(Math.round(n));
