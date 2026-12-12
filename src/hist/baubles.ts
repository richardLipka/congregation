import { Rng } from "../sim/rng";
import { DAYS_PER_YEAR } from "./calendar";
import { NONE, type HistoryEngine, type Polity } from "./engine";
import { HIST } from "./params";
import { S, T } from "./people";
import { seedPlague } from "./plague";
import { interceptHaul } from "./outlaws";
import { findCore, guarded } from "./scholars";

/**
 * Baubles (history-engine-design.md §8–9, milestone 6).
 *
 * - Each bauble's field opens on a hidden schedule: 2–4 cycles (30 days to 40 years) whose sum must pass
 *   a threshold. Periods drift, phases sometimes stutter, and a rare waking scrambles them.
 * - Realms with a habitat near a bauble watch it. Each opening they see goes into their pattern map,
 *   from which they guess the bauble's period (the candidate that best explains the openings seen, and
 *   is not contradicted by openings that failed to come) and a confidence. Maps are shared with allies,
 *   stolen by spymasters and captured with a fallen realm.
 * - A confident realm sends expeditions on real transfers to arrive before a predicted opening. They
 *   mine while the field is open and leave at the predicted close; a field that closes early may trap
 *   them. Layers of deposits give wealth and industry, rare finds (named artifacts with lasting effects)
 *   and dangers: plague carried home, blights, eruptions.
 */

const YEAR = DAYS_PER_YEAR;
const TAU = 2 * Math.PI;
const MAX_CYCLES = 4;
/** Openings kept in a pattern map. */
const MAP_OPENINGS = 24;

export const FIND_KINDS = [
  "exotic material",
  "ghost tech",
  "forgotten technology",
  "exotic weapon",
  "cloaking",
  "glass wheat",
  "long leaf",
  "dream resin",
  "bones",
  "chart",
] as const;
export type FindKind = (typeof FIND_KINDS)[number];
/** Relative odds of a rare find's kind. */
const FIND_WEIGHT = [0, 3, 2, 1, 1, 2, 1.5, 1.5, 1, 2];

const NOUNS: Record<FindKind, string[]> = {
  "exotic material": ["Lattice Crystal"],
  "ghost tech": ["Weather Heart", "Mend-Engine", "Singing Lens", "Quiet Loom", "Ember Clock", "Glass Choir"],
  "forgotten technology": ["Sealed Library", "Drowned Schematics", "Ninefold Inscription", "Pale Codex"],
  "exotic weapon": ["Spine Lance", "Gravity Sling", "Hollow Bell", "Red Needle"],
  cloaking: ["Veil Cloth", "Shadow Hull", "Grey Mantle"],
  "glass wheat": ["Glass Wheat"],
  "long leaf": ["Long Leaf"],
  "dream resin": ["Dream Resin"],
  bones: ["Matched Bones", "Twin Knuckles", "Paired Ribs"],
  chart: ["Old Chart", "Ledger of Openings", "Watcher's Log"],
};

/** A layer of deposits in a bauble. */
interface Layer {
  /** Wealth per mined day (as a share of a year's income of the realm), and days until it is worked out. */
  rich: number;
  depth: number;
  /** Chances per mined day of a rare find, of plague, of blight, of an eruption. */
  find: number;
  plague: number;
  blight: number;
  eruption: number;
}

/** What a realm has seen of a bauble: its pattern map and the guess made from it. */
export interface PatternMap {
  /** Day it began watching, and the starts of the openings seen (latest last). */
  since: number;
  starts: number[];
  meanLen: number;
  /** Guessed period (days, 0: none yet), tolerance and confidence (0–1). */
  period: number;
  tol: number;
  conf: number;
  /** No expedition before this day (one is out, or none could be planned). */
  busyUntil: number;
}

export interface Expedition {
  id: number;
  polity: number;
  bauble: number;
  from: number;
  arr: number;
  /** Predicted opening: start and the day the crew leaves. */
  predStart: number;
  leave: number;
  ships: number;
  mined: number;
  /** Haul: the sum of the richness of the days mined. */
  gain: number;
  infected: boolean;
  blight: boolean;
  state: "flying" | "waiting" | "mining" | "trapped" | "done";
}

export interface Artifact {
  id: number;
  name: string;
  kind: FindKind;
  bauble: number;
  day: number;
  /** Polity holding it, and the habitat it is kept at. */
  holder: number;
  habitat: number;
  /** Bones: the other bone of the pair. Forgotten technology: the day scholars decode it. */
  pair: number;
  decoded: number;
}

/** Hidden state of every bauble, and the expeditions and finds of the history. */
export class Baubles {
  /** Habitat index of each bauble, and the bauble of each habitat (−1: none). */
  readonly hab: Int32Array;
  readonly of: Int32Array;
  readonly count: number;
  private readonly cycles: Uint8Array;
  private readonly period: Float64Array;
  private readonly phase: Float64Array;
  private readonly weight: Float64Array;
  private readonly drift: Float64Array;
  readonly theta: Float64Array;
  readonly openFrac: Float64Array;
  /** Day the field opened (−1: closed). */
  readonly openSince: Int32Array;
  readonly layers: Layer[][];
  /** Days mined from each bauble, and the habitats near enough to watch it. */
  readonly mined: Float64Array;
  readonly near: number[][];
  /** Openings: bauble, start, end. */
  readonly openings: number[] = [];
  readonly expeditions: Expedition[] = [];
  readonly onStation = new Set<Expedition>();
  readonly artifacts: Artifact[] = [];
  /** Artifact holders over time: day, artifact, polity. */
  readonly artifactLog: number[] = [];
  /** Pattern maps changing hands: day, kind (MAP_LOG), from polity (−1), to polity, bauble. */
  readonly mapLog: number[] = [];
  /** Best confidence of any living realm's map of each bauble, per year (×250). */
  readonly confYears: Uint8Array[] = [];
  /** Day each bauble was first mapped (confidence ≥ HIST.mappedConf), −1: not yet. */
  readonly mappedDay: Int32Array;
  readonly expeditionsTo: Int32Array;
  /** Edges of each realm from the artifacts it holds (refreshed when they change hands). */
  readonly edgeOf = new Map<number, Edge>();

  constructor(e: HistoryEngine, seed: number) {
    const habs: number[] = [];
    for (let i = 0; i < e.n; i++) if (e.world.habitats[i]!.type === "bauble") habs.push(i);
    const nb = habs.length;
    this.count = nb;
    this.hab = Int32Array.from(habs);
    this.of = new Int32Array(e.n).fill(NONE);
    habs.forEach((h, b) => (this.of[h] = b));
    this.cycles = new Uint8Array(nb);
    this.period = new Float64Array(nb * MAX_CYCLES);
    this.phase = new Float64Array(nb * MAX_CYCLES);
    this.weight = new Float64Array(nb * MAX_CYCLES);
    this.drift = new Float64Array(nb * MAX_CYCLES);
    this.theta = new Float64Array(nb);
    this.openFrac = new Float64Array(nb);
    this.openSince = new Int32Array(nb).fill(NONE);
    this.mined = new Float64Array(nb);
    this.mappedDay = new Int32Array(nb).fill(NONE);
    this.expeditionsTo = new Int32Array(nb);
    this.layers = [];
    this.near = [];
    const r = new Rng((seed * 0x9e3779b1) ^ 0xba0b1e);
    for (let b = 0; b < nb; b++) {
      const k = r.int(2, MAX_CYCLES);
      this.cycles[b] = k;
      for (let c = 0; c < k; c++) {
        const j = b * MAX_CYCLES + c;
        this.period[j] = r.logRange(30, 40 * YEAR);
        this.phase[j] = r.range(0, TAU);
        // One cycle usually dominates; sometimes none does, and the bauble is hard to read.
        this.weight[j] = c === 0 ? 1 : r.range(0.15, 0.9);
        this.drift[j] = r.range(-0.04, 0.04);
      }
      this.calibrate(b, r);
      const nl = r.int(1, 4);
      const ls: Layer[] = [];
      for (let l = 0; l < nl; l++)
        ls.push({
          rich: r.logRange(0.005, 0.05) * (1 + 0.6 * l),
          depth: r.logRange(60, 900),
          find: r.logRange(0.002, 0.02) * (1 + l),
          plague: r.next() < 0.35 ? r.logRange(0.002, 0.03) : 0,
          blight: r.next() < 0.2 ? r.logRange(0.001, 0.01) : 0,
          eruption: r.next() < 0.3 ? r.logRange(0.0005, 0.005) : 0,
        });
      this.layers.push(ls);
      const near: number[] = [];
      const h = habs[b]!;
      for (let i = 0; i < e.n; i++) if (e.settleable[i] && e.dvEstimate(i, h) < HIST.watchDv) near.push(i);
      this.near.push(near);
    }
  }

  /** Openness of a bauble's field on a day. */
  openness(b: number, day: number): number {
    let s = 0;
    const k = this.cycles[b]!;
    for (let c = 0; c < k; c++) {
      const j = b * MAX_CYCLES + c;
      const P = this.period[j]! * (1 + (this.drift[j]! * day) / (100 * YEAR));
      s += this.weight[j]! * Math.cos((TAU * day) / P + this.phase[j]!);
    }
    return s;
  }

  /** Threshold for a chosen share of open days (from a log-uniform 0.2–5 %; a few hardly ever open). */
  private calibrate(b: number, r: Rng): void {
    const frac = r.next() < 0.05 ? r.logRange(0.0002, 0.002) : r.logRange(0.002, 0.05);
    const samples = new Float64Array(3000);
    for (let k = 0; k < samples.length; k++) samples[k] = this.openness(b, r.range(-200 * YEAR, 800 * YEAR));
    samples.sort();
    this.theta[b] = samples[Math.min(samples.length - 1, Math.floor((1 - frac) * samples.length))]!;
    this.openFrac[b] = frac;
  }

  isOpen(b: number): boolean {
    return this.openSince[b]! >= 0;
  }

  /** A waking: the field flares and its schedule changes. */
  scramble(b: number, r: Rng): void {
    for (let c = 0; c < this.cycles[b]!; c++) {
      const j = b * MAX_CYCLES + c;
      this.phase[j] = r.range(0, TAU);
      this.period[j] = this.period[j]! * r.range(0.7, 1.4);
    }
  }

  /** Openings of a bauble long before the Occupation (for old charts). */
  ancientStarts(b: number, from: number, to: number): number[] {
    const out: number[] = [];
    let open = false;
    for (let d = from; d < to; d++) {
      const o = this.openness(b, d) > this.theta[b]!;
      if (o && !open) out.push(d);
      open = o;
    }
    return out.slice(-MAP_OPENINGS);
  }
}

/** Kinds in the map log. */
export const MAP_LOG = [
  "began watching",
  "shared",
  "stolen",
  "captured",
  "found in a chart",
  "bought by a guild",
  "bought from an academy",
] as const;

// ------------------------------------------------------------------ daily

/** Every day: fields open and close, watchers record it, crews on station mine or wait. */
export function baubleDay(e: HistoryEngine): void {
  const B = e.baubles;
  const day = e.day;
  for (let b = 0; b < B.count; b++) {
    // Stutters: rarely a phase jumps.
    const open = B.openness(b, day) > B.theta[b]!;
    if (open && B.openSince[b]! < 0) B.openSince[b] = day;
    else if (!open && B.openSince[b]! >= 0) {
      const start = B.openSince[b]!;
      B.openSince[b] = NONE;
      B.openings.push(b, start, day);
      closed(e, b, start, day);
    }
  }
  for (const x of [...B.onStation]) station(e, x);
}

/** A field closed: everyone watching records the opening. */
function closed(e: HistoryEngine, b: number, start: number, end: number): void {
  const B = e.baubles;
  const seen = new Set<number>();
  // Watching takes an observatory: a habitat near enough, with the learning to keep one.
  for (const h of B.near[b]!) {
    const o = e.owner[h]!;
    if (o >= 0 && e.culture[h]! >= HIST.watchCulture) seen.add(o);
  }
  const fits = new Map<string, Fit>();
  for (const o of seen) {
    const p = e.polities[o]!;
    if (p.ended >= 0) continue;
    let m = p.maps.get(b);
    if (!m) {
      m = { since: start, starts: [], meanLen: 0, period: 0, tol: 0, conf: 0, busyUntil: 0 };
      p.maps.set(b, m);
      B.mapLog.push(e.day, 0, NONE, o, b);
    }
    m.meanLen = m.starts.length ? 0.8 * m.meanLen + 0.2 * (end - start) : end - start;
    m.starts.push(start);
    if (m.starts.length > MAP_OPENINGS) m.starts.shift();
    guess(m, e.day, fits);
  }
  // Trapped crews may be found alive at a later opening.
  for (const x of B.expeditions)
    if (x.state === "trapped" && x.bauble === b && e.rng.next() < 0.25) {
      x.state = "done";
      const p = e.polities[x.polity]!;
      e.event(
        "bauble",
        `A crew of the ${p.name} trapped in ${e.hname(B.hab[b]!)} ${Math.round((start - x.leave) / YEAR) || "less than a"} year${Math.round((start - x.leave) / YEAR) === 1 ? "" : "s"} ago walks out alive`,
        [B.hab[b]!],
        [p.id],
        [],
      );
    }
}

/** The period that best explains the openings seen (and is not contradicted by missing ones). */
export function guess(m: PatternMap, day: number, cache?: Map<string, Fit>): void {
  const s = m.starts;
  if (s.length < 2) {
    m.period = 0;
    m.conf = 0;
    return;
  }
  // Realms watching the same bauble often hold the same openings: fit each list once.
  let f: Fit | undefined;
  if (cache) {
    const key = s.join(",");
    f = cache.get(key);
    if (!f) cache.set(key, (f = fit(s)));
  } else f = fit(s);
  m.period = f.best;
  m.tol = Math.max(4, 0.04 * f.best);
  // Trust grows with the openings explained and with the years of watching (drift and stutters show
  // only over time).
  const years = (day - m.since) / YEAR;
  m.conf = Math.max(
    0,
    Math.min(1, (f.hits / f.exp) * (1 - Math.exp(-f.hits / 3)) * (1 - Math.exp(-years / HIST.mapYears))),
  );
}

/** The best period for a list of opening starts, the openings it explains, and those it should. */
interface Fit {
  best: number;
  hits: number;
  exp: number;
}

function fit(s: number[]): Fit {
  const n = s.length;
  const last = s[n - 1]!;
  const cands: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    const d = last - s[i]!;
    for (let k = 1; k <= 3; k++) if (d / k >= 20) cands.push(d / k);
  }
  let best = 0;
  let bestScore = -Infinity;
  let bestHits = 0;
  let bestExp = 1;
  for (const P of cands) {
    const tol = Math.max(4, 0.04 * P);
    let hits = 0;
    for (let i = 0; i < n - 1; i++) {
      const x = (last - s[i]!) / P;
      if (Math.abs(x - Math.round(x)) * P <= tol) hits++;
    }
    // A period predicts openings that should have come (misses if they did not), and no others
    // (openings it cannot explain count against it).
    const expected = Math.max(1, Math.round((last - s[0]!) / P));
    const misses = Math.max(0, expected - hits);
    const unexplained = n - 1 - hits;
    const score = hits - 0.7 * misses - 0.7 * unexplained;
    if (score > bestScore) {
      bestScore = score;
      best = P;
      bestHits = hits;
      bestExp = Math.max(expected, hits) + unexplained;
    }
  }
  return { best, hits: bestHits, exp: bestExp };
}

/** Next predicted opening after a day (start), or −1. */
export function predictNext(m: PatternMap, day: number): number {
  if (m.period <= 0) return NONE;
  const last = m.starts[m.starts.length - 1]!;
  const k = Math.max(1, Math.ceil((day - last) / m.period));
  return last + k * m.period;
}

/** Union of two pattern maps (sharing, theft, capture). */
function merge(into: PatternMap, from: PatternMap): void {
  const all = [...into.starts, ...from.starts].sort((a, b) => a - b);
  const out: number[] = [];
  for (const x of all) if (!out.length || x - out[out.length - 1]! > 3) out.push(x);
  into.starts = out.slice(-MAP_OPENINGS);
  into.since = Math.min(into.since, from.since);
  into.meanLen = into.meanLen || from.meanLen;
  guess(into, Math.max(into.starts[into.starts.length - 1] ?? 0, 0));
}

function copyMap(e: HistoryEngine, to: Polity, b: number, from: PatternMap, kind: number, src: number): void {
  const mine = to.maps.get(b);
  if (mine) merge(mine, from);
  else to.maps.set(b, { ...from, starts: [...from.starts], busyUntil: 0 });
  e.baubles.mapLog.push(e.day, kind, src, to.id, b);
}

// ------------------------------------------------------------------ expeditions

/** Council option: send an expedition to the bauble the realm reads best. */
export function expeditionOptions(
  e: HistoryEngine,
  p: Polity,
  opts: { u: number; run: () => void }[],
  has: (t: number) => number,
  income: number,
): void {
  if (p.maps.size === 0 || p.members.length === 0 || p.treasury < HIST.expeditionCost * income) return;
  // A faith that holds the baubles sacred forbids mining them.
  if (e.faiths.is(p.faith, "baubles", 1)) return;
  const day = e.day;
  if (day - p.expeditionDay < HIST.expeditionGap) return;
  let best = NONE;
  let bestV = 0;
  let next = NONE;
  for (const [b, m] of p.maps) {
    if (m.conf < HIST.expeditionConf || m.busyUntil > day) continue;
    const ns = predictNext(m, day + 30);
    if (ns < 0 || ns > day + 600) continue;
    const layer = currentLayer(e, b);
    if (!layer) continue;
    const v = m.conf * layer.rich * Math.min(60, m.meanLen + 1);
    if (v > bestV) {
      bestV = v;
      best = b;
      next = ns;
    }
  }
  if (best < 0) return;
  const b = best;
  const ns = next;
  opts.push({
    u:
      -0.5 +
      8 * bestV +
      0.25 * has(T.greedy) +
      0.15 * has(T.ambitious) +
      0.15 * has(T.bold) -
      0.2 * has(T.cautious),
    run: () => sendExpedition(e, p, b, ns, income),
  });
}

function currentLayer(e: HistoryEngine, b: number): Layer | null {
  let left = e.baubles.mined[b]!;
  for (const l of e.baubles.layers[b]!) {
    if (left < l.depth) return l;
    left -= l.depth;
  }
  return null;
}

function sendExpedition(e: HistoryEngine, p: Polity, b: number, predStart: number, income: number): void {
  const B = e.baubles;
  p.expeditionDay = e.day;
  const m = p.maps.get(b)!;
  const h = B.hab[b]!;
  let from = p.capital;
  let near = Infinity;
  for (const x of p.members) {
    const dv = e.dvEstimate(x, h);
    if (dv < near) {
      near = dv;
      from = x;
    }
  }
  // Arrive before the predicted opening; the crew leaves when it should close. Plan only when a voyage
  // could just make it: too early, wait; too late, try for the opening after.
  const latest = Math.floor(predStart - m.tol);
  // A Hohmann flight time; the search tries 0.75–1.65 of it, departing within months.
  const hoh = e.shipDaysBetween(from, h) / 0.6;
  if (latest - e.day > 1.65 * hoh + 120) {
    m.busyUntil = Math.round(latest - 1.65 * hoh - 90);
    return;
  }
  if (latest - e.day < 0.8 * hoh) {
    m.busyUntil = Math.round(predStart + m.tol + m.meanLen);
    return;
  }
  const arr = e.sendExpedition(from, h, p.id, latest, B.expeditions.length);
  if (arr === null) {
    m.busyUntil = Math.round(predStart + m.tol + m.meanLen);
    return;
  }
  p.treasury -= HIST.expeditionCost * income;
  const leave = Math.round(predStart + m.tol + Math.max(5, m.meanLen));
  m.busyUntil = leave + 30;
  B.expeditionsTo[b]!++;
  B.expeditions.push({
    id: B.expeditions.length,
    polity: p.id,
    bauble: b,
    from,
    arr,
    predStart,
    leave,
    ships: 3,
    mined: 0,
    gain: 0,
    infected: false,
    blight: false,
    state: "flying",
  });
}

/** An expedition reaches its bauble. */
export function expeditionArrives(e: HistoryEngine, id: number): void {
  const x = e.baubles.expeditions[id]!;
  // A woken mind guards its bauble: the expedition is never heard from again.
  if (guarded(e, x.bauble)) {
    x.state = "done";
    e.counters.guarded++;
    return;
  }
  x.state = "waiting";
  e.baubles.onStation.add(x);
}

/** A day on station: mine while open, face its dangers, leave on schedule (or be trapped). */
function station(e: HistoryEngine, x: Expedition): void {
  const B = e.baubles;
  const b = x.bauble;
  const open = B.isOpen(b);
  const r = e.rng;
  if (open) {
    x.state = "mining";
    const layer = currentLayer(e, b);
    if (layer) {
      x.mined++;
      x.gain += layer.rich;
      B.mined[b]!++;
      if (r.next() < layer.plague) x.infected = true;
      if (r.next() < layer.blight) x.blight = true;
      if (r.next() < layer.find) find(e, x);
      if (r.next() < layer.eruption) {
        x.state = "done";
        B.onStation.delete(x);
        e.counters.eruptions++;
        e.event(
          "bauble",
          `${e.hname(B.hab[b]!)} erupts and destroys an expedition of the ${e.polities[x.polity]!.name}`,
          [B.hab[b]!],
          [x.polity],
          [],
        );
        return;
      }
    }
  } else if (x.state === "mining") {
    // The field closed on them before they meant to leave.
    if (e.day < x.leave && r.next() < HIST.trapChance) {
      x.state = "trapped";
      B.onStation.delete(x);
      e.counters.trapped++;
      if (x.mined > 0) goHome(e, x, 0.3);
      return;
    }
    goHome(e, x, 1);
    return;
  }
  if (e.day >= x.leave + (x.state === "waiting" ? 20 : 0)) goHome(e, x, 1);
}

/** The expedition sails home; its haul is landed on arrival (the voyage home is not recorded). */
function goHome(e: HistoryEngine, x: Expedition, share: number): void {
  const B = e.baubles;
  B.onStation.delete(x);
  if (x.state !== "trapped") x.state = "done";
  e.expeditionReturns(Math.round(e.day + e.shipDaysBetween(B.hab[x.bauble]!, x.from)), x.id, share);
}

/** The haul is landed: wealth, industry from exotic materials, and whatever it brought along. */
export function expeditionHome(e: HistoryEngine, id: number, share: number): void {
  const x = e.baubles.expeditions[id]!;
  const p = e.polities[x.polity]!;
  const h = x.from;
  if (x.mined <= 0) {
    e.counters.wasted++;
    return;
  }
  share = interceptHaul(e, x.bauble, h, p.id, share);
  if (e.rng.next() < HIST.coreChance) findCore(e, x.bauble, h, p.id, false);
  e.counters.hauls++;
  const gain = share * x.gain;
  if (p.ended < 0) p.treasury += gain * Math.max(p.income, 1e-6) * 12;
  if (e.owner[h]! >= 0) {
    e.wealth[h] = e.wealth[h]! + 4 * gain;
    // Exotic materials: better ships and machines.
    e.potIn[h] = Math.min(1, e.potIn[h]! + 0.2 * gain);
    if (x.infected) seedPlague(e, h, x.bauble);
    if (x.blight) {
      e.blight(h, e.day + Math.round(e.rng.range(1, 4) * YEAR));
      e.event(
        "blight",
        `Miners of the ${p.name} bring a blight home from ${e.hname(e.baubles.hab[x.bauble]!)}: the farms of ${e.hname(h)} wither`,
        [h, e.baubles.hab[x.bauble]!],
        [p.id],
        [],
      );
    }
  }
  e.noteYear("hauls");
}

// ------------------------------------------------------------------ finds

function find(e: HistoryEngine, x: Expedition): void {
  const B = e.baubles;
  const r = e.rng;
  let total = 0;
  for (const w of FIND_WEIGHT) total += w;
  let u = r.next() * total;
  let k = 1;
  for (; k < FIND_KINDS.length - 1; k++) {
    u -= FIND_WEIGHT[k]!;
    if (u < 0) break;
  }
  const kind = FIND_KINDS[k]!;
  const p = e.polities[x.polity]!;
  const nouns = NOUNS[kind];
  const noun = nouns[Math.floor(r.next() * nouns.length)]!;
  const where = e.hname(B.hab[x.bauble]!);
  const name = nouns.length > 1 ? `the ${noun} of ${where}` : `${noun.toLowerCase()} from ${where}`;
  const a: Artifact = {
    id: B.artifacts.length,
    name,
    kind,
    bauble: x.bauble,
    day: e.day,
    holder: p.id,
    habitat: p.capital,
    pair: NONE,
    decoded: kind === "forgotten technology" ? e.day + Math.round(r.range(5, 25) * YEAR) : NONE,
  };
  B.artifacts.push(a);
  B.artifactLog.push(e.day, a.id, p.id);
  e.counters.finds++;
  if (kind === "bones") {
    // The bones come as a pair: one stays, the other goes to the closest ally, linking the two courts.
    const twin: Artifact = { ...a, id: B.artifacts.length, pair: a.id };
    a.pair = twin.id;
    const ally = [...p.allies][0];
    if (ally !== undefined) {
      twin.holder = ally;
      twin.habitat = e.polities[ally]!.capital;
    }
    B.artifacts.push(twin);
    B.artifactLog.push(e.day, twin.id, twin.holder);
  }
  if (kind === "chart") {
    // An old record of another bauble's openings.
    const other = Math.floor(r.next() * B.count);
    const starts = B.ancientStarts(other, -150 * YEAR, -100 * YEAR);
    if (starts.length >= 2) {
      const m: PatternMap = {
        since: starts[0]!,
        starts,
        meanLen: 5,
        period: 0,
        tol: 0,
        conf: 0,
        busyUntil: 0,
      };
      guess(m, e.day);
      copyMap(e, p, other, m, 4, NONE);
    }
  }
  if (kind === "exotic weapon")
    // Scandal: neighbours fear and resent the holder.
    for (const q of e.neighbourRealms(p).slice(0, 6)) {
      const o = e.polities[q]!;
      if (o.ruler >= 0 && p.ruler >= 0) e.people.remember(o.ruler, p.ruler, "insulted", e.day);
    }
  refreshEdges(e);
  if (kind !== "exotic material")
    e.event(
      "find",
      `An expedition of the ${p.name} brings back ${name}`,
      [B.hab[x.bauble]!, x.from],
      [p.id],
      [p.ruler],
    );
}

/** Artifacts held by a realm. */
export function artifactsOf(e: HistoryEngine, p: number): Artifact[] {
  return e.baubles.artifacts.filter((a) => a.holder === p);
}

interface Edge {
  war: number;
  cloak: boolean;
  longLife: boolean;
}
const NO_EDGE: Edge = { war: 1, cloak: false, longLife: false };

/** A realm's edge from what it holds: tech for war, cloaking, long life. */
export function edges(e: HistoryEngine, p: number): Edge {
  return e.baubles.edgeOf.get(p) ?? NO_EDGE;
}

/** Recompute the edges after artifacts change hands. */
function refreshEdges(e: HistoryEngine): void {
  const m = e.baubles.edgeOf;
  m.clear();
  for (const a of e.baubles.artifacts) {
    if (a.holder < 0) continue;
    let x = m.get(a.holder);
    if (!x) m.set(a.holder, (x = { war: 1, cloak: false, longLife: false }));
    if (a.kind === "exotic weapon") x.war *= 1.5;
    else if (a.kind === "ghost tech") x.war *= 1.1;
    else if (a.kind === "cloaking") x.cloak = true;
    else if (a.kind === "long leaf") x.longLife = true;
  }
}

// ------------------------------------------------------------------ yearly

/**
 * Yearly: artifacts follow the habitat they are kept at (captured with it); maps pass to allies, to
 * thieves and to conquerors; deciphered technology raises culture; a bauble may wake; the best map of
 * each bauble is recorded.
 */
export function baubleYear(e: HistoryEngine): void {
  const B = e.baubles;
  const r = e.rng;
  const day = e.day;
  for (const a of B.artifacts) {
    const o = e.owner[a.habitat]!;
    if (o !== a.holder && o >= 0) {
      a.holder = o;
      B.artifactLog.push(day, a.id, o);
    } else if (o < 0 && a.holder >= 0) {
      // The habitat was emptied: the artifact is lost, or carried off by its realm.
      const p = e.polities[a.holder]!;
      if (p.ended < 0 && p.capital >= 0 && r.next() < 0.6) a.habitat = p.capital;
      else {
        a.holder = NONE;
        B.artifactLog.push(day, a.id, NONE);
      }
    }
    const holder = a.holder >= 0 ? e.polities[a.holder]! : null;
    if (!holder || holder.ended >= 0) continue;
    if (a.kind === "forgotten technology" && a.decoded >= 0 && day >= a.decoded && day - a.decoded < YEAR) {
      e.culture[holder.capital] = Math.min(1, e.culture[holder.capital]! + 0.15);
      e.event("find", `Scholars of the ${holder.name} decipher ${a.name}`, [holder.capital], [holder.id], []);
    }
    if (a.kind === "glass wheat" || a.kind === "dream resin")
      for (const h of holder.members.slice(0, 20)) {
        if (a.kind === "glass wheat") e.potAg[h] = Math.min(1, e.potAg[h]! + 0.01);
        else e.unrest[h] = Math.max(0, e.unrest[h]! - 0.02);
      }
  }
  for (const p of e.polities) {
    if (p.ended >= 0 || p.ruler < 0) continue;
    // Allies now and then share a good map (one at a time: maps are secrets, and worth a lot).
    for (const q of p.allies) {
      const o = e.polities[q]!;
      if (o.ended >= 0 || r.next() > HIST.mapShare || e.people.has(p.ruler, T.greedy)) continue;
      for (const [b, m] of p.maps)
        if (m.conf >= HIST.expeditionConf && (o.maps.get(b)?.conf ?? -1) < m.conf - 0.2) {
          copyMap(e, o, b, m, 1, p.id);
          break;
        }
    }
    // Spymasters steal them.
    const spy = p.seats[2]!;
    if (spy >= 0 && e.people.alive(spy) && r.next() < e.people.skill(spy, S.intrigue) / 80) {
      const targets = e.neighbourRealms(p).filter((q) => e.polities[q]!.ended < 0);
      const q = targets.length ? e.polities[targets[Math.floor(r.next() * targets.length)]!]! : null;
      if (q && q.maps.size) {
        let bestB = NONE;
        let bestC = 0;
        for (const [b, m] of q.maps)
          if (m.conf > bestC && (p.maps.get(b)?.conf ?? 0) < m.conf) {
            bestC = m.conf;
            bestB = b;
          }
        if (bestB >= 0) copyMap(e, p, bestB, q.maps.get(bestB)!, 2, q.id);
      }
    }
  }
  refreshEdges(e);
  // Wakings.
  for (let b = 0; b < B.count; b++)
    if (r.next() < HIST.wakeChance) {
      B.scramble(b, r);
      if (r.next() < HIST.wakeCore) {
        let at = B.hab[b]!;
        let best = Infinity;
        for (const h of B.near[b]!)
          if (e.owner[h]! >= 0 && e.dvEstimate(h, B.hab[b]!) < best) {
            best = e.dvEstimate(h, B.hab[b]!);
            at = h;
          }
        findCore(e, b, at, NONE, true);
      }
      e.counters.wakings++;
      const hit: number[] = [];
      for (const h of B.near[b]!)
        if (e.owner[h]! >= 0 && e.dvEstimate(h, B.hab[b]!) < 0.5 * HIST.watchDv) {
          e.integrity[h] = Math.max(0, e.integrity[h]! - r.range(0.1, 0.4));
          hit.push(h);
        }
      if (hit.length)
        e.event(
          "bauble",
          `${e.hname(B.hab[b]!)} wakes: its field flares for days, damaging ${hit.length} habitat${hit.length > 1 ? "s" : ""}, and its openings change`,
          [B.hab[b]!, ...hit.slice(0, 6)],
          [...new Set(hit.map((h) => e.owner[h]!))].slice(0, 6),
          [],
        );
    }
  // The best map of each bauble this year.
  const conf = new Uint8Array(B.count);
  for (const p of e.polities)
    if (p.ended < 0)
      for (const [b, m] of p.maps) {
        const c = Math.round(250 * m.conf);
        if (c > conf[b]!) conf[b] = c;
      }
  for (let b = 0; b < B.count; b++)
    if (B.mappedDay[b]! < 0 && conf[b]! >= 250 * HIST.mappedConf) {
      B.mappedDay[b] = day;
      if (B.mappedDay.filter((d) => d >= 0).length === 1)
        e.event(
          "milestone",
          `The openings of ${e.hname(B.hab[b]!)} are the first of any bauble to be mapped`,
          [B.hab[b]!],
          [],
          [],
        );
    }
  B.confYears.push(conf);
}

/** A fallen realm's maps go to whoever took its capital. */
export function captureMaps(e: HistoryEngine, p: Polity): void {
  const to = p.capital >= 0 ? e.owner[p.capital]! : NONE;
  if (to < 0 || to === p.id) return;
  const q = e.polities[to]!;
  for (const [b, m] of p.maps) copyMap(e, q, b, m, 3, p.id);
}
