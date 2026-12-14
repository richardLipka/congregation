import { AU } from "../sim/constants";
import { DAYS_PER_YEAR, MONTH_DAYS } from "./calendar";
import type { HistoryEngine } from "./engine";
import { CATEGORIES, CATEGORY_OF, CATEGORY_PRICE, GOODS, GOOD_COUNT, type Source } from "./goods";
import { personName, SHIP_ADJ, SHIP_NOUN } from "./names";
import { hear, shipDays } from "./news";
import { cutOff } from "./court";
import { HIST } from "./params";
import { shipArrives } from "./plague";

/**
 * Markets and merchants (history-engine-design.md, markets).
 *
 * Every settled habitat prices the 84 goods of goods.ts each month. Each category has a supply and a
 * demand that follow the habitat's farms, industry, learning, wealth, trade and ruins. A good is cheap
 * where it is made and dear elsewhere. Openness to trade pulls prices toward the base price.
 *
 * News of prices travels as fast as other news. Every two months a habitat posts its category prices to
 * a ring of quotes. A merchant judges a far market by the quote as old as the voyage there, unless both
 * capitals keep radio and hear the current price.
 *
 * Merchant ships are named sunjammers with a home port and a flag. Docked, a ship weighs the markets
 * along its port's lanes and its near neighbours, and loads the good with the best profit per day of
 * voyage. Buying raises the price where it buys and selling lowers it where it sells; the shifts relax
 * over a few months. Ships carry news, and sometimes disease. Food they land feeds the hungry. The fleet
 * grows with the settled Congregation; ships wear, refit with ship parts, are wrecked and grow old.
 */

export interface Merchant {
  id: number;
  name: string;
  captain: string;
  polity: number;
  home: number;
  /** Docked at this habitat, or −1 while sailing. */
  at: number;
  /** The last voyage (from, to, days): the current one while sailing. */
  from: number;
  to: number;
  dep: number;
  arr: number;
  /** Next event: departure if docked, arrival if sailing (day). */
  next: number;
  /** Good carried (goods.ts id, −1: in ballast) and tonnes of it. */
  cargo: number;
  units: number;
  hold: number;
  /** Wear of sails and rigging (0 fresh, 1 barely flying), made good with ship parts. */
  wear: number;
  /** Lifetime trading profit and spending on parts, in quoins. */
  profit: number;
  repairs: number;
  voyages: number;
  built: number;
}

/** Quotes kept per habitat: one each two months, a year back. */
export const QUOTE_SLOTS = 6;
const QUOTE_DAYS = 2 * MONTH_DAYS;
const CATS = CATEGORIES.length;
/** Shift of a market's log price per lot, and its relaxation time (days). */
const SHIFT_PER_LOT = 0.04;
const SHIFT_RELAX = 0.2 * DAYS_PER_YEAR;
/** Lot size by category (t), and the most a ship carries of the dearer ones. */
const LOT = [1000, 1000, 1000, 150, 15, 300, 2];
const MAX_UNITS = [Infinity, Infinity, Infinity, 300, 30, 400, 4];
/** Wear per year of sailing, and the wear at which a ship refits. */
const WEAR_RATE = 0.6;
const REFIT = 0.25;
const PARTS_PER_HOLD = 0.03;
const PARTS = GOODS.filter((g) => g.category === "parts").map((g) => g.id);
/** Tonnes of food a person eats in a month. */
const FOOD_PER_MONTH = 0.04;
/** Longest run a merchant takes (days). */
const MAX_RUN = 420;

const SOURCES: Source[] = [
  "farm",
  "forge",
  "culture",
  "inner",
  "outer",
  "rock",
  "cylinder",
  "swallower",
  "bauble",
  "relic",
];
const GOOD_SOURCE = GOODS.map((g) => SOURCES.indexOf(g.source));
const GOOD_VALUE = GOODS.map((g) => g.value);
const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);

/** Encode a category price as a ratio to its base price (log scale, u16). */
const encodeQuote = (ratio: number) => Math.max(1, Math.min(65535, Math.round((Math.log(ratio) + 4) * 8000)));
const decodeQuote = (c: number) => Math.exp(c / 8000 - 4);

export class Market {
  /** Category price ratios posted every two months: habitat × slot × category (0: none yet). */
  readonly quotes: Uint16Array;
  /** Food landed or traded in the last month, as a share of need (for the food supply). */
  readonly foodIn: Float32Array;
  /** Nearness to baubles (static) and the yield of mined baubles near it (yearly). */
  readonly bauble: Float32Array;
  readonly exotic: Float32Array;
  /** Shifts of good prices by merchants' buying and selling: key habitat × 84 + good → value, day. */
  readonly shift = new Map<number, number>();
  readonly shiftDay = new Map<number, number>();
  readonly ships: Merchant[] = [];
  nextShip = 0;
  /** Yearly tallies: voyages, tonnes landed, profit. */
  year = { voyages: 0, food: 0, profit: 0, wrecks: 0 };

  constructor(e: HistoryEngine) {
    const n = e.n;
    this.quotes = new Uint16Array(n * QUOTE_SLOTS * CATS);
    this.foodIn = new Float32Array(n);
    this.bauble = new Float32Array(n);
    this.exotic = new Float32Array(n);
    const B = e.baubles;
    for (let b = 0; b < B.count; b++) for (const h of B.near[b]!) this.bauble[h] = this.bauble[h]! + 1;
    for (let i = 0; i < n; i++) this.bauble[i] = Math.min(1, this.bauble[i]! / 2);
  }
}

// ------------------------------------------------------------------ prices

/** The six indices of a habitat (0–1): industry, agriculture, culture, finances, trade, integrity. */
export function indices(e: HistoryEngine, i: number) {
  const W = e.wealth[i]!;
  return {
    industry: Math.min(1, e.ind[i]! * (0.5 + 0.5 * e.culture[i]!)),
    agriculture: Math.min(1, e.ag[i]! / 1.4),
    culture: clamp01(e.culture[i]!),
    finances: W / (W + HIST.wealthRef),
    trade: Math.min(1, e.tradeShare[i]! / (4 * HIST.isolatedShare)),
    integrity: clamp01(e.integrity[i]!),
  };
}

/** Prosperity: the weighted geometric mean of the indices. */
export function prosperity(e: HistoryEngine, i: number): number {
  if (e.owner[i]! < 0) return 0;
  const x = indices(e, i);
  const g = (v: number) => Math.log(0.02 + v);
  return Math.exp(
    0.2 * g(x.agriculture) +
      0.2 * g(x.industry) +
      0.15 * (g(x.culture) + g(x.finances) + g(x.integrity) + g(x.trade)),
  );
}

const sd = new Float64Array(2 * CATS);
const made = new Float64Array(SOURCES.length);

/** Supply and demand of each category at a settled habitat, into the scratch `sd`. */
function marketBase(e: HistoryEngine, i: number): Float64Array {
  const x = indices(e, i);
  const h = e.world.habitats[i]!;
  const M = e.market;
  const outer = e.a[i]! > 2.5 * AU;
  const p = e.polities[e.owner[i]!];
  const relief = p && p.reliefUntil > e.day ? 0.4 : 0;
  sd[0] = e.ag[i]! / HIST.foodNeed + M.foodIn[i]! + relief;
  sd[1] = 1;
  sd[2] = e.ind[i]! / 0.6;
  sd[3] = 0.5 + x.culture;
  sd[4] = (outer ? 2 : 0.5) + (h.type === "rock" ? 1 : 0);
  sd[5] = 0.5 + x.industry;
  sd[6] = x.culture + 0.1;
  sd[7] = x.finances + 0.2;
  sd[8] = 0.2 + 0.6 * M.bauble[i]! + 2 * M.exotic[i]!;
  sd[9] = x.culture * x.finances + 0.1;
  sd[10] = (e.ind[i]! * (0.4 + x.culture)) / 0.5;
  sd[11] = 0.3 + 1.5 * x.trade;
  sd[12] = 0.1 + 0.3 * M.bauble[i]! + 0.3 * (1 - x.integrity) + 1.5 * M.exotic[i]!;
  sd[13] = 0.1 + x.culture * (0.5 + x.finances);
  return sd;
}

/** How strongly habitat i makes goods of each source (0.3–1.7), into the scratch `made`. */
function makes(e: HistoryEngine, i: number): Float64Array {
  const a = e.a[i]! / AU;
  const type = e.world.habitats[i]!.type;
  const M = e.market;
  made[0] = Math.min(1, e.ag[i]! / 1.2);
  made[1] = Math.min(1, e.ind[i]!);
  made[2] = clamp01(e.culture[i]!);
  made[3] = clamp01(2 - a);
  made[4] = clamp01((a - 1.5) / 1.5);
  made[5] = type === "rock" ? 1 : 0;
  made[6] = type === "cylinder" ? 1 : 0;
  made[7] = type === "swallower" ? 1 : 0;
  made[8] = Math.min(1, 0.25 * M.bauble[i]! + M.exotic[i]!);
  made[9] = Math.min(1, 0.4 * (1 - clamp01(e.integrity[i]!)) + M.exotic[i]!);
  for (let k = 0; k < made.length; k++) made[k] = 0.3 + 1.4 * made[k]!;
  return made;
}

/** Pull toward the base price: the share of the local imbalance a price keeps. */
const keepOf = (e: HistoryEngine, i: number) => 1 - 0.5 * indices(e, i).trade;

/** Category price ratios (price / base) at a settled habitat, before the goods' sources. */
export function categoryRatios(
  e: HistoryEngine,
  i: number,
  out: Float64Array = new Float64Array(CATS),
): Float64Array {
  const s = marketBase(e, i);
  const keep = keepOf(e, i);
  for (let c = 0; c < CATS; c++) {
    const ratio = Math.min(16, Math.max(1 / 16, s[2 * c + 1]! / Math.max(s[2 * c]!, 1e-3)));
    out[c] = Math.exp(0.5 * keep * Math.log(ratio));
  }
  return out;
}

/** The merchants' shift of a good's log price at a habitat, relaxed to today. */
function shiftOf(e: HistoryEngine, k: number): number {
  const M = e.market;
  const v = M.shift.get(k);
  if (v === undefined) return 0;
  return v * Math.exp(-(e.day - M.shiftDay.get(k)!) / SHIFT_RELAX);
}

function addShift(e: HistoryEngine, i: number, g: number, d: number): void {
  const M = e.market;
  const k = i * GOOD_COUNT + g;
  const v = shiftOf(e, k) + d;
  if (Math.abs(v) < 1e-3) {
    M.shift.delete(k);
    M.shiftDay.delete(k);
  } else {
    M.shift.set(k, v);
    M.shiftDay.set(k, e.day);
  }
}

const ratios = new Float64Array(CATS);

/** Prices of all 84 goods at a habitat today (quoins per tonne), into `out`; zero if not settled. */
export function goodPrices(
  e: HistoryEngine,
  i: number,
  out: Float64Array = new Float64Array(GOOD_COUNT),
): Float64Array {
  if (e.owner[i]! < 0) {
    out.fill(0);
    return out;
  }
  categoryRatios(e, i, ratios);
  const m = makes(e, i);
  const keep = keepOf(e, i);
  for (let g = 0; g < GOOD_COUNT; g++) {
    const c = CATEGORY_OF[g]!;
    out[g] =
      CATEGORY_PRICE[CATEGORIES[c]!] *
      GOOD_VALUE[g]! *
      ratios[c]! *
      Math.exp(-0.5 * keep * Math.log(m[GOOD_SOURCE[g]!]!) - shiftOf(e, i * GOOD_COUNT + g));
  }
  return out;
}

/** Monthly, for each settled habitat: post its quotes every two months, and forget last month's food. */
export function marketMonth(e: HistoryEngine, i: number, food: number): void {
  const M = e.market;
  M.foodIn[i] = Math.min(food, 0.8);
  const slot = Math.floor(e.day / QUOTE_DAYS) % QUOTE_SLOTS;
  categoryRatios(e, i, ratios);
  const o = (i * QUOTE_SLOTS + slot) * CATS;
  for (let c = 0; c < CATS; c++) M.quotes[o + c] = encodeQuote(ratios[c]!);
}

/** Category price ratios at j as known `age` days late (the latest quote at least that old). */
function knownRatios(e: HistoryEngine, j: number, age: number, out: Float64Array): Float64Array {
  if (age <= 0) return categoryRatios(e, j, out);
  const M = e.market;
  const back = Math.min(QUOTE_SLOTS - 1, Math.ceil(age / QUOTE_DAYS));
  const slot = (((Math.floor(e.day / QUOTE_DAYS) - back) % QUOTE_SLOTS) + QUOTE_SLOTS) % QUOTE_SLOTS;
  const o = (j * QUOTE_SLOTS + slot) * CATS;
  if (M.quotes[o] === 0) return categoryRatios(e, j, out);
  for (let c = 0; c < CATS; c++) out[c] = decodeQuote(M.quotes[o + c]!);
  return out;
}

// ------------------------------------------------------------------ merchants

/** Whether a ship of polity `flag` may trade at habitat j. */
export function welcome(e: HistoryEngine, flag: number, j: number): boolean {
  const host = e.owner[j]!;
  if (host < 0 || cutOff(e, j)) return false;
  if (flag < 0 || host === flag) return true;
  const p = e.polities[host]!;
  if (p.embargo.has(flag) || e.polities[flag]?.embargo.has(host)) return false;
  for (const w of p.wars) {
    const war = e.wars[w]!;
    if ((war.sideA.has(host) && war.sideD.has(flag)) || (war.sideD.has(host) && war.sideA.has(flag)))
      return false;
  }
  return true;
}

const here = new Float64Array(GOOD_COUNT);
const known = new Float64Array(CATS);
const madeThere = new Float64Array(SOURCES.length);
const cands: number[] = [];

function depart(e: HistoryEngine, s: Merchant): void {
  const r = e.rng;
  const i = s.at;
  if (e.owner[i]! < 0) {
    // Its port is empty: it sails for home, or is laid up for good.
    if (e.owner[s.home]! >= 0 && s.home !== i) sail(e, s, s.home, -1, 0);
    else retire(e, s);
    return;
  }
  if (s.polity < 0 || e.polities[s.polity]!.ended >= 0) s.polity = e.owner[i]!;
  goodPrices(e, i, here);
  if (s.wear >= REFIT) refit(e, s, i);
  cands.length = 0;
  const L = e.lanes;
  for (let k = L.start[i]!; k < L.start[i + 1]!; k++) cands.push(L.other(L.list[k]!, i));
  const nb = e.neighbours(i);
  for (let k = 0; k < 4 && nb.length; k++) cands.push(nb[Math.floor(r.next() * nb.length)]!);
  if (s.home !== i) cands.push(s.home);
  const radioHere = e.polities[e.owner[i]!]!.radio;
  let best = -1;
  let bestG = -1;
  let bestUnits = 0;
  let bestScore = 0;
  let bestDays = 0;
  for (const j of cands) {
    if (j === i || !welcome(e, s.polity, j)) continue;
    const days = shipDays(e, i, j);
    if (days > MAX_RUN) continue;
    const radio = radioHere && e.polities[e.owner[j]!]!.radio;
    knownRatios(e, j, radio ? 0 : days, known);
    const m = makes(e, j);
    for (let k = 0; k < m.length; k++) madeThere[k] = m[k]!;
    const keep = keepOf(e, j);
    const homeBias = j === s.home ? 1.15 : 1;
    for (let g = 0; g < GOOD_COUNT; g++) {
      const c = CATEGORY_OF[g]!;
      const there =
        CATEGORY_PRICE[CATEGORIES[c]!] *
        GOOD_VALUE[g]! *
        known[c]! *
        Math.exp(-0.5 * keep * Math.log(madeThere[GOOD_SOURCE[g]!]!));
      const margin = there - here[g]!;
      if (margin <= 0) continue;
      const units = Math.min(s.hold, MAX_UNITS[c]!);
      const score = ((margin * units) / days) * homeBias;
      if (score > bestScore) {
        bestScore = score;
        best = j;
        bestG = g;
        bestUnits = units;
        bestDays = days;
      }
    }
  }
  if (best < 0) {
    if (s.home !== i && welcome(e, s.polity, s.home)) sail(e, s, s.home, -1, 0);
    else s.next = e.day + Math.round(10 + 30 * r.next());
    return;
  }
  addShift(e, i, bestG, -SHIFT_PER_LOT * (bestUnits / LOT[CATEGORY_OF[bestG]!]!));
  s.profit -= here[bestG]! * bestUnits;
  sail(e, s, best, bestG, bestUnits, bestDays);
}

function sail(e: HistoryEngine, s: Merchant, to: number, cargo: number, units: number, days?: number): void {
  const d = days ?? shipDays(e, s.at, to);
  s.from = s.at;
  s.to = to;
  s.dep = e.day;
  s.arr = e.day + Math.max(1, Math.round(d));
  s.next = s.arr;
  s.cargo = cargo;
  s.units = units;
  s.at = -1;
  s.wear = Math.min(1, s.wear + (WEAR_RATE * d) / DAYS_PER_YEAR);
}

/** Make good the wear with the parts this port sells. */
function refit(e: HistoryEngine, s: Merchant, i: number): void {
  const tonnes = s.wear * s.hold * PARTS_PER_HOLD;
  const cheapest = PARTS.reduce((a, b) => (here[b]! < here[a]! ? b : a));
  for (const [g, share] of [
    [PARTS[0]!, 0.4],
    [PARTS[1]!, 0.3],
    [cheapest, 0.3],
  ] as const) {
    const u = tonnes * share;
    addShift(e, i, g, -SHIFT_PER_LOT * (u / LOT[CATEGORY_OF[g]!]!));
    s.repairs += here[g]! * u;
    s.profit -= here[g]! * u;
  }
  s.wear = 0;
}

const one = new Float64Array(GOOD_COUNT);

function arrive(e: HistoryEngine, s: Merchant): void {
  const M = e.market;
  const r = e.rng;
  const j = s.to;
  // Sails worn thin, a rock unseen, a launch lost: some ships never come in.
  if (r.next() < HIST.merchantWreck * (0.5 + s.wear)) {
    M.year.wrecks++;
    retire(e, s);
    return;
  }
  s.at = j;
  s.voyages++;
  M.year.voyages++;
  s.next = s.arr + Math.round(4 + 16 * r.next());
  const host = e.owner[j]!;
  if (host < 0) return;
  if (s.cargo >= 0) {
    const g = s.cargo;
    const price = goodPrices(e, j, one)[g]!;
    s.profit += price * s.units;
    M.year.profit += price * s.units;
    addShift(e, j, g, SHIFT_PER_LOT * (s.units / LOT[CATEGORY_OF[g]!]!));
    if (CATEGORY_OF[g] === 0 && e.pop[j]! > 1) {
      M.year.food += s.units;
      e.foodAcc[j] = e.foodAcc[j]! + s.units / (e.pop[j]! * FOOD_PER_MONTH);
    }
    s.cargo = -1;
    s.units = 0;
  }
  // Traders bring news, as old as the voyage; and now and then a sickness.
  const from = e.owner[s.from]!;
  if (from >= 0 && from !== host) {
    hear(e, e.polities[host]!, e.polities[from]!, s.dep);
    hear(e, e.polities[from]!, e.polities[host]!, s.dep);
  }
  if (r.next() < HIST.merchantPlague) shipArrives(e, s.from, j);
}

function retire(e: HistoryEngine, s: Merchant): void {
  const M = e.market;
  const k = M.ships.indexOf(s);
  if (k >= 0) M.ships.splice(k, 1);
}

/** Daily: every ship whose departure or arrival is due. */
export function marketDay(e: HistoryEngine): void {
  const ships = e.market.ships;
  for (let k = ships.length - 1; k >= 0; k--) {
    const s = ships[k]!;
    if (s.next > e.day) continue;
    if (s.at >= 0) depart(e, s);
    else arrive(e, s);
  }
}

/**
 * Yearly: the fleet grows toward a size set by the settled Congregation, new ships at ports weighted by
 * their trade; old ships are laid up. The yield of mined baubles near each habitat is refreshed.
 */
export function marketYear(e: HistoryEngine): void {
  const M = e.market;
  const r = e.rng;
  const B = e.baubles;
  M.exotic.fill(0);
  for (let b = 0; b < B.count; b++) {
    const y = Math.min(1, B.mined[b]! / 3650);
    if (y > 0) for (const h of B.near[b]!) M.exotic[h] = Math.min(1, M.exotic[h]! + 0.5 * y);
  }
  for (let k = M.ships.length - 1; k >= 0; k--) {
    const s = M.ships[k]!;
    const age = (e.day - s.built) / DAYS_PER_YEAR;
    if (s.at >= 0 && age > 40 && r.next() < (age - 40) / 60) M.ships.splice(k, 1);
  }
  let settled = 0;
  let total = 0;
  const cum = new Float64Array(e.n);
  for (let i = 0; i < e.n; i++) {
    if (e.owner[i]! >= 0 && e.pop[i]! > 1000) {
      settled++;
      const x = indices(e, i);
      total += Math.sqrt(e.pop[i]!) * (0.2 + x.industry + x.trade);
    }
    cum[i] = total;
  }
  const target = Math.min(HIST.merchantMax, Math.round(settled * HIST.merchantsPerHabitat));
  const build = Math.min(target - M.ships.length, Math.max(2, Math.round(0.08 * target)));
  for (let n = 0; n < build && total > 0; n++) {
    const x = r.next() * total;
    let lo = 0;
    let hi = e.n - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (cum[mid]! < x) lo = mid + 1;
      else hi = mid;
    }
    M.ships.push({
      id: M.nextShip++,
      name: `${r.pick(SHIP_ADJ)} ${r.pick(SHIP_NOUN)}`,
      captain: personName(r),
      polity: e.owner[lo]!,
      home: lo,
      at: lo,
      from: lo,
      to: lo,
      dep: e.day,
      arr: e.day,
      next: e.day + Math.floor(r.next() * 60),
      cargo: -1,
      units: 0,
      hold: Math.round(Math.exp(Math.log(200) + r.next() * Math.log(4000 / 200))),
      wear: 0,
      profit: 0,
      repairs: 0,
      voyages: 0,
      built: e.day,
    });
  }
}
