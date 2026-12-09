import { AU, YEAR } from "../constants";
import type { Ephemeris } from "../ephemeris";
import { Rng } from "../rng";
import { personName, SHIP_ADJ as ADJ, SHIP_NOUN as NOUN } from "./chronicle";
import { CATEGORY_OF, GOODS, GOOD_COUNT } from "./goods";
import { SOCIETY as P } from "./params";
import type { Society, Voyage } from "./society";

/**
 * The merchant fleet: about 1500 named sunjammers that live in the present of the game.
 *
 * Each ship belongs to a polity and has a home port. Docked, it looks at a handful of reachable markets
 * (habitats near it right now), and picks the good and destination with the best profit per day of
 * voyage among the 60 goods of goods.ts. Bulk goods fill the hold; luxuries and exotics come in small
 * lots. Sails and rigging wear as it flies; in port it buys ship parts to make good the wear. It avoids
 * ports of polities at war with its own and ports that deeply suspect its flag. Buying raises the price where it buys, selling lowers
 * it where it sells (Society.marketShift); the shifts relax over a few months, so the fleet keeps
 * markets roughly level and its routes follow the economy of the society model.
 */

export interface Ship {
  id: number;
  name: string;
  captain: string;
  polity: number;
  home: number;
  /** Docked at this habitat, or −1 while sailing. */
  at: number;
  /** Good carried (goods.ts id), or null in ballast. */
  cargo: number | null;
  /** Tonnes of it. */
  units: number;
  /** Epidemic carried from a sick port (−1: none). */
  plague: number;
  /** Hold size in tonnes. */
  hold: number;
  /** Sail acceleration (m/s²). */
  accel: number;
  /** Next event: departure if docked, arrival if sailing (game time, s). */
  next: number;
  voyage: Voyage | null;
  /** Lifetime trading profit, in quoins. */
  profit: number;
  voyages: number;
  /** Wear of sails, rigging and launch (0 = fresh, 1 = barely flying), made good with ship parts. */
  wear: number;
  /** Quoins spent on ship parts. */
  repairs: number;
}

export interface FleetSnapshot {
  format: 3;
  t: number;
  lastRelax: number;
  ships: Ship[];
  rng: [number, number, number, number];
  /** Sparse market shifts: indices and values (base64 Int32 / Float32). */
  shiftIndex: string;
  shiftValue: string;
}

const DAY = 86_400;
/** Market shift per lot (log price) and its relaxation time. */
const SHIFT_PER_LOT = 0.04;
/** Lot size by category (t): a lot moves the local price by SHIFT_PER_LOT; luxuries and exotics are
 * traded in at most this much per voyage beyond bulk goods. */
const LOT = [1000, 1000, 1000, 150, 15, 300, 2];
const MAX_UNITS = [Infinity, Infinity, Infinity, 300, 30, 400, 4];
/** Wear per year of sailing, and the wear at which a ship refits in port. */
const WEAR_RATE = 0.6;
const REFIT = 0.25;
/** Tonnes of parts a full refit takes, per tonne of hold. */
const PARTS_PER_HOLD = 0.03;
const PARTS = GOODS.filter((g) => g.category === "parts").map((g) => g.id);
const SHIFT_RELAX = 0.2 * YEAR;
const CANDIDATES = 16;
const CELL = 0.2 * AU;
const GRID_REFRESH = 5 * DAY;
/** Merchants keep to runs within easy reach (the same scale that holds states together). */
const MAX_RUN = P.flightYears * YEAR;

export class Fleet {
  readonly ships: Ship[] = [];
  /** Time the fleet has been advanced to. */
  t: number;
  /** Bumped whenever a voyage starts or ends (for renderers). */
  version = 0;
  private readonly rng: Rng;
  private readonly shift: Float32Array;
  private lastRelax: number;
  private readonly buf: number[] = [];
  private readonly here = new Float64Array(GOOD_COUNT);
  private readonly there = new Float64Array(GOOD_COUNT);
  /** Spatial hash of current habitat positions, refreshed every few days. */
  private readonly pos: Float64Array;
  private grid = new Map<number, number[]>();
  private gridT = -Infinity;

  constructor(
    private readonly society: Society,
    private readonly eph: Ephemeris,
    count = 1500,
    seed = 1,
    start = -0.5 * YEAR,
  ) {
    this.rng = new Rng(seed ^ 0x51a7_3e11);
    this.t = start;
    this.lastRelax = start;
    this.shift = new Float32Array(society.n * GOOD_COUNT);
    this.pos = new Float64Array(society.n * 3);
    society.marketShift = this.shift;
    if (count > 0) this.launch(count, start);
  }

  /** Ships currently between ports. */
  voyages(): Voyage[] {
    const out: Voyage[] = [];
    for (const s of this.ships) if (s.voyage) out.push(s.voyage);
    return out;
  }

  /** Run every departure and arrival up to time t (in time order per ship). */
  advanceTo(t: number): void {
    if (t <= this.t) return;
    // Relax market shifts once per simulated day.
    if (t - this.lastRelax >= DAY) {
      const f = Math.exp(-(t - this.lastRelax) / SHIFT_RELAX);
      for (let k = 0; k < this.shift.length; k++) this.shift[k]! *= f;
      this.lastRelax = t;
    }
    for (const s of this.ships) {
      for (let guard = 0; s.next <= t && guard < 8; guard++) {
        if (s.at >= 0) this.depart(s, s.next);
        else this.arrive(s);
      }
    }
    this.t = t;
  }

  /** Advance in fixed steps (deterministic: the same steps give the same fleet). */
  warmUp(to: number, step = 2 * DAY): void {
    while (this.t < to) this.advanceTo(Math.min(to, this.t + step));
  }

  // -----------------------------------------------------------------------------------------------

  private launch(count: number, start: number): void {
    const soc = this.society;
    // Home ports in proportion to economic weight: population × (industry + trade).
    const cum: number[] = [];
    let total = 0;
    for (let i = 0; i < soc.n; i++) {
      if (soc.isSettled(i)) total += Math.sqrt(soc.pop[i]!) * (0.2 + soc.industry[i]! + soc.trade[i]!);
      cum.push(total);
    }
    if (total <= 0) return;
    const used = new Set<string>();
    for (let id = 0; id < count; id++) {
      const x = this.rng.next() * total;
      let lo = 0;
      let hi = cum.length - 1;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (cum[mid]! < x) lo = mid + 1;
        else hi = mid;
      }
      let name = "";
      for (let k = 0; k < 6 && (name === "" || used.has(name)); k++)
        name = `${ADJ[this.rng.int(0, ADJ.length - 1)]} ${NOUN[this.rng.int(0, NOUN.length - 1)]}`;
      if (used.has(name)) name += ` ${id}`;
      used.add(name);
      this.ships.push({
        id,
        name,
        captain: personName(this.rng),
        polity: soc.polity[lo]!,
        home: lo,
        at: lo,
        cargo: null,
        units: 0,
        plague: -1,
        hold: Math.round(this.rng.logRange(200, 4000)),
        accel: this.rng.range(0.6e-3, 1.6e-3),
        next: start + this.rng.next() * 0.25 * YEAR,
        voyage: null,
        profit: 0,
        voyages: 0,
        wear: this.rng.next() * 0.3,
        repairs: 0,
      });
    }
  }

  private cellKey(x: number, y: number, z: number): number {
    return ((x + 512) * 1024 + (y + 512)) * 1024 + (z + 512);
  }

  private refreshGrid(t: number): void {
    // Quantised refresh times keep the fleet reproducible after a snapshot.
    const q = Math.floor(t / GRID_REFRESH) * GRID_REFRESH;
    if (q === this.gridT) return;
    this.gridT = q;
    this.eph.positionsAt(q, this.pos);
    this.grid = new Map();
    for (let i = 0; i < this.society.n; i++) {
      if (!this.society.isSettled(i)) continue;
      const k = this.cellKey(
        Math.floor(this.pos[i * 3]! / CELL),
        Math.floor(this.pos[i * 3 + 1]! / CELL),
        Math.floor(this.pos[i * 3 + 2]! / CELL),
      );
      const list = this.grid.get(k);
      if (list) list.push(i);
      else this.grid.set(k, [i]);
    }
  }

  /** Settled habitats near habitat i right now (3×3×3 grid cells), sampled down to `count`. */
  private nearby(i: number, t: number, out: number[], count: number): void {
    this.refreshGrid(t);
    const cx = Math.floor(this.pos[i * 3]! / CELL);
    const cy = Math.floor(this.pos[i * 3 + 1]! / CELL);
    const cz = Math.floor(this.pos[i * 3 + 2]! / CELL);
    const all: number[] = [];
    for (let dx = -1; dx <= 1; dx++)
      for (let dy = -1; dy <= 1; dy++)
        for (let dz = -1; dz <= 1; dz++) {
          const list = this.grid.get(this.cellKey(cx + dx, cy + dy, cz + dz));
          if (list) for (const j of list) if (j !== i) all.push(j);
        }
    for (let k = 0; k < count && all.length > 0; k++) {
      const q = Math.floor(this.rng.next() * all.length);
      out.push(all[q]!);
      all[q] = all[all.length - 1]!;
      all.pop();
    }
  }

  private priceOf(i: number, g: number): number {
    return this.society.goodPrices(i, this.there)[g]!;
  }

  /** Whether a ship of polity `flag` may trade at habitat j. */
  private welcome(flag: number, j: number): boolean {
    const soc = this.society;
    const host = soc.polity[j]!;
    if (host < 0) return false;
    if (host === flag || flag < 0) return true;
    if (soc.atWar(flag, host)) return false;
    return soc.suspicionOf(host, flag) - soc.trustOf(host, flag) < 0.45;
  }

  private voyageTime(i: number, j: number, t: number, accel: number): number {
    const a = this.eph.stateAt(i, t);
    const b = this.eph.stateAt(j, t);
    const d = Math.sqrt((a.x - b.x) ** 2 + (a.y - b.y) ** 2 + (a.z - b.z) ** 2);
    return 2 * Math.sqrt(d / accel) + 2 * DAY;
  }

  private depart(s: Ship, t: number): void {
    const soc = this.society;
    const i = s.at;
    // A ship whose state has fallen sails under the flag of its port.
    if (s.polity < 0 || soc.polities[s.polity]?.extinct !== null) s.polity = soc.polity[i]!;
    const here = soc.goodPrices(i, this.here);
    const settledHere = soc.isSettled(i);
    if (settledHere && s.wear >= REFIT) this.refit(s, i, here);
    const cands = this.buf;
    cands.length = 0;
    this.nearby(i, t, cands, CANDIDATES);
    if (s.home !== i) cands.push(s.home);
    let best = -1;
    let bestG = -1;
    let bestUnits = 0;
    let bestScore = 0;
    let bestTau = 0;
    for (const j of cands) {
      if (j === i || !this.welcome(s.polity, j)) continue;
      if (!soc.isSettled(j)) continue;
      const there = soc.goodPrices(j, this.there);
      const tau = this.voyageTime(i, j, t, s.accel);
      if (tau > MAX_RUN) continue;
      const days = tau / DAY;
      const homeBias = j === s.home ? 1.15 : 1;
      if (!settledHere) continue;
      for (let g = 0; g < GOOD_COUNT; g++) {
        const margin = there[g]! - here[g]!;
        if (margin <= 0) continue;
        const units = Math.min(s.hold, MAX_UNITS[CATEGORY_OF[g]!]!);
        // Profit per day, with a small bias toward home so ships do not drift away for ever.
        const score = ((margin * units) / days) * homeBias;
        if (score > bestScore) {
          bestScore = score;
          best = j;
          bestG = g;
          bestUnits = units;
          bestTau = tau;
        }
      }
    }
    if (best < 0) {
      // Nothing worth carrying: head home in ballast, or wait in port if already there.
      if (s.home !== i && this.welcome(s.polity, s.home) && soc.isSettled(s.home)) {
        best = s.home;
        bestTau = this.voyageTime(i, best, t, s.accel);
      } else {
        s.next = t + this.rng.range(10, 40) * DAY;
        return;
      }
    }
    if (bestG >= 0) {
      s.cargo = bestG;
      s.units = bestUnits;
      this.shift[i * GOOD_COUNT + bestG]! -= SHIFT_PER_LOT * (bestUnits / LOT[CATEGORY_OF[bestG]!]!);
      s.profit -= here[bestG]! * bestUnits;
    } else {
      s.cargo = null;
      s.units = 0;
    }
    // A ship leaving a sick port may carry the disease.
    s.plague = soc.sick[i]! > 0 && this.rng.next() < soc.sick[i]! ? soc.strain[i]! : -1;
    s.voyage = {
      from: i,
      to: best,
      depart: t,
      arrive: t + bestTau,
      kind: "trade",
      polity: s.polity,
      people: 0,
      ship: s.id,
    };
    s.at = -1;
    s.next = t + bestTau;
    s.wear = Math.min(1, s.wear + (WEAR_RATE * bestTau) / YEAR);
    this.version++;
  }

  /** Make good a ship's wear with the parts this port sells: sail film, rigging, spars, launch motors… */
  private refit(s: Ship, i: number, here: Float64Array): void {
    const tonnes = s.wear * s.hold * PARTS_PER_HOLD;
    // Most of the wear is in the sails and rigging; a share in whatever else is cheapest here.
    const cheapest = PARTS.reduce((a, b) => (here[b]! < here[a]! ? b : a));
    for (const [g, share] of [
      [PARTS[0]!, 0.4],
      [PARTS[1]!, 0.3],
      [cheapest, 0.3],
    ] as const) {
      const u = tonnes * share;
      this.shift[i * GOOD_COUNT + g]! -= SHIFT_PER_LOT * (u / LOT[CATEGORY_OF[g]!]!);
      s.repairs += here[g]! * u;
      s.profit -= here[g]! * u;
    }
    s.wear = 0;
  }

  private arrive(s: Ship): void {
    const v = s.voyage!;
    const j = v.to;
    if (s.cargo !== null) {
      const g = s.cargo;
      s.profit += this.priceOf(j, g) * s.units;
      this.shift[j * GOOD_COUNT + g]! += SHIFT_PER_LOT * (s.units / LOT[CATEGORY_OF[g]!]!);
      s.cargo = null;
      s.units = 0;
    }
    if (s.plague >= 0) {
      this.society.shipArrives(j, s.plague, v.from, s.polity, this.rng.next());
      s.plague = -1;
    }
    s.at = j;
    s.voyages++;
    s.voyage = null;
    s.next = v.arrive + this.rng.range(4, 20) * DAY;
    this.version++;
  }

  // -----------------------------------------------------------------------------------------------

  toSnapshot(): FleetSnapshot {
    // Most markets are untouched: store the shifts sparsely.
    const idx: number[] = [];
    const val: number[] = [];
    for (let k = 0; k < this.shift.length; k++)
      if (this.shift[k] !== 0) {
        idx.push(k);
        val.push(this.shift[k]!);
      }
    return {
      format: 3,
      t: this.t,
      lastRelax: this.lastRelax,
      ships: this.ships,
      rng: this.rng.getState(),
      shiftIndex: b64(new Uint8Array(Int32Array.from(idx).buffer)),
      shiftValue: b64(new Uint8Array(Float32Array.from(val).buffer)),
    };
  }

  static restore(society: Society, eph: Ephemeris, snap: FleetSnapshot): Fleet {
    if (snap.format !== 3) throw new Error("Fleet snapshot is of an older format");
    const f = new Fleet(society, eph, 0, 1, snap.t);
    f.ships.push(...snap.ships);
    f.lastRelax = snap.lastRelax;
    f.rng.setState(snap.rng);
    const idx = new Int32Array(unb64(snap.shiftIndex).buffer);
    const val = new Float32Array(unb64(snap.shiftValue).buffer);
    for (let k = 0; k < idx.length; k++) {
      if (idx[k]! >= f.shift.length) throw new Error("Fleet snapshot does not match this world");
      f.shift[idx[k]!] = val[k]!;
    }
    return f;
  }
}

function b64(u: Uint8Array): string {
  let bin = "";
  for (let k = 0; k < u.length; k += 0x8000) bin += String.fromCharCode(...u.subarray(k, k + 0x8000));
  return btoa(bin);
}

function unb64(s: string): Uint8Array {
  const bin = atob(s);
  const u = new Uint8Array(bin.length);
  for (let k = 0; k < bin.length; k++) u[k] = bin.charCodeAt(k);
  return u;
}

export const GOOD_NAME = (g: number | null) => (g === null ? null : GOODS[g]!.name);
