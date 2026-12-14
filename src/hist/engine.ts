import { AU, SUN_GM } from "../sim/constants";
import type { Ephemeris } from "../sim/ephemeris";
import type { World } from "../sim/generator";
import { perifocalBasis } from "../sim/kepler";
import { NameGenerator } from "../sim/names";
import { Rng } from "../sim/rng";
import { STARTER_SHIP, type ShipSpec } from "../sim/ship/spec";
import { GOV, GOVERNMENTS, type Government } from "./govern";
import { DAYS_PER_YEAR, HISTORY_YEARS, MONTH_DAYS, tOfDay, yearOfDay } from "./calendar";
import { council, crown, death, foundCourt, partnersOf, peopleYear, type Goal } from "./council";
import { Lanes } from "./lanes";
import { HIST } from "./params";
import { O, People, T } from "./people";
import { EventQueue } from "./queue";
import {
  DIPLO,
  worldCheck,
  HISTORY_FORMAT,
  encodeLane,
  encodePop,
  packArrays,
  type HistoryEvent,
  type HistoryEventKind,
  type HistoryIndex,
  type PolityRecord,
  type WarRecord,
  type YearStats,
} from "./record";
import { TransferService } from "./transfer";
import { hear, shipDays, type Intel } from "./news";
import {
  Baubles,
  baubleDay,
  baubleYear,
  captureMaps,
  expeditionArrives,
  expeditionHome,
  type PatternMap,
} from "./baubles";
import { Plagues, plagueMonth, shipArrives } from "./plague";
import { Faiths, colonistsFaith, cults, faithMonth, faithYear, firstFaiths } from "./faith";
import { Guilds, guildYear } from "./guilds";
import { Outlaws, bandMonth, outlawYear } from "./outlaws";
import { Scholars, scholarYear } from "./scholars";
import { Market, marketDay, marketMonth, marketYear } from "./market";
import { Factions, G, aggrieve, factionYear, grievanceMonth } from "./factions";
import { collisionYear, railRelief } from "./incidents";
import { blockadeHolds, cutOff, vassalYear } from "./court";
import { Reputation, noteRefusals } from "./reputation";
import { declareWar, fleetArrives, siegeMonth, warMonth, type Fleet, type War } from "./war";

/**
 * The history engine (history-engine-design.md). Milestones 1–3: a day-by-day clock with an event
 * queue; habitats with an economy (development, food, wealth, culture, loyalty, unrest) updated
 * monthly; trade along lanes that follow transfer windows, with the larger convoys flying real
 * transfers; settlement by colony ships when a habitat is crowded and rich enough; crises that empty
 * habitats and leave a frontier; polities that split, join and end; and people (rulers, heirs and
 * courts) who decide for their polities (council.ts). Everything is recorded for the replay.
 */

export interface EngineConfig {
  seed: number;
  years: number;
  cradles: number;
}

export const DEFAULT_ENGINE_CONFIG: Omit<EngineConfig, "seed"> = { years: HISTORY_YEARS, cradles: 5 };

export const NONE = -1;
const MILESTONES = [10, 100, 1000, 2500, 5000, 7500];
/** Colony targets considered per habitat (its cheapest neighbours to reach). */
const NEIGHBOURS = 48;
const RETRY_DAYS = 3 * 365;
const HARD_DAYS = 20 * 365;
/** Convoys aimed for per year (the cargo threshold adapts to it): only the larger ships are recorded. */
const CONVOYS_PER_YEAR = 300;
/** A habitat this populous at its peak is remembered when it empties or is resettled. */
const NOTABLE_POP = 5000;

export interface Polity {
  id: number;
  name: string;
  gov: Government;
  capital: number;
  founded: number;
  parent: number | null;
  /** Day it ended (−1: alive). */
  ended: number;
  members: number[];
  /** Ruler, heir and council seats (person ids, −1: empty). */
  ruler: number;
  heir: number;
  seats: number[];
  /** Treasury and its yearly tax income (in output units), and the tax rate. */
  treasury: number;
  income: number;
  tax: number;
  /** Programmes running until a day: colony drive, restoration, academy, famine relief. */
  driveUntil: number;
  buildUntil: number;
  academyUntil: number;
  reliefUntil: number;
  crashUntil: number;
  legitimacy: number;
  goals: Goal[];
  /** Polity a goal is aimed at (avenge, unite), −1: none. */
  goalTarget: number;
  /** Open row in the reign table, and tallies since the reign began (for the epithet). */
  reignRow: number;
  mark: { members: number; colonies: number; built: number; purges: number; pacts: number; lost: number };
  allies: Set<number>;
  pacts: Set<number>;
  embargo: Set<number>;
  /** Day of the last dealing with each polity (diplomacy waits years between dealings). */
  deals: Map<number, number>;
  /** Aggregates refreshed at each council. */
  population: number;
  /** A plot found by the spymaster (person id, −1: none). */
  exposed: number;
  /** Warships at home, wars being fought (ids) and truces (polity → day it ends). */
  navy: number;
  wars: Set<number>;
  truce: Map<number, number>;
  /** Knowledge store: what this realm knows of others' navies (news.ts). */
  intel: Map<number, Intel>;
  /** Its own navy, month by month (so news of it can be as old as its voyage). */
  navyLog: Float32Array;
  navyLogMonth: number;
  /** Its capital keeps long-range transmitters. */
  radio: boolean;
  /** Pattern maps of baubles it has watched, bought, stolen or captured (baubles.ts). */
  maps: Map<number, PatternMap>;
  /** Day its court last planned an expedition. */
  expeditionDay: number;
  /** Day a quarantine of its stricken habitats ends. */
  quarantineUntil: number;
  /** Day its last war ended, and the day its court last planted a rumour. */
  peaceDay: number;
  rumourDay: number;
  /** Official faith (the ruler's), the last raid on it and by which band, the last slaves it bought. */
  faith: number;
  raidedDay: number;
  raidedBy: number;
  slaverDay: number;
  /** Regent ruling for a child (person, −1: none). */
  regent: number;
  /** Overlord of a vassal (−1: none), since when, and the vassals a realm holds (court.ts). */
  overlord: number;
  vassalSince: number;
  vassals: number;
  /** Last reform of the government; the law on slavery (−1: as the faith says, 0 allowed, 1 outlawed) and when it was set. */
  reformDay: number;
  slavery: number;
  slaveryDay: number;
  /** Research commissioned (RESEARCH index, −1: none) and when it ends. */
  research: number;
  researchDue: number;
  /** Last blockade laid and last sabotage tried. */
  blockadeDay: number;
  sabotageDay: number;
}

type EngineEvent =
  { kind: "arrive"; voyage: number } | { kind: "expeditionHome"; expedition: number; share: number };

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
  load: number[];
}

export class HistoryEngine {
  readonly config: EngineConfig;
  readonly n: number;
  readonly days: number;
  day = 0;

  // Habitat state (columns).
  readonly owner: Int32Array;
  readonly pop: Float64Array;
  readonly peak: Float32Array;
  readonly settledDay: Int32Array;
  readonly abandonedDay: Int32Array;
  readonly capacity: Float64Array;
  readonly integrity: Float64Array;
  readonly potAg: Float64Array;
  readonly potIn: Float64Array;
  readonly ag: Float64Array;
  readonly ind: Float64Array;
  readonly culture: Float64Array;
  /** Agriculture, industry and culture the settlers bound for a habitat bring (3 per habitat). */
  private readonly know: Float64Array;
  readonly wealth: Float64Array;
  readonly loyalty: Float64Array;
  readonly unrest: Float64Array;
  /** Trade as a share of output (smoothed): habitats cut off from trade cannot keep up repairs. */
  readonly tradeShare: Float64Array;
  /** Trade and food imports gathered since the habitat's last update. */
  private readonly tradeAcc: Float64Array;
  readonly foodAcc: Float64Array;
  /** Index of the habitat in its polity's member list. */
  readonly memberAt: Int32Array;
  private readonly inbound: Uint8Array;
  private readonly outbound: Uint16Array;
  readonly settleable: Uint8Array;
  private readonly normal: Float64Array;
  private readonly vCirc: Float64Array;
  readonly a: Float64Array;
  private readonly retryDay: Int32Array;
  private readonly hardUntil: Int32Array;
  private readonly free: Int32Array;
  private readonly freeAt: Int32Array;
  private freeCount = 0;
  readonly near: Int32Array;
  readonly lanes: Lanes;
  /** Days news takes along each lane (a merchant's voyage). */
  readonly laneDays: Float32Array;
  /** Baubles, expeditions and finds; plagues; blighted habitats (day the blight ends) and the blight log. */
  readonly baubles: Baubles;
  readonly plagues = new Plagues();
  readonly faiths: Faiths;
  readonly guilds: Guilds;
  readonly outlaws = new Outlaws();
  readonly scholars: Scholars;
  readonly market: Market;
  readonly factions: Factions;
  readonly blightUntil: Int32Array;
  /** Blockades (court.ts): until a day, and by which realm. */
  readonly blockadeUntil: Int32Array;
  readonly blockadeBy: Int32Array;
  readonly blightLog: number[] = [];
  /** Radio log: day, polity, 1 (gained transmitters) or 0 (lost them). */
  readonly radioLog: number[] = [];
  /** Ships kept per habitat across the system (what realms assume of one another without news). */
  navyPerHabitat = 0.3;
  private readonly laneBacklog: Float64Array;
  /** Day a lane may try to send a convoy again after no transfer was found. */
  private readonly laneRetry: Int32Array;
  private readonly laneYear: Float64Array;
  private readonly laneYears: Uint8Array[] = [];
  private convoyCargo = 200;
  /** Trade between polities this year and last (key a·2^20 + b, a < b). */
  contacts = new Map<number, number>();
  lastContacts = new Map<number, number>();

  readonly polities: Polity[] = [];
  readonly people: People;
  readonly events: HistoryEvent[] = [];
  readonly stats: YearStats[] = [];
  /** Reigns: polity, person, first day, last day (−1: reigning), how it ended (REIGN_END). */
  readonly reigns: number[] = [];
  /** Diplomacy: day, kind (DIPLO), polity a, polity b. */
  readonly diplo: number[] = [];
  /** Acts of courts: day, kind (COURT_LOG), polity, a, b, c. */
  readonly courtLog: number[] = [];
  /** Railgun relief of the last year: day, from, to, people fed; hungry habitats noted this year. */
  readonly rail: number[] = [];
  readonly reliefNoted = new Set<number>();
  /** Wars, fleets (all, and those still out) and battles (12 numbers each, see record.ts). */
  readonly wars: War[] = [];
  readonly fleets: Fleet[] = [];
  readonly liveFleets = new Set<Fleet>();
  /** How many wars have borne each name (for "Second … War"). */
  readonly warNames = new Map<string, number>();
  readonly battles: number[] = [];
  /** War log: day, kind (0 begun, 1 ended), war, and two values. */
  readonly warLog: number[] = [];
  /** Fleet besieging each habitat (−1: none). */
  readonly besieged: Int32Array;
  /**
   * Index of the first voyage kept in `voyages`, and the lengths the output logs had when they were
   * emptied (a keyframe keeps only what the engine still needs; the record holds the rest).
   */
  voyageBase = 0;
  logBase: Record<string, number> = {};
  /** The player's captain (a person), once a live game has begun (−1: none). */
  captain = NONE;
  /** The captain's standing with the realms (reputation.ts), in a live game. */
  reputation: Reputation | null = null;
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
    load: [],
  };
  private readonly ownerLog: number[] = [];
  private readonly popYears: Uint16Array[] = [];
  private readonly queue = new EventQueue<EngineEvent>();
  readonly transfers: TransferService;
  readonly rng: Rng;
  readonly names: NameGenerator;
  private readonly spec: ShipSpec = STARTER_SHIP;
  readonly counters = {
    collisions: 0,
    sent: 0,
    noTarget: 0,
    noPlan: 0,
    convoys: 0,
    abandoned: 0,
    resettled: 0,
    storms: 0,
    plans: 0,
    planMs: 0,
    sieges: 0,
    conquests: 0,
    surprises: 0,
    fleetPlans: 0,
    eruptions: 0,
    trapped: 0,
    wasted: 0,
    hauls: 0,
    finds: 0,
    wakings: 0,
    blights: 0,
    expeditionPlans: 0,
    companies: 0,
    raids: 0,
    captives: 0,
    slaveRaids: 0,
    hunted: 0,
    confederacies: 0,
    intercepted: 0,
    burned: 0,
    ais: 0,
    guarded: 0,
  };
  /** Living people (ids), kept by council.ts. */
  readonly living: number[] = [];
  private settledCount = 0;
  private nextMilestone = 0;
  private year = this.blankYear();

  private blankYear() {
    return {
      launched: 0,
      convoys: 0,
      abandoned: 0,
      trade: 0,
      famine: 0,
      successions: 0,
      coups: 0,
      battles: 0,
      conquests: 0,
      hauls: 0,
      plagueDeaths: 0,
    };
  }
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
    const f = () => new Float64Array(n);
    this.owner = new Int32Array(n).fill(NONE);
    this.besieged = new Int32Array(n).fill(NONE);
    this.pos = new Float64Array(n * 3);
    this.pop = f();
    this.peak = new Float32Array(n);
    this.settledDay = new Int32Array(n).fill(NONE);
    this.abandonedDay = new Int32Array(n).fill(NONE);
    this.capacity = f();
    this.integrity = f();
    this.potAg = f();
    this.potIn = f();
    this.ag = f();
    this.ind = f();
    this.culture = f();
    this.know = new Float64Array(n * 3);
    this.wealth = f();
    this.loyalty = f();
    this.unrest = f();
    this.tradeShare = f();
    this.tradeAcc = f();
    this.foodAcc = f();
    this.memberAt = new Int32Array(n).fill(NONE);
    this.inbound = new Uint8Array(n);
    this.outbound = new Uint16Array(n);
    this.retryDay = new Int32Array(n);
    this.hardUntil = new Int32Array(n);
    this.free = new Int32Array(n);
    this.freeAt = new Int32Array(n).fill(NONE);
    this.settleable = new Uint8Array(n);
    this.normal = new Float64Array(n * 3);
    this.vCirc = f();
    this.a = f();
    this.rng = new Rng((this.config.seed * 2654435761) ^ 0x51ed);
    this.names = new NameGenerator(this.rng);
    this.people = new People(this.rng);
    world.habitats.forEach((h, i) => {
      const b = perifocalBasis(h.elements);
      this.normal[i * 3] = b.py * b.qz - b.pz * b.qy;
      this.normal[i * 3 + 1] = b.pz * b.qx - b.px * b.qz;
      this.normal[i * 3 + 2] = b.px * b.qy - b.py * b.qx;
      this.a[i] = h.elements.a;
      this.vCirc[i] = Math.sqrt(SUN_GM / h.elements.a);
      this.capacity[i] = h.capacity;
      if (h.type === "bauble") return;
      this.settleable[i] = 1;
      // Potentials (society-model.md §2): farms need light, industry needs rock.
      const s = Math.min(Math.max(AU / h.elements.a, 0.3), 1.6);
      this.potAg[i] = (h.type === "cylinder" ? 0.9 : h.type === "swallower" ? 0.7 : 0.4) * s;
      this.potIn[i] = h.type === "rock" ? 1 : h.type === "swallower" ? 0.75 : 0.6;
      // The ruins left by earlier Occupations.
      this.integrity[i] = 0.05 + 0.55 * this.rng.next() ** 1.5;
    });
    for (let i = 0; i < n; i++)
      if (this.settleable[i]) {
        this.freeAt[i] = this.freeCount;
        this.free[this.freeCount++] = i;
      }
    this.near = this.buildNeighbours();
    this.lanes = this.buildLanes();
    this.laneDays = new Float32Array(this.lanes.count);
    for (let k = 0; k < this.lanes.count; k++)
      this.laneDays[k] = shipDays(this, this.lanes.a[k]!, this.lanes.b[k]!);
    this.laneBacklog = new Float64Array(this.lanes.count);
    this.laneRetry = new Int32Array(this.lanes.count);
    this.laneYear = new Float64Array(this.lanes.count);
    this.transfers = new TransferService(eph, this.days);
    this.blightUntil = new Int32Array(n).fill(NONE);
    this.blockadeUntil = new Int32Array(n).fill(NONE);
    this.blockadeBy = new Int32Array(n).fill(NONE);
    this.baubles = new Baubles(this, this.config.seed);
    this.faiths = new Faiths(n);
    this.guilds = new Guilds(n);
    this.scholars = new Scholars(n);
    this.market = new Market(this);
    this.factions = new Factions(n);
    this.landCradles();
    this.recordYear(0);
  }

  get done(): boolean {
    return this.day >= this.days;
  }

  run(until = this.days, onYear?: (year: number) => void): void {
    while (this.day < until) {
      const y = yearOfDay(this.day);
      this.step();
      if (onYear && yearOfDay(this.day) !== y) onYear(yearOfDay(this.day));
    }
  }

  step(): void {
    const d = this.day;
    for (let e = this.queue.popDue(d); e; e = this.queue.popDue(d)) this.handle(e);
    baubleDay(this);
    marketDay(this);
    if (this.reputation && d % MONTH_DAYS === 0) noteRefusals(this);
    for (let i = d % MONTH_DAYS; i < this.n; i += MONTH_DAYS) {
      this.habitatMonth(i);
      if (this.owner[i]! >= 0) faithMonth(this, i);
      if (this.plagues.active.has(i)) plagueMonth(this, i);
    }
    for (let p = d % MONTH_DAYS; p < this.polities.length; p += MONTH_DAYS)
      if (this.polities[p]!.ended < 0) council(this, this.polities[p]!);
    for (let w = d % MONTH_DAYS; w < this.wars.length; w += MONTH_DAYS) warMonth(this, this.wars[w]!);
    const bands = this.outlaws.list;
    for (let b = d % MONTH_DAYS; b < bands.length; b += MONTH_DAYS) bandMonth(this, bands[b]!);
    for (const f of [...this.liveFleets])
      if (f.siegeSince >= 0 && f.id % MONTH_DAYS === d % MONTH_DAYS) siegeMonth(this, f);
    this.day = d + 1;
    const y = yearOfDay(this.day);
    if (y !== yearOfDay(d) || this.day === this.days) {
      this.newYear();
      this.recordYear(this.day === this.days ? this.config.years : y);
    }
  }

  // ------------------------------------------------------------------ geometry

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

  private buildNeighbours(): Int32Array {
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
    return near;
  }

  private buildLanes(): Lanes {
    const seen = new Set<number>();
    const pairs: [number, number, number][] = [];
    for (let i = 0; i < this.n; i++) {
      if (!this.settleable[i]) continue;
      for (let k = 0; k < HIST.laneDegree; k++) {
        const j = this.near[i * NEIGHBOURS + k]!;
        if (j < 0) break;
        const a = Math.min(i, j);
        const b = Math.max(i, j);
        const key = a * this.n + b;
        if (seen.has(key)) continue;
        seen.add(key);
        pairs.push([a, b, this.dvEstimate(a, b)]);
      }
    }
    return new Lanes(
      this.world.habitats.map((h) => h.elements),
      pairs,
    );
  }

  // ------------------------------------------------------------------ polities

  newPolity(capital: number, parent: number | null, gov?: Government): Polity {
    const r = this.rng;
    const g =
      gov ??
      (parent !== null && r.next() < 0.6
        ? this.polities[parent]!.gov
        : GOVERNMENTS[Math.floor(r.next() * GOVERNMENTS.length)]!);
    const p: Polity = {
      id: this.polities.length,
      name: `${this.names.next()} ${r.pick(GOV[g].nouns)}`,
      gov: g,
      capital,
      founded: this.day,
      parent,
      ended: NONE,
      members: [],
      ruler: NONE,
      heir: NONE,
      seats: [NONE, NONE, NONE, NONE],
      treasury: 0,
      income: 0,
      tax: 0.1,
      driveUntil: 0,
      buildUntil: 0,
      academyUntil: 0,
      reliefUntil: 0,
      crashUntil: 0,
      legitimacy: 0.6,
      goals: [],
      goalTarget: NONE,
      reignRow: NONE,
      mark: { members: 0, colonies: 0, built: 0, purges: 0, pacts: 0, lost: 0 },
      allies: new Set(),
      pacts: new Set(),
      embargo: new Set(),
      deals: new Map(),
      population: 0,
      exposed: NONE,
      navy: 1,
      wars: new Set(),
      truce: new Map(),
      intel: new Map(),
      navyLog: new Float32Array(48),
      navyLogMonth: -1,
      radio: false,
      peaceDay: -1e9,
      maps: new Map(),
      expeditionDay: -1e9,
      quarantineUntil: -1,
      rumourDay: -1e9,
      faith: NONE,
      raidedDay: -1e9,
      raidedBy: NONE,
      slaverDay: -1e9,
      regent: NONE,
      overlord: NONE,
      vassalSince: -1,
      vassals: 0,
      reformDay: -1e9,
      slavery: NONE,
      slaveryDay: -1e9,
      research: NONE,
      researchDue: 0,
      blockadeDay: -1e9,
      sabotageDay: -1e9,
    };
    this.polities.push(p);
    return p;
  }

  /** Change a habitat's owner (−1: abandoned), keeping member lists and the ownership log. */
  setOwner(h: number, polity: number): void {
    const old = this.owner[h]!;
    if (old === polity) return;
    if (old >= 0) {
      const list = this.polities[old]!.members;
      const k = this.memberAt[h]!;
      const last = list.pop()!;
      if (last !== h) {
        list[k] = last;
        this.memberAt[last] = k;
      }
      this.memberAt[h] = NONE;
    }
    this.owner[h] = polity;
    if (polity >= 0) {
      const list = this.polities[polity]!.members;
      this.memberAt[h] = list.length;
      list.push(h);
    }
    this.ownerLog.push(this.day, h, polity);
    if (old >= 0) this.afterLoss(this.polities[old]!, h);
  }

  /** A polity lost a habitat: move its capital, or end it. */
  private afterLoss(p: Polity, h: number): void {
    p.mark.lost++;
    if (!p.members.length) {
      this.endPolity(p);
      return;
    }
    if (p.capital === h) {
      let best = p.members[0]!;
      for (const m of p.members) if (this.pop[m]! > this.pop[best]!) best = m;
      p.capital = best;
      if (p.members.length >= 3)
        this.event("capital", `The ${p.name} moves its capital to ${this.hname(best)}`, [best, h], [p.id]);
    }
  }

  /** Someone loses an office: they keep the ruler's if they still rule another living realm. */
  vacate(x: number): void {
    const rules = this.polities.find((q) => q.ended < 0 && q.ruler === x);
    if (rules) {
      this.people.office[x] = O.ruler;
      this.people.polity[x] = rules.id;
    } else this.people.office[x] = O.none;
  }

  endPolity(p: Polity): void {
    if (p.ended >= 0) return;
    p.ended = this.day;
    captureMaps(this, p);
    // Nothing reads a fallen realm's maps or news again: let them go (they only weigh on keyframes).
    p.maps.clear();
    p.intel.clear();
    for (const q of [...p.allies, ...p.pacts, ...p.embargo]) {
      const o = this.polities[q]!;
      o.allies.delete(p.id);
      o.pacts.delete(p.id);
      o.embargo.delete(p.id);
    }
    if (p.reignRow >= 0) this.closeReign(p, 4);
    // The court goes into exile with no office (a ruler who wears another crown keeps it).
    const ruler = p.ruler;
    p.ruler = NONE;
    for (const x of [ruler, p.heir, ...p.seats]) if (x >= 0) this.vacate(x);
    p.heir = NONE;
    p.seats.fill(NONE);
  }

  closeReign(p: Polity, how: number): void {
    if (p.reignRow < 0) return;
    this.reigns[p.reignRow + 3] = this.day;
    this.reigns[p.reignRow + 4] = how;
    p.reignRow = NONE;
  }

  openReign(p: Polity, person: number): void {
    p.reignRow = this.reigns.length;
    this.reigns.push(p.id, person, this.day, NONE, 0);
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
    const cradles: number[] = [];
    for (let c = 0; c < k; c++) {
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
      // The cradles arrived with working habitats and a head start.
      this.integrity[best] = 0.7;
      this.ag[best] = 0.5 * this.potAg[best]!;
      this.ind[best] = 0.5 * this.potIn[best]!;
      this.culture[best] = 0.5;
      this.wealth[best] = 1;
      this.settle(best, p.id, hs[best]!.capacity * 0.7 * HIST.cradleShare);
      foundCourt(this, p, best);
      cradles.push(best);
      this.event(
        "cradle",
        `${hs[best]!.name} survives the landing and founds the ${p.name}`,
        [best],
        [p.id],
        [p.ruler],
      );
    }
    firstFaiths(this, cradles);
  }

  hname(h: number): string {
    return this.world.habitats[h]!.name;
  }

  private settle(h: number, polity: number, people: number): void {
    const k = this.freeAt[h]!;
    if (k >= 0) {
      const last = this.free[--this.freeCount]!;
      this.free[k] = last;
      this.freeAt[last] = k;
      this.freeAt[h] = NONE;
    }
    const again = this.settledDay[h]! >= 0;
    this.setOwner(h, polity);
    this.pop[h] = people;
    this.loyalty[h] = 0.8;
    this.unrest[h] = 0;
    this.wealth[h] = Math.max(this.wealth[h]!, 0.3);
    if (again) {
      this.counters.resettled++;
      if (this.peak[h]! >= NOTABLE_POP)
        this.event(
          "resettled",
          `${this.hname(h)}, empty since year ${yearOfDay(this.abandonedDay[h]!)}, is settled again by the ${this.polities[polity]!.name}`,
          [h],
          [polity],
        );
      this.abandonedDay[h] = NONE;
      return;
    }
    this.settledDay[h] = this.day;
    this.settledCount++;
    while (this.nextMilestone < MILESTONES.length && this.settledCount >= MILESTONES[this.nextMilestone]!) {
      const m = MILESTONES[this.nextMilestone++]!;
      this.event("milestone", `${m} habitats have been settled`, [h], []);
    }
    const r = this.a[h]! / AU;
    if (r > this.outerRecord + 0.25 && this.day > 0) {
      this.outerRecord = r;
      this.event(
        "milestone",
        `${this.hname(h)} is settled ${r.toFixed(2)} AU from the Sun, the farthest yet`,
        [h],
        [polity],
      );
    } else this.outerRecord = Math.max(this.outerRecord, r);
  }

  /** The last people leave a habitat: it falls empty, back on the frontier. */
  private abandon(h: number, why: string): void {
    const p = this.owner[h]!;
    const name = p >= 0 ? this.polities[p]!.name : "";
    this.counters.abandoned++;
    this.year.abandoned++;
    this.pop[h] = 0;
    this.abandonedDay[h] = this.day;
    this.hardUntil[h] = this.day + Math.round(HIST.shunYears * DAYS_PER_YEAR);
    this.freeAt[h] = this.freeCount;
    this.free[this.freeCount++] = h;
    if (this.peak[h]! >= NOTABLE_POP)
      this.event(
        "abandoned",
        `The last people leave ${this.hname(h)} (${why}); the ${name} loses it to the dark`,
        [h],
        p >= 0 ? [p] : [],
      );
    this.setOwner(h, NONE);
  }

  /** Taint of an empty habitat (0–1): the memory of why it emptied keeps settlers away. */
  taint(h: number): number {
    const d = this.abandonedDay[h]!;
    if (d < 0) return 0;
    return 0.5 ** ((this.day - d) / DAYS_PER_YEAR / HIST.taintHalfLife);
  }

  /** How much a free habitat appeals to settlers from `from`. */
  private appeal(from: number, j: number): number {
    const x = this.dvEstimate(from, j) / HIST.colonyDvScale;
    const t = (1 - this.taint(j)) ** 2;
    return (
      (Math.sqrt(this.capacity[j]!) *
        Math.max(this.integrity[j]!, 0.05) *
        (this.potAg[j]! + this.potIn[j]!) *
        t *
        t) /
      (1 + x * x)
    );
  }

  private sendColony(from: number, drive: number): void {
    const options: [number, number][] = [];
    for (let k = 0; k < NEIGHBOURS; k++) {
      const j = this.near[from * NEIGHBOURS + k]!;
      if (j === NONE) break;
      if (this.owner[j] !== NONE || this.inbound[j] || this.day < this.hardUntil[j]!) continue;
      options.push([j, this.appeal(from, j) * (0.5 + this.rng.next())]);
    }
    // None free nearby: a long voyage to the best free habitat anywhere (only for the driven).
    if (!options.length && drive > 1)
      for (let k = 0; k < this.freeCount; k++) {
        const j = this.free[k]!;
        if (this.inbound[j] || this.day < this.hardUntil[j]!) continue;
        const s = this.appeal(from, j);
        if (!options.length || s > options[0]![1]) options[0] = [j, s];
      }
    if (!options.length) {
      this.counters.noTarget++;
      this.retryDay[from] = this.day + RETRY_DAYS;
      return;
    }
    options.sort((x, y) => y[1] - x[1]);
    const to = options[0]![0];
    const plan = this.plan(from, to, HIST.colonyTimeWeight);
    if (!plan) {
      this.counters.noPlan++;
      this.retryDay[from] = this.day + RETRY_DAYS;
      this.hardUntil[to] = this.day + HARD_DAYS;
      return;
    }
    this.counters.sent++;
    const people = Math.max(
      HIST.colonistMin,
      Math.min(HIST.colonistShare * this.pop[from]!, HIST.colonistMax),
    );
    this.pop[from] = this.pop[from]! - people;
    this.wealth[from] = this.wealth[from]! * 0.6;
    const pol = this.owner[from]!;
    this.polities[pol]!.mark.colonies++;
    this.addVoyage(0, from, to, pol, plan, people);
    // Settlers carry their know-how, tools and savings.
    this.know[to * 3] = this.ag[from]!;
    this.know[to * 3 + 1] = this.ind[from]!;
    this.know[to * 3 + 2] = this.culture[from]!;
    this.inbound[to] = 1;
    this.outbound[from] = this.outbound[from]! + 1;
  }

  private plan(from: number, to: number, timeWeight: number, coarse = false, latestArrival?: number) {
    const spec = this.spec;
    const t0 = performance.now();
    const plan = this.transfers.plan(
      {
        from,
        to,
        earliest: this.day + 1,
        spec,
        mass: spec.dryMass + spec.propellantCapacity,
        propellant: spec.propellantCapacity,
        timeWeight,
        coarse,
        latestArrival,
      },
      this.a[from]!,
      this.a[to]!,
    );
    this.counters.planMs += performance.now() - t0;
    this.counters.plans++;
    return plan;
  }

  private addVoyage(
    kind: number,
    from: number,
    to: number,
    polity: number,
    plan: NonNullable<ReturnType<HistoryEngine["plan"]>>,
    load: number,
  ): void {
    const v = this.voyages;
    const id = this.voyageBase + v.kind.length;
    v.kind.push(kind);
    v.from.push(from);
    v.to.push(to);
    v.polity.push(polity);
    v.dep.push(plan.depDay);
    v.arr.push(plan.arrDay);
    v.r.push(plan.r1[0] / 1000, plan.r1[1] / 1000, plan.r1[2] / 1000);
    v.v.push(...plan.v1);
    v.sail.push(Math.round(255 * Math.min(1, Math.max(0, plan.sailShare))));
    v.load.push(load);
    this.year.launched++;
    this.inFlight++;
    this.queue.push(plan.arrDay, { kind: "arrive", voyage: id });
  }

  private handle(e: EngineEvent): void {
    if (e.kind === "expeditionHome") {
      expeditionHome(this, e.expedition, e.share);
      return;
    }
    const v = this.voyages;
    const k = e.voyage - this.voyageBase;
    this.inFlight--;
    if (v.kind[k] === 2) {
      fleetArrives(this, v.load[k]!);
      return;
    }
    if (v.kind[k] === 3) {
      expeditionArrives(this, v.load[k]!);
      return;
    }
    shipArrives(this, v.from[k]!, v.to[k]!);
    if (v.kind[k] !== 0) return;
    const from = v.from[k]!;
    const to = v.to[k]!;
    const polity = v.polity[k]!;
    const people = v.load[k]!;
    this.outbound[from] = this.outbound[from]! - 1;
    this.inbound[to] = 0;
    if (this.owner[to] !== NONE) {
      this.pop[to] = this.pop[to]! + people;
      return;
    }
    const pol = this.polities[polity]!;
    // The polity that sent them may be gone: the settlers then found their own.
    const gone = pol.ended >= 0;
    if (
      gone ||
      (this.dvEstimate(pol.capital, to) > HIST.independenceDv && this.rng.next() < HIST.independenceChance)
    ) {
      const p = this.newPolity(to, polity);
      this.settle(to, p.id, people);
      this.inherit(to, from);
      foundCourt(this, p, to);
      colonistsFaith(this, to, from);
      this.diplo.push(this.day, DIPLO.independence, polity, p.id);
      this.event(
        "independence",
        gone
          ? `Settlers from ${this.hname(from)} reach ${this.hname(to)} to find the ${pol.name} gone, and found the ${p.name}`
          : `Settlers from ${this.hname(from)} found ${this.hname(to)}, too far for the ${pol.name} to rule, and declare the ${p.name}`,
        [to, from],
        [p.id, polity],
        [p.ruler],
      );
      return;
    }
    this.settle(to, polity, people);
    this.inherit(to, from);
    colonistsFaith(this, to, from);
  }

  /** Settled neighbours of a habitat by Δv (nearest first). */
  neighbours(h: number): number[] {
    const out: number[] = [];
    for (let k = 0; k < NEIGHBOURS; k++) {
      const j = this.near[h * NEIGHBOURS + k]!;
      if (j < 0) break;
      out.push(j);
    }
    return out;
  }

  /**
   * The player's captain enters history: born at a habitat 25–45 years ago, a child of a notable family
   * of the realm that holds it (to whom they owe service). The captain is not among the living the
   * engine ages and kills: their life is the player's.
   */
  createCaptain(home: number): number {
    const r = this.rng;
    const pol = this.owner[home]!;
    const p = pol >= 0 ? this.polities[pol]! : null;
    // A parent: a living member of the realm's court, if there is one.
    let parent = NONE;
    if (p) {
      const court = [p.ruler, ...p.seats, p.heir].filter((x) => x >= 0 && this.people.alive(x));
      const older = court.filter((x) => this.people.age(x, this.day) > 50);
      const pool = older.length ? older : court;
      if (pool.length) parent = pool[Math.floor(r.next() * pool.length)]!;
    }
    const x = this.people.create(this.day, r.range(25, 45), home, pol, parent);
    this.captain = x;
    this.reputation = new Reputation(x);
    this.event(
      "reign",
      `${this.people.name(x)} takes command of a ship at ${this.hname(home)}${p ? `, sworn to the ${p.name}` : ""}`,
      [home],
      p ? [p.id] : [],
      [x],
    );
    return x;
  }

  /** A new realm takes an empty habitat (pirates' confederacies): settle it and found a court. */
  foundAt(h: number, people: number, gov: Government, parent: number): Polity | null {
    if (this.owner[h] !== NONE || !this.settleable[h]) return null;
    const p = this.newPolity(h, parent >= 0 ? parent : null, gov);
    this.settle(h, p.id, people);
    this.integrity[h] = Math.max(this.integrity[h]!, 0.5);
    foundCourt(this, p, h);
    return p;
  }

  /** A new colony starts with part of what its settlers knew at home. */
  private inherit(h: number, from: number): void {
    this.ag[h] = Math.max(this.ag[h]!, 0.5 * Math.min(this.know[h * 3]!, this.potAg[h]!));
    this.ind[h] = Math.max(this.ind[h]!, 0.5 * Math.min(this.know[h * 3 + 1]!, this.potIn[h]!));
    this.culture[h] = Math.max(this.culture[h]!, 0.8 * this.know[h * 3 + 2]!);
    this.wealth[h] = Math.max(this.wealth[h]!, 0.5 * this.wealth[from]!);
  }

  // ------------------------------------------------------------------ the monthly habitat update

  yieldOf(i: number): number {
    return (0.35 * this.ag[i]! + 0.65 * this.ind[i]!) * (0.6 + 0.6 * this.culture[i]!);
  }

  /** Trade factor between two polities. */
  rho(pa: number, pb: number): number {
    if (pa === pb) return HIST.rhoSame;
    const a = this.polities[pa]!;
    const b = this.polities[pb]!;
    let r: number = HIST.rhoNeutral;
    if (a.embargo.has(pb) || b.embargo.has(pa)) r = HIST.rhoEmbargo;
    else if (a.allies.has(pb) || a.pacts.has(pb)) r = HIST.rhoAllied;
    if (a.crashUntil > this.day || b.crashUntil > this.day) r *= 0.5;
    return r;
  }

  private habitatMonth(i: number): void {
    const pol = this.owner[i]!;
    if (pol === NONE) {
      // Empty habitats decay.
      if (this.abandonedDay[i]! >= 0)
        this.integrity[i] = this.integrity[i]! * (1 - 0.01 * (MONTH_DAYS / DAYS_PER_YEAR));
      return;
    }
    const P = HIST;
    const dt = MONTH_DAYS / DAYS_PER_YEAR;
    const r = this.rng;
    const p = this.polities[pol]!;
    const g = GOV[p.gov];
    const day = this.day;
    const Cu = this.culture[i]!;
    const W = this.wealth[i]!;
    const prosp = W / (W + P.wealthRef);
    const fi = this.foodAcc[i]!;
    const ts = this.tradeAcc[i]!;
    this.foodAcc[i] = 0;
    this.tradeAcc[i] = 0;

    // 1. Development.
    const E = P.developRate * (0.4 + Cu) * dt;
    const f = this.ag[i]! / P.foodNeed;
    const hungry = f + fi < 1 ? 1.6 : 1;
    this.ag[i] = this.ag[i]! + E * g.wa * hungry * (this.potAg[i]! - this.ag[i]!);
    // A blight ruins the farms, and may spread to trade partners.
    if (this.blightUntil[i]! > day) {
      this.ag[i] = this.ag[i]! * 0.7;
      const L = this.lanes;
      for (let s = L.start[i]!; s < L.start[i + 1]!; s++) {
        const j = L.other(L.list[s]!, i);
        if (this.owner[j]! >= 0 && this.blightUntil[j]! < day && r.next() < HIST.blightSpread)
          this.blight(j, this.blightUntil[i]!);
      }
    }
    this.ind[i] = this.ind[i]! + E * g.wi * (this.potIn[i]! - this.ind[i]!);
    // 2. Structure: restored by industry and wealth, worn by age, poverty and neglect.
    const build = p.buildUntil > day ? 2 : 1;
    const poor = Math.max(0, 1 - W / 0.5);
    const iso =
      this.settledDay[i]! < day - 20 * DAYS_PER_YEAR
        ? Math.max(0, 1 - this.tradeShare[i]! / P.isolatedShare)
        : 0;
    this.integrity[i] = Math.min(
      1,
      Math.max(
        0,
        this.integrity[i]! +
          dt *
            (P.restoreRate * build * this.ind[i]! * (0.3 + prosp) * (1 - this.integrity[i]!) -
              (P.decayRate +
                P.decayPoor * poor +
                P.decayIsolated * iso +
                P.decaySmall * Math.max(0, 1 - this.pop[i]! / P.viablePop)) *
                this.integrity[i]!),
      ),
    );
    // 3. Food and people.
    const relief = p.reliefUntil > day ? 0.4 : 0;
    const rail = railRelief(this, i, f + Math.min(fi, 0.8) + relief);
    const fEff = Math.min(1.2, f + Math.min(fi, 0.8) + relief + rail);
    const K = this.capacity[i]! * this.integrity[i]! * Math.min(1, fEff);
    let n = this.pop[i]!;
    if (n < K) n += P.growthRate * (0.6 + 0.4 * Cu) * n * (1 - n / K) * dt;
    else {
      const loss = Math.min(n, P.overshootLoss * (n - K) * dt + (K < 1 ? n * 0.5 * dt : 0));
      if (fEff < 1 && n > 0) {
        this.unrest[i] = this.unrest[i]! + (4 * loss) / n;
        aggrieve(this, i, (6 * loss) / n, G.famine);
        this.year.famine += loss;
      }
      n -= loss;
    }
    // Below a critical state, life support fails piece by piece and people flee.
    if (this.integrity[i]! < P.criticalIntegrity) n *= 1 - P.fleeRate * dt;
    this.pop[i] = n;
    if (n > this.peak[i]!) this.peak[i] = n;
    // 4. Wealth, tax and trade profit.
    const y = this.yieldOf(i);
    const taxed = p.tax * (p.crashUntil > day ? 0.5 : 1);
    p.treasury += taxed * n * y * dt;
    const profit = n > 1 ? (P.tradeProfit * ts) / n : 0;
    const share = n * y > 0 ? ts / (n * y * dt) : 0;
    this.tradeShare[i] = this.tradeShare[i]! + 0.1 * (share - this.tradeShare[i]!);
    this.wealth[i] = Math.max(
      0,
      W + dt * (y * P.savingRate * g.wealthBias * (1 - taxed) - P.wealthDecay * W) + profit,
    );
    // 5. Culture.
    const academy = p.academyUntil > day ? 0.25 : 0;
    this.culture[i] = Cu + P.cultureRate * dt * (0.55 * prosp + 0.25 * g.cultureBias + academy - Cu);
    // 6. Unrest and loyalty.
    this.unrest[i] = this.unrest[i]! * (1 - P.unrestDecay * dt) + Math.max(0, p.tax - 0.15) * dt;
    if (p.capital === i) this.loyalty[i] = 1;
    else {
      const dv = this.dvEstimate(p.capital, i);
      const lT =
        0.75 +
        g.loyaltyBias -
        (P.loyaltyPerKms * Math.max(0, dv - P.easyRuleDv)) / 1000 +
        0.3 * (prosp - 0.5) -
        0.6 * this.unrest[i]! -
        1.5 * Math.max(0, p.tax - 0.12) +
        0.3 * (p.legitimacy - 0.5);
      this.loyalty[i] =
        this.loyalty[i]! + P.loyaltyRate * dt * (Math.min(1, Math.max(0, lT)) - this.loyalty[i]!);
    }

    grievanceMonth(this, i, dt, p.tax);

    // 7. Crises.
    if (r.next() < P.hydroChance * dt * (1.5 - Cu)) {
      this.ag[i] = this.ag[i]! * 0.35;
      if (n > 2e5)
        this.event(
          "crisis",
          `The farms of ${this.hname(i)} fail; its ${fmt(n)} people face hunger`,
          [i],
          [pol],
        );
    }
    if (r.next() < P.breachChance * dt * (1 - this.integrity[i]!)) {
      const u = r.next();
      this.integrity[i] = Math.max(0, this.integrity[i]! - 0.1 - 0.3 * u);
      const dead = n * (0.02 + 0.2 * u);
      this.pop[i] = n - dead;
      if (dead > 20000)
        this.event(
          "crisis",
          `${this.hname(i)} is breached; ${fmt(dead)} die as its old structure gives way`,
          [i],
          [pol],
        );
    }
    if (this.pop[i]! < P.abandonPop) {
      this.abandon(i, this.integrity[i]! < 0.1 ? "its structure failed" : "it could not feed them");
      return;
    }

    // 8. Settlement: crowded and rich habitats send colonists.
    const drive = p.driveUntil > day ? 2.5 : 1;
    const crowd = this.pop[i]! / Math.max(K, 1);
    if (
      this.outbound[i] === 0 &&
      day >= this.retryDay[i]! &&
      crowd > P.colonyCrowding &&
      this.wealth[i]! > P.colonyWealth &&
      r.next() < P.colonyRate * drive * Math.min(1, (crowd - P.colonyCrowding) * 3)
    )
      this.sendColony(i, drive);

    // 9. Secession: a disloyal, restless habitat breaks away with its disloyal neighbours.
    if (
      p.capital !== i &&
      this.loyalty[i]! < P.secedeLoyalty &&
      this.unrest[i]! > 0.1 &&
      r.next() < P.secedeChance * dt
    ) {
      this.secede(i);
      return;
    }

    // 10. Trade along the habitat's lanes (none while besieged or quarantined).
    if (this.blockadeUntil[i]! > day) blockadeHolds(this, i);
    if (!cutOff(this, i)) this.trade(i, dt);
    marketMonth(this, i, fi);
  }

  private trade(i: number, dt: number): void {
    const L = this.lanes;
    const t = tOfDay(this.day, this.days);
    const pi = this.owner[i]!;
    for (let s = L.ownStart[i]!; s < L.ownStart[i + 1]!; s++) {
      const k = L.ownList[s]!;
      const j = L.b[k]!;
      const pj = this.owner[j]!;
      if (pj === NONE || cutOff(this, j)) continue;
      const Yi = this.pop[i]! * this.yieldOf(i);
      const Yj = this.pop[j]! * this.yieldOf(j);
      if (Yi <= 0 || Yj <= 0) continue;
      const win = L.window(k, t);
      const x = L.dv[k]! / HIST.tradeDvScale;
      const c = 0.25 + Math.abs(this.ag[i]! - this.ind[i]! - (this.ag[j]! - this.ind[j]!));
      const V =
        (HIST.tradeK *
          (HIST.windowFloor + (1 - HIST.windowFloor) * win) *
          c *
          Math.sqrt(Yi * Yj) *
          this.rho(pi, pj) *
          Math.sqrt(GOV[this.polities[pi]!.gov].trade * GOV[this.polities[pj]!.gov].trade)) /
        (1 + x * x);
      const Vm = V * dt;
      this.tradeAcc[i] = this.tradeAcc[i]! + Vm;
      this.tradeAcc[j] = this.tradeAcc[j]! + Vm;
      const dAg = this.ag[i]! - this.ag[j]!;
      if (dAg > 0) this.foodAcc[j] = this.foodAcc[j]! + (2 * V * dAg) / Yj;
      else this.foodAcc[i] = this.foodAcc[i]! + (-2 * V * dAg) / Yi;
      this.laneYear[k] = this.laneYear[k]! + Vm;
      this.year.trade += Vm;
      if (pi !== pj) {
        const key = Math.min(pi, pj) * 1048576 + Math.max(pi, pj);
        this.contacts.set(key, (this.contacts.get(key) ?? 0) + Vm);
        // Traders bring news, as old as their voyage.
        const asOf = this.day - this.laneDays[k]!;
        hear(this, this.polities[pi]!, this.polities[pj]!, asOf);
        hear(this, this.polities[pj]!, this.polities[pi]!, asOf);
      }
      // The larger cargoes sail as convoys on real transfers when the window is open.
      // Cargo not taken by a convoy goes in small ships: the backlog stays near five months of trade.
      const b = 0.8 * this.laneBacklog[k]! + Vm;
      if (b >= this.convoyCargo && win > 0.6 && this.day >= this.laneRetry[k]!) {
        const [from, to] = this.ag[i]! > this.ag[j]! ? [i, j] : [j, i];
        const plan = this.plan(from, to, HIST.merchantTimeWeight, true);
        if (plan) {
          this.addVoyage(1, from, to, this.owner[from]!, plan, b);
          this.counters.convoys++;
          this.year.convoys++;
          this.laneBacklog[k] = 0;
        } else {
          this.laneBacklog[k] = 0;
          this.laneRetry[k] = this.day + 2 * 365;
        }
      } else this.laneBacklog[k] = b;
    }
  }

  /** A habitat breaks away, with fellow habitats along its lanes that are as disloyal. */
  secede(
    i: number,
    peaceful = false,
    given?: { group: number[]; leader: number; why: string },
  ): Polity | null {
    const old = this.owner[i]!;
    if (old < 0) return null;
    const o = this.polities[old]!;
    const group = given ? given.group.filter((h) => this.owner[h] === old && h !== o.capital) : [i];
    if (!group.length) return null;
    const seen = new Set(group);
    for (let q = 0; q < group.length && group.length < 12 && !given; q++) {
      const h = group[q]!;
      for (let s = this.lanes.start[h]!; s < this.lanes.start[h + 1]!; s++) {
        const j = this.lanes.other(this.lanes.list[s]!, h);
        if (seen.has(j)) continue;
        seen.add(j);
        if (this.owner[j] === old && j !== o.capital && this.loyalty[j]! < 0.35) group.push(j);
      }
    }
    const seat = group.includes(i) ? i : group[0]!;
    const p = this.newPolity(seat, old);
    for (const h of group) {
      this.setOwner(h, p.id);
      this.loyalty[h] = 0.7;
      this.unrest[h] = this.unrest[h]! * 0.5;
    }
    if (given && given.leader >= 0) crown(this, p, given.leader, 0.5);
    else foundCourt(this, p, seat);
    this.diplo.push(this.day, DIPLO.secession, old, p.id);
    if (o.ruler >= 0 && p.ruler >= 0) this.people.remember(o.ruler, p.ruler, "insulted", this.day);
    this.event(
      "secession",
      group.length > 1
        ? `${given ? `Led by ${given.why}, ` : ""}${this.hname(seat)} and ${group.length - 1} more habitats break away from the ${o.name} as the ${p.name}`
        : `${given ? `Led by ${given.why}, ` : ""}${this.hname(seat)} breaks away from the ${o.name} as the ${p.name}`,
      group.slice(0, 8),
      [p.id, old],
      [p.ruler],
    );
    // The realm may fight to keep them.
    if (
      !peaceful &&
      o.ended < 0 &&
      o.ruler >= 0 &&
      !this.people.has(o.ruler, T.merciful) &&
      this.rng.next() < HIST.secessionWar
    )
      declareWar(this, o, p, "secession");
    return p;
  }

  /** A war fleet sails on a real transfer; returns its arrival day, or null if no transfer reaches. */
  sendFleet(from: number, to: number, polity: number, ships: number, fleet: number): number | null {
    this.counters.fleetPlans++;
    const plan = this.plan(from, to, HIST.fleetTimeWeight);
    if (!plan) return null;
    this.addVoyage(2, from, to, polity, plan, fleet);
    return plan.arrDay;
  }

  /** Someone dies (in battle, say): their office falls vacant and successions follow. */
  killPerson(x: number, fate: number): void {
    death(this, x, fate);
  }

  // ------------------------------------------------------------------ yearly

  private posDay = -1;
  private readonly pos: Float64Array;

  /** Habitat positions today (computed at most once a day). */
  positionsToday(): Float64Array {
    if (this.posDay !== this.day) {
      this.eph.positionsAt(tOfDay(this.day, this.days), this.pos);
      this.posDay = this.day;
    }
    return this.pos;
  }

  /** A stricken habitat of a realm under quarantine (it does not trade). */
  quarantined(i: number): boolean {
    const o = this.owner[i]!;
    return o >= 0 && this.polities[o]!.quarantineUntil > this.day && this.plagues.active.has(i);
  }

  /** A blight falls on a habitat's farms until a day. */
  blight(h: number, until: number): void {
    if (this.blightUntil[h]! < this.day) {
      this.counters.blights++;
      this.blightLog.push(this.day, h, until);
    }
    this.blightUntil[h] = Math.max(this.blightUntil[h]!, until);
  }

  /** Days a ship takes between two habitats. */
  shipDaysBetween(i: number, j: number): number {
    return shipDays(this, i, j);
  }

  /** An expedition sails to arrive by a day; returns its arrival day, or null if no transfer does. */
  sendExpedition(from: number, to: number, polity: number, latest: number, id: number): number | null {
    if (latest <= this.day + 5) return null;
    this.counters.expeditionPlans++;
    const plan = this.plan(from, to, HIST.expeditionTimeWeight, true, latest);
    if (!plan) return null;
    this.addVoyage(3, from, to, polity, plan, id);
    return plan.arrDay;
  }

  /** An expedition's haul lands at home on a day. */
  expeditionReturns(day: number, id: number, share: number): void {
    this.queue.push(Math.max(day, this.day + 1), { kind: "expeditionHome", expedition: id, share });
  }

  /** People killed by plague this year. */
  noteDeaths(n: number): void {
    this.year.plagueDeaths += n;
  }

  /** Semi-major axis of a habitat's orbit (m). */
  semiMajor(i: number): number {
    return this.a[i]!;
  }

  /** Realms that trade with a realm (its neighbours in practice), most trade first. */
  neighbourRealms(p: Polity): number[] {
    return partnersOf(this, p.id).map(([q]) => q);
  }

  private newYear(): void {
    baubleYear(this);
    for (const p of this.polities) if (p.ended < 0) faithYear(this, p);
    cults(this);
    guildYear(this);
    outlawYear(this);
    scholarYear(this);
    marketYear(this);
    factionYear(this);
    vassalYear(this);
    collisionYear(this);
    // What realms assume of a navy they have no news of: the system's ships per habitat.
    {
      let ships = 0;
      let held = 0;
      for (const p of this.polities)
        if (p.ended < 0) {
          ships += p.navy;
          held += p.members.length;
        }
      for (const f of this.liveFleets) ships += f.ships;
      if (held > 0) this.navyPerHabitat = ships / held;
    }
    const r = this.rng;
    // A great solar storm: integrity lost falls with the square of the distance from the Sun.
    if (r.next() < HIST.stormChance) {
      const s = Math.exp(Math.log(HIST.stormMin) + r.next() * Math.log(HIST.stormMax / HIST.stormMin));
      this.counters.storms++;
      let hit = 0;
      for (let i = 0; i < this.n; i++) {
        if (this.owner[i] === NONE) continue;
        const x = (AU / this.a[i]!) ** 2;
        const d = Math.min(0.9, s * x * (0.5 + r.next()) * (1.2 - this.culture[i]!));
        this.integrity[i] = this.integrity[i]! * (1 - d);
        this.pop[i] = this.pop[i]! * (1 - 0.3 * d);
        if (d > 0.1) hit++;
        if (d > 0.05) aggrieve(this, i, 2 * d, G.flare);
      }
      if (s > 0.08)
        this.event(
          "storm",
          s > 0.18
            ? `The Great Storm of year ${yearOfDay(this.day)}: the Sun flares for weeks and ${hit} habitats are badly damaged`
            : `A solar storm damages ${hit} habitats`,
          [],
          [],
        );
    }
    peopleYear(this);
    // The convoy threshold adapts so that about CONVOYS_PER_YEAR are recorded.
    const ratio = (this.year.convoys + 1) / (CONVOYS_PER_YEAR + 1);
    this.convoyCargo = Math.max(100, this.convoyCargo * Math.min(3, Math.max(0.7, ratio)));
    this.lastContacts = this.contacts;
    this.contacts = new Map();
  }

  // ------------------------------------------------------------------ records

  event(
    kind: HistoryEventKind,
    text: string,
    habitats: number[],
    polities: number[],
    people: number[] = [],
  ): void {
    this.events.push({ day: this.day, kind, text, habitats, polities, people: people.filter((x) => x >= 0) });
  }

  noteYear(key: "successions" | "coups" | "battles" | "conquests" | "hauls"): void {
    this.year[key]++;
  }

  private recordYear(year: number): void {
    const p = new Uint16Array(this.n);
    let total = 0;
    let settled = 0;
    for (let i = 0; i < this.n; i++) {
      p[i] = encodePop(this.pop[i]!);
      total += this.pop[i]!;
      if (this.owner[i] !== NONE) settled++;
    }
    this.popYears.push(p);
    const lanes = new Uint8Array(this.lanes.count);
    for (let k = 0; k < lanes.length; k++) lanes[k] = encodeLane(this.laneYear[k]!);
    this.laneYear.fill(0);
    this.laneYears.push(lanes);
    this.stats.push({
      year,
      settled,
      everSettled: this.settledCount,
      population: Math.round(total),
      polities: this.polities.filter((x) => x.ended < 0).length,
      launched: this.year.launched,
      inFlight: this.inFlight,
      convoys: this.year.convoys,
      abandoned: this.year.abandoned,
      trade: Math.round(this.year.trade),
      famine: Math.round(this.year.famine),
      people: this.living.length,
      successions: this.year.successions,
      coups: this.year.coups,
      wars: this.wars.filter((w) => w.end < 0).length,
      battles: this.year.battles,
      conquests: this.year.conquests,
      hauls: this.year.hauls,
      plagueDeaths: Math.round(this.year.plagueDeaths),
      sick: this.plagues.active.size,
      mapped: this.baubles ? this.baubles.mappedDay.filter((d) => d >= 0).length : 0,
      merchants: this.market ? this.market.ships.length : 0,
      merchantVoyages: this.market ? this.market.year.voyages : 0,
      merchantFood: this.market ? Math.round(this.market.year.food) : 0,
    });
    if (this.market) this.market.year = { voyages: 0, food: 0, profit: 0, wrecks: 0 };
    this.year = this.blankYear();
  }

  output(): { index: HistoryIndex; bytes: Uint8Array } {
    const B = this.baubles;
    const v = this.voyages;
    const join = (
      rows: Uint8Array[] | Uint16Array[],
      m: number,
      C: typeof Uint8Array | typeof Uint16Array,
    ) => {
      const out = new C(rows.length * m);
      rows.forEach((x, k) => out.set(x, k * m));
      return out;
    };
    const P = this.people;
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
      popYear: join(this.popYears, this.n, Uint16Array) as Uint16Array,
      laneA: Int32Array.from(this.lanes.a),
      laneB: Int32Array.from(this.lanes.b),
      laneYear: join(this.laneYears, this.lanes.count, Uint8Array) as Uint8Array,
      personGiven: Uint16Array.from(P.given),
      personFamily: Uint16Array.from(P.family),
      personBorn: Int32Array.from(P.born),
      personDied: Int32Array.from(P.died),
      personFate: Uint8Array.from(P.fate),
      personPolity: Int32Array.from(P.polity),
      personParent: Int32Array.from(P.parent),
      personSpouse: Int32Array.from(P.spouse),
      personTraits: Int32Array.from(P.traits),
      personSkills: Int32Array.from(P.skills),
      personEpithet: Uint8Array.from(P.epithet),
      reign: Int32Array.from(this.reigns),
      diplo: Int32Array.from(this.diplo),
      battle: Int32Array.from(this.battles),
      radio: Int32Array.from(this.radioLog),
      baubleOpen: Int32Array.from(B.openings),
      baubleConf: join(B.confYears, B.count, Uint8Array) as Uint8Array,
      plague: Int32Array.from(this.plagues.log),
      artifact: Int32Array.from(B.artifactLog),
      mapLog: Int32Array.from(B.mapLog),
      blight: Int32Array.from(this.blightLog),
      faithLog: Int32Array.from(this.faiths.log),
      faithRealm: Int32Array.from(this.faiths.realmLog),
      guildLog: Int32Array.from(this.guilds.log),
      raidLog: Int32Array.from(this.outlaws.log),
      scholarLog: Int32Array.from(this.scholars.log),
      courtLog: Int32Array.from(this.courtLog),
    });
    const wars: WarRecord[] = this.wars.map((w) => ({
      id: w.id,
      name: w.name,
      a: w.a,
      d: w.d,
      sideA: [...w.sideA],
      sideD: [...w.sideD],
      start: w.start,
      end: w.end,
      cause: w.cause,
      outcome: w.outcome,
      battles: w.battles,
      takenA: w.takenA,
      takenD: w.takenD,
      misled: w.misled,
      misledBy: w.misledBy,
    }));
    const polities: PolityRecord[] = this.polities.map((p) => ({
      id: p.id,
      name: p.name,
      gov: p.gov,
      capital: p.capital,
      founded: p.founded,
      parent: p.parent,
      ended: p.ended,
    }));
    const index: HistoryIndex = {
      format: HISTORY_FORMAT,
      seed: this.config.seed,
      count: this.n,
      check: worldCheck(this.world),
      years: this.config.years,
      historyDays: this.days,
      until: this.day,
      ...(this.captain >= 0 ? { captain: this.captain } : {}),
      ...(this.voyageBase > 0 || Object.keys(this.logBase).length
        ? { base: { logs: this.logBase, voyages: this.voyageBase } }
        : {}),
      polities,
      wars,
      baubles: Array.from(B.hab, (h, b) => ({
        habitat: h,
        layers: B.layers[b]!.length,
        openFrac: Math.round(B.openFrac[b]! * 1e5) / 1e5,
        mappedDay: B.mappedDay[b]!,
        expeditions: B.expeditionsTo[b]!,
        mined: B.mined[b]!,
      })),
      artifacts: B.artifacts.map((a) => ({
        id: a.id,
        name: a.name,
        kind: a.kind,
        bauble: a.bauble,
        day: a.day,
        pair: a.pair,
      })),
      strains: this.plagues.strains.map((s) => ({
        id: s.id,
        name: s.name,
        bauble: s.bauble,
        origin: s.origin,
        parent: s.parent,
        day: s.day,
        deaths: Math.round(s.deaths),
        habitats: s.habitats,
        lethality: Math.round(s.lethality * 1e4) / 1e4,
      })),
      faiths: this.faiths.list.map((f) => ({
        id: f.id,
        name: f.name,
        founded: f.founded,
        founder: f.founder,
        parent: f.parent,
        origin: f.origin,
        doctrine: [f.doctrine.baubles, f.doctrine.ai, f.doctrine.slavery, f.doctrine.leaf, f.doctrine.others],
        bauble: f.bauble,
      })),
      guilds: this.guilds.list.map((g) => ({
        id: g.id,
        name: g.name,
        kind: g.kind,
        home: g.home,
        founded: g.founded,
        ended: g.ended,
        company: g.company,
      })),
      bands: this.outlaws.list.map((b) => ({
        id: b.id,
        name: b.name,
        kind: b.kind,
        base: b.base,
        origin: b.origin,
        founded: b.founded,
        ended: b.ended,
        raids: b.raids,
        captives: Math.round(b.captives),
      })),
      academies: this.scholars.academies.map((a) => ({
        id: a.id,
        name: a.name,
        habitat: a.habitat,
        founded: a.founded,
        ended: a.ended,
        burned: a.burned,
      })),
      ais: this.scholars.ais.map((a) => ({
        id: a.id,
        name: a.name,
        bauble: a.bauble,
        habitat: a.habitat,
        found: a.found,
        woke: a.woke,
        ended: a.ended,
        state: a.state,
        goal: a.goal,
        temper: a.temper,
        cult: a.cult,
      })),
      factions: this.factions.list.map((f) => ({
        id: f.id,
        name: f.name,
        polity: f.polity,
        seat: f.seat,
        cause: f.cause,
        founded: f.founded,
        ended: f.ended,
        outcome: f.outcome,
        peak: f.peak,
        sponsor: f.sponsor,
        leader: f.leader,
        became: f.became,
      })),
      events: this.events,
      stats: this.stats,
      sections,
      run: { seconds: (Date.now() - this.started) / 1000, lambert: this.transfers.solved },
    };
    return { index, bytes };
  }
}

export const fmt = (n: number): string =>
  n >= 1e9
    ? `${(n / 1e9).toFixed(1)} billion`
    : n >= 1e6
      ? `${(n / 1e6).toFixed(1)} million`
      : n >= 1e4
        ? `${Math.round(n / 1000)} thousand`
        : String(Math.round(n));
