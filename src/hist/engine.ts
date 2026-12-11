import { AU, SUN_GM } from "../sim/constants";
import type { Ephemeris } from "../sim/ephemeris";
import type { World } from "../sim/generator";
import { perifocalBasis } from "../sim/kepler";
import { NameGenerator } from "../sim/names";
import { Rng } from "../sim/rng";
import { STARTER_SHIP, type ShipSpec } from "../sim/ship/spec";
import { worldCheck } from "../sim/society/society";
import { DAYS_PER_YEAR, HISTORY_YEARS, MONTH_DAYS, yearOfDay } from "./calendar";
import { EventQueue } from "./queue";
import {
  HISTORY_FORMAT,
  encodePop,
  packArrays,
  type HistoryEvent,
  type HistoryIndex,
  type PolityRecord,
  type YearStats,
} from "./record";
import { TransferService } from "./transfer";

/**
 * The history engine (history-engine-design.md), milestone 1: a day-by-day clock with an event queue,
 * cradle habitats that grow and send colony ships on real transfers between real orbits, settlement
 * when a ship arrives, and colonies far from their capital breaking away as new polities. Everything
 * is recorded for the replay.
 */

export interface EngineConfig {
  seed: number;
  years: number;
  cradles: number;
}

export const DEFAULT_ENGINE_CONFIG: Omit<EngineConfig, "seed"> = { years: HISTORY_YEARS, cradles: 5 };

/** Tuning of milestone 1 (to be replaced by the economy of milestone 2). */
export const ENGINE_PARAMS = {
  /** Logistic growth rate of a habitat's population (per year). */
  growth: 0.008,
  /**
   * A habitat sends colonists once its population passes this share of its capacity or colonyMax
   * people, whichever is less, but at least colonyMin.
   */
  colonyShare: 0.4,
  colonyMin: 2000,
  colonyMax: 30000,
  /** Chance per monthly update that a ready habitat sends a colony ship. */
  colonyChance: 0.02,
  /** Share of the population that leaves on a colony ship, and the most that fit. */
  colonistShare: 0.06,
  colonistMax: 20000,
  /** Weight of a day against a tonne of propellant when planning a colony voyage. */
  timeWeight: 0.25,
  /** A colony this far from its polity's capital (estimated Δv, m/s) may break away… */
  independenceDv: 3500,
  /** …with this chance on founding. */
  independenceChance: 0.3,
  /** Population of a cradle at the landing, as a share of capacity. */
  cradleShare: 0.3,
};

const NONE = -1;
const POLITY_KINDS = ["Compact", "Free Holds", "Concord", "League", "Assembly", "Dominion", "Commonwealth"];
const MILESTONES = [10, 100, 1000, 2500, 5000, 7500];
/** Colony targets considered per habitat (its cheapest neighbours to reach). */
const NEIGHBOURS = 48;
/** Days before a habitat that found nothing to settle tries again. */
const RETRY_DAYS = 5 * 365;
/** Days a habitat no colony ship could reach is left alone. */
const HARD_DAYS = 20 * 365;

type EngineEvent = { kind: "arrive"; voyage: number };

/** Growable typed-ish storage for voyages (numbers until packed). */
interface VoyageLog {
  kind: number[];
  from: number[];
  to: number[];
  polity: number[];
  dep: number[];
  arr: number[];
  r: number[];
  v: number[];
  sail: number[];
  colonists: number[];
}

export class HistoryEngine {
  readonly config: EngineConfig;
  readonly n: number;
  readonly days: number;
  day = 0;

  readonly owner: Int32Array;
  readonly pop: Float64Array;
  readonly settledDay: Int32Array;
  /** A colony ship is heading there. */
  private readonly inbound: Uint8Array;
  /** Colony ships from here still in flight. */
  private readonly outbound: Uint16Array;
  private readonly settleable: Uint8Array;
  /** Orbit normal (3 per habitat), circular speed (m/s) and semi-major axis, for target choice. */
  private readonly normal: Float64Array;
  private readonly vCirc: Float64Array;
  private readonly a: Float64Array;

  readonly polities: PolityRecord[] = [];
  readonly events: HistoryEvent[] = [];
  readonly stats: YearStats[] = [];
  private readonly voyages: VoyageLog = {
    kind: [],
    from: [],
    to: [],
    polity: [],
    dep: [],
    arr: [],
    r: [],
    v: [],
    sail: [],
    colonists: [],
  };
  private readonly ownerLog: number[] = [];
  private readonly popYears: Uint16Array[] = [];
  private readonly queue = new EventQueue<EngineEvent>();
  readonly transfers: TransferService;
  private readonly rng: Rng;
  private readonly names: NameGenerator;
  private readonly spec: ShipSpec = STARTER_SHIP;
  private near: Int32Array | null = null;
  /** Day a habitat may try to send colonists again after finding no target or no transfer. */
  private readonly retryDay: Int32Array;
  /** Day until which nobody plans to settle a habitat a colony ship could not reach. */
  private readonly hardUntil: Int32Array;
  /** Settleable habitats nobody holds (unordered), and each one's place in that list. */
  private readonly free: Int32Array;
  private readonly freeAt: Int32Array;
  private freeCount = 0;
  /** Colony attempts: sent, no free target nearby, no affordable transfer. */
  readonly counters = { sent: 0, noTarget: 0, noPlan: 0 };
  private settledCount = 0;
  private nextMilestone = 0;
  private launchedThisYear = 0;
  private inFlight = 0;
  private outerRecord = 0;
  private readonly started = Date.now();

  constructor(
    readonly world: World,
    readonly eph: Ephemeris,
    config: Partial<EngineConfig> = {},
  ) {
    this.config = { seed: world.config.seed, ...DEFAULT_ENGINE_CONFIG, ...config };
    const n = (this.n = world.habitats.length);
    this.days = Math.round(this.config.years * DAYS_PER_YEAR);
    this.owner = new Int32Array(n).fill(NONE);
    this.pop = new Float64Array(n);
    this.settledDay = new Int32Array(n).fill(NONE);
    this.inbound = new Uint8Array(n);
    this.outbound = new Uint16Array(n);
    this.retryDay = new Int32Array(n);
    this.hardUntil = new Int32Array(n);
    this.free = new Int32Array(n);
    this.freeAt = new Int32Array(n).fill(NONE);
    this.settleable = new Uint8Array(n);
    this.normal = new Float64Array(n * 3);
    this.vCirc = new Float64Array(n);
    this.a = new Float64Array(n);
    world.habitats.forEach((h, i) => {
      this.settleable[i] = h.type === "bauble" ? 0 : 1;
      const b = perifocalBasis(h.elements);
      // Normal = P × Q.
      this.normal[i * 3] = b.py * b.qz - b.pz * b.qy;
      this.normal[i * 3 + 1] = b.pz * b.qx - b.px * b.qz;
      this.normal[i * 3 + 2] = b.px * b.qy - b.py * b.qx;
      this.a[i] = h.elements.a;
      this.vCirc[i] = Math.sqrt(SUN_GM / h.elements.a);
    });
    for (let i = 0; i < n; i++)
      if (this.settleable[i]) {
        this.freeAt[i] = this.freeCount;
        this.free[this.freeCount++] = i;
      }
    this.transfers = new TransferService(eph, this.days);
    this.rng = new Rng((this.config.seed * 2654435761) ^ 0x51ed);
    this.names = new NameGenerator(this.rng);
    this.landCradles();
    this.recordYear(0);
  }

  get done(): boolean {
    return this.day >= this.days;
  }

  /** Run the whole history (or up to a day), calling back once per year. */
  run(until = this.days, onYear?: (year: number) => void): void {
    while (this.day < until) {
      const y = yearOfDay(this.day);
      this.step();
      if (onYear && yearOfDay(this.day) !== y) onYear(yearOfDay(this.day));
    }
  }

  /** Advance one day. */
  step(): void {
    const d = this.day;
    for (let e = this.queue.popDue(d); e; e = this.queue.popDue(d)) this.handle(e);
    for (let i = d % MONTH_DAYS; i < this.n; i += MONTH_DAYS) this.monthly(i);
    this.day = d + 1;
    const y = yearOfDay(this.day);
    if (y !== yearOfDay(d) || this.day === this.days)
      this.recordYear(this.day === this.days ? this.config.years : y);
  }

  // ------------------------------------------------------------------ settlement

  private landCradles(): void {
    const hs = this.world.habitats;
    let lo = Infinity;
    let hi = 0;
    for (const h of hs) {
      lo = Math.min(lo, h.elements.a);
      hi = Math.max(hi, h.elements.a);
    }
    const k = this.config.cradles;
    for (let c = 0; c < k; c++) {
      // One cradle per radial band: the largest disc cylinder or swallower in it.
      const a0 = lo + ((hi - lo) * (c + 0.15)) / k;
      const a1 = lo + ((hi - lo) * (c + 0.85)) / k;
      let best = NONE;
      let bestScore = 0;
      for (const h of hs) {
        if (h.elements.a < a0 || h.elements.a > a1 || this.owner[h.id] !== NONE) continue;
        if (h.type !== "cylinder" && h.type !== "swallower") continue;
        if (h.elements.i > 0.1) continue;
        const score = h.capacity * (0.5 + this.rng.next());
        if (score > bestScore) {
          bestScore = score;
          best = h.id;
        }
      }
      if (best === NONE) continue;
      const p = this.newPolity(best, null);
      this.settle(best, p.id, hs[best]!.capacity * ENGINE_PARAMS.cradleShare);
      this.event("cradle", `${hs[best]!.name} survives the landing and founds the ${p.name}`, [best], [p.id]);
    }
  }

  private newPolity(capital: number, parent: number | null): PolityRecord {
    const p: PolityRecord = {
      id: this.polities.length,
      name: `${this.names.next()} ${this.rng.pick(POLITY_KINDS)}`,
      capital,
      founded: this.day,
      parent,
    };
    this.polities.push(p);
    return p;
  }

  private settle(h: number, polity: number, people: number): void {
    // Remove from the free list (swap with the last free one).
    const k = this.freeAt[h]!;
    if (k >= 0) {
      const last = this.free[--this.freeCount]!;
      this.free[k] = last;
      this.freeAt[last] = k;
      this.freeAt[h] = NONE;
    }
    this.owner[h] = polity;
    this.pop[h] = people;
    this.settledDay[h] = this.day;
    this.ownerLog.push(this.day, h, polity);
    this.settledCount++;
    while (this.nextMilestone < MILESTONES.length && this.settledCount >= MILESTONES[this.nextMilestone]!) {
      const m = MILESTONES[this.nextMilestone++]!;
      this.event("milestone", `${m} habitats are settled`, [h], []);
    }
    const r = this.a[h]! / AU;
    if (r > this.outerRecord + 0.25 && this.day > 0) {
      this.outerRecord = r;
      this.event(
        "milestone",
        `${this.world.habitats[h]!.name} is settled ${r.toFixed(2)} AU from the Sun, the farthest yet`,
        [h],
        [polity],
      );
    } else this.outerRecord = Math.max(this.outerRecord, r);
  }

  private monthly(i: number): void {
    if (this.owner[i] === NONE) return;
    const P = ENGINE_PARAMS;
    const cap = this.world.habitats[i]!.capacity;
    const dt = MONTH_DAYS / DAYS_PER_YEAR;
    this.pop[i] = this.pop[i]! + P.growth * this.pop[i]! * (1 - this.pop[i]! / cap) * dt;
    if (
      this.outbound[i] === 0 &&
      this.day >= this.retryDay[i]! &&
      this.pop[i]! > Math.max(Math.min(P.colonyShare * cap, P.colonyMax), P.colonyMin) &&
      this.rng.next() < P.colonyChance
    )
      this.sendColony(i);
  }

  /** Estimated Δv (m/s) between two orbits: the change of size plus the change of plane. */
  dvEstimate(i: number, j: number): number {
    const ai = this.a[i]!;
    const aj = this.a[j]!;
    const c =
      this.normal[i * 3]! * this.normal[j * 3]! +
      this.normal[i * 3 + 1]! * this.normal[j * 3 + 1]! +
      this.normal[i * 3 + 2]! * this.normal[j * 3 + 2]!;
    const plane = Math.acos(Math.min(1, Math.max(-1, c)));
    const v = Math.max(this.vCirc[i]!, this.vCirc[j]!);
    return v * (Math.abs(aj - ai) / (ai + aj) + plane);
  }

  /**
   * The NEIGHBOURS cheapest settleable habitats to reach from each one (estimated Δv), nearest first,
   * computed once: colony targets are picked from these.
   */
  private neighbours(): Int32Array {
    if (this.near) return this.near;
    const K = NEIGHBOURS;
    const near = new Int32Array(this.n * K).fill(NONE);
    const cost = new Float64Array(K);
    for (let i = 0; i < this.n; i++) {
      let m = 0;
      for (let j = 0; j < this.n; j++) {
        if (j === i || !this.settleable[j]) continue;
        const dv = this.dvEstimate(i, j);
        if (m === K && dv >= cost[K - 1]!) continue;
        let k = m < K ? m++ : K - 1;
        while (k > 0 && cost[k - 1]! > dv) {
          cost[k] = cost[k - 1]!;
          near[i * K + k] = near[i * K + k - 1]!;
          k--;
        }
        cost[k] = dv;
        near[i * K + k] = j;
      }
    }
    return (this.near = near);
  }

  private sendColony(from: number): void {
    // One of the three cheapest unclaimed habitats among its neighbours.
    const near = this.neighbours();
    const options: number[] = [];
    for (let k = 0; k < NEIGHBOURS && options.length < 3; k++) {
      const j = near[from * NEIGHBOURS + k]!;
      if (j !== NONE && this.owner[j] === NONE && !this.inbound[j] && this.day >= this.hardUntil[j]!)
        options.push(j);
    }
    // None free nearby: the cheapest free habitats anywhere (a longer voyage).
    if (!options.length) {
      const best: [number, number][] = [];
      for (let k = 0; k < this.freeCount; k++) {
        const j = this.free[k]!;
        if (this.inbound[j] || this.day < this.hardUntil[j]!) continue;
        const dv = this.dvEstimate(from, j);
        if (best.length < 3 || dv < best[best.length - 1]![1]) {
          best.push([j, dv]);
          best.sort((x, y) => x[1] - y[1]);
          if (best.length > 3) best.pop();
        }
      }
      for (const [j] of best) options.push(j);
    }
    if (!options.length) {
      this.counters.noTarget++;
      this.retryDay[from] = this.day + RETRY_DAYS;
      return;
    }
    const to = options[Math.floor(this.rng.next() * options.length)]!;
    const spec = this.spec;
    const mass = spec.dryMass + spec.propellantCapacity;
    const plan = this.transfers.plan(
      {
        from,
        to,
        earliest: this.day + 1,
        spec,
        mass,
        propellant: spec.propellantCapacity,
        timeWeight: ENGINE_PARAMS.timeWeight,
      },
      this.a[from]!,
      this.a[to]!,
    );
    if (!plan) {
      this.counters.noPlan++;
      this.retryDay[from] = this.day + RETRY_DAYS;
      // Out of reach of today's ships from here: others leave it alone for a while too.
      this.hardUntil[to] = this.day + HARD_DAYS;
      return;
    }
    this.counters.sent++;
    const people = Math.min(ENGINE_PARAMS.colonistShare * this.pop[from]!, ENGINE_PARAMS.colonistMax);
    this.pop[from] = this.pop[from]! - people;
    const v = this.voyages;
    const id = v.kind.length;
    v.kind.push(0);
    v.from.push(from);
    v.to.push(to);
    v.polity.push(this.owner[from]!);
    v.dep.push(plan.depDay);
    v.arr.push(plan.arrDay);
    v.r.push(plan.r1[0] / 1000, plan.r1[1] / 1000, plan.r1[2] / 1000);
    v.v.push(...plan.v1);
    v.sail.push(Math.round(255 * Math.min(1, Math.max(0, plan.sailShare))));
    v.colonists.push(people);
    this.inbound[to] = 1;
    this.outbound[from] = this.outbound[from]! + 1;
    this.launchedThisYear++;
    this.inFlight++;
    this.queue.push(plan.arrDay, { kind: "arrive", voyage: id });
  }

  private handle(e: EngineEvent): void {
    const v = this.voyages;
    const k = e.voyage;
    const from = v.from[k]!;
    const to = v.to[k]!;
    const polity = v.polity[k]!;
    const people = v.colonists[k]!;
    this.outbound[from] = this.outbound[from]! - 1;
    this.inbound[to] = 0;
    this.inFlight--;
    if (this.owner[to] !== NONE) {
      this.pop[to] = this.pop[to]! + people;
      return;
    }
    // A colony far from its capital may found a polity of its own.
    const capital = this.polities[polity]!.capital;
    if (
      this.dvEstimate(capital, to) > ENGINE_PARAMS.independenceDv &&
      this.rng.next() < ENGINE_PARAMS.independenceChance
    ) {
      const p = this.newPolity(to, polity);
      this.settle(to, p.id, people);
      this.event(
        "independence",
        `Settlers from ${this.world.habitats[from]!.name} found ${this.world.habitats[to]!.name}, too far for the ${this.polities[polity]!.name} to rule, and declare the ${p.name}`,
        [to, from],
        [p.id, polity],
      );
      return;
    }
    this.settle(to, polity, people);
  }

  // ------------------------------------------------------------------ records

  private event(kind: HistoryEvent["kind"], text: string, habitats: number[], polities: number[]): void {
    this.events.push({ day: this.day, kind, text, habitats, polities });
  }

  private recordYear(year: number): void {
    const p = new Uint16Array(this.n);
    let total = 0;
    for (let i = 0; i < this.n; i++) {
      p[i] = encodePop(this.pop[i]!);
      total += this.pop[i]!;
    }
    this.popYears.push(p);
    const alive = new Set<number>();
    for (let i = 0; i < this.n; i++) if (this.owner[i] !== NONE) alive.add(this.owner[i]!);
    this.stats.push({
      year,
      settled: this.settledCount,
      population: Math.round(total),
      polities: alive.size,
      launched: this.launchedThisYear,
      inFlight: this.inFlight,
    });
    this.launchedThisYear = 0;
  }

  /** The recorded history: index and binary sections. */
  output(): { index: HistoryIndex; bytes: Uint8Array } {
    const v = this.voyages;
    const popYear = new Uint16Array(this.popYears.length * this.n);
    this.popYears.forEach((p, k) => popYear.set(p, k * this.n));
    const { sections, bytes } = packArrays({
      voyageKind: Uint8Array.from(v.kind),
      voyageFrom: Int32Array.from(v.from),
      voyageTo: Int32Array.from(v.to),
      voyagePolity: Int32Array.from(v.polity),
      voyageDep: Int32Array.from(v.dep),
      voyageArr: Int32Array.from(v.arr),
      voyageR: Float32Array.from(v.r),
      voyageV: Float32Array.from(v.v),
      voyageSail: Uint8Array.from(v.sail),
      ownerLog: Int32Array.from(this.ownerLog),
      popYear,
    });
    const index: HistoryIndex = {
      format: HISTORY_FORMAT,
      seed: this.config.seed,
      count: this.n,
      check: worldCheck(this.world),
      years: this.config.years,
      historyDays: this.days,
      polities: this.polities,
      events: this.events,
      stats: this.stats,
      sections,
      run: { seconds: (Date.now() - this.started) / 1000, lambert: this.transfers.solved },
    };
    return { index, bytes };
  }
}
