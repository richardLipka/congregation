import { DAYS_PER_YEAR } from "./calendar";
import { foundCourt } from "./council";
import { NONE, type HistoryEngine, type Polity } from "./engine";
import { HIST } from "./params";
import { T } from "./people";
import { DIPLO, GUILD_LOG } from "./record";

/**
 * Guilds and companies (history-engine-design.md §10.2, milestone 7).
 *
 * - Guilds grow at rich habitats: mining consortia near baubles, shipping houses on busy lanes,
 *   shipyards where industry is strong, bone-readers' guilds where bones are held, and cartels where
 *   dream resin or the long leaf is (unless the realm's faith forbids it).
 * - They take a cut of their home's wealth, more with a charter (a monopoly a ruler sells them). They
 *   lend to rulers at interest, and buy pattern maps for their hosts. A ruler who cannot or will not
 *   pay defaults: the guild backs a pretender, and a rich guild may take its home and found a company
 *   state (a syndicate polity with its own court).
 */

const YEAR = DAYS_PER_YEAR;

const NOUN = ["Consortium", "Shipping House", "Yards", "Bone-Readers", "Cartel"];

/** Kinds of the guild log. */
const G = Object.fromEntries(GUILD_LOG.map((k, i) => [k, i])) as Record<(typeof GUILD_LOG)[number], number>;

export interface Guild {
  id: number;
  name: string;
  kind: number;
  /** Habitat of its hall. */
  home: number;
  founded: number;
  ended: number;
  /** Wealth, in a realm's yearly-income units of its home (tax × people × yield). */
  wealth: number;
  /** Charter: the polity that granted it, and until when. */
  charter: number;
  charterUntil: number;
  /** Loans outstanding: polity → amount owed. */
  loans: Map<number, number>;
  /** The company state it became (−1: none). */
  company: number;
}

export class Guilds {
  readonly list: Guild[] = [];
  /** Log: day, guild, kind (GUILD_LOG), polity. */
  readonly log: number[] = [];
  /** Guild hall at each habitat (−1: none). */
  readonly at: Int32Array;
  constructor(n: number) {
    this.at = new Int32Array(n).fill(NONE);
  }
  living(): Guild[] {
    return this.list.filter((g) => g.ended < 0);
  }
}

function note(e: HistoryEngine, g: Guild, kind: number, polity: number): void {
  e.guilds.log.push(e.day, g.id, kind, polity);
}

/** A guild's yearly takings from its home: a cut of what the habitat makes, more with a charter. */
function takings(e: HistoryEngine, g: Guild): number {
  const h = g.home;
  const chartered = g.charter >= 0 && g.charterUntil > e.day && e.owner[h] === g.charter;
  return HIST.guildCut * e.pop[h]! * e.yieldOf(h) * (chartered ? 2.5 : 1) * (1 + 2 * e.tradeShare[h]!);
}

/** Owed by a polity to all guilds. */
export function debtOf(e: HistoryEngine, p: number): number {
  let d = 0;
  for (const g of e.guilds.list) if (g.ended < 0) d += g.loans.get(p) ?? 0;
  return d;
}

/** Yearly: new guilds, takings, interest and repayments, defaults, company states. */
export function guildYear(e: HistoryEngine): void {
  const Gs = e.guilds;
  const r = e.rng;
  const B = e.baubles;
  // New guilds at the richest habitats of realms of some size.
  for (const p of e.polities) {
    if (p.ended >= 0 || p.members.length < 3 || r.next() > HIST.guildChance) continue;
    let best = NONE;
    for (const h of p.members)
      if (Gs.at[h]! < 0 && (best < 0 || e.wealth[h]! * e.pop[h]! > e.wealth[best]! * e.pop[best]!)) best = h;
    if (best < 0 || e.pop[best]! < 1e5) continue;
    const held = new Set(B.artifacts.filter((a) => a.holder === p.id).map((a) => a.kind));
    let kind = 1;
    if ([...p.maps.values()].some((m) => m.conf >= HIST.expeditionConf)) kind = 0;
    else if (held.has("bones") && r.next() < 0.5) kind = 3;
    else if ((held.has("dream resin") || held.has("long leaf")) && !e.faiths.is(p.faith, "leaf", 1)) kind = 4;
    else if (e.ind[best]! > 0.6 && r.next() < 0.5) kind = 2;
    const g: Guild = {
      id: Gs.list.length,
      name: `the ${e.hname(best)} ${NOUN[kind]}`,
      kind,
      home: best,
      founded: e.day,
      ended: NONE,
      wealth: 0,
      charter: NONE,
      charterUntil: 0,
      loans: new Map(),
      company: NONE,
    };
    Gs.list.push(g);
    Gs.at[best] = g.id;
    note(e, g, G.founded, p.id);
  }
  for (const g of Gs.list) {
    if (g.ended >= 0) continue;
    const h = g.home;
    const host = e.owner[h]!;
    if (host < 0) {
      // Its home is empty: the guild fails, and its loans are lost.
      g.ended = e.day;
      Gs.at[h] = NONE;
      note(e, g, G.failed, NONE);
      continue;
    }
    g.wealth = g.wealth * (1 - HIST.guildDecay) + takings(e, g);
    // Interest, and repayment from treasuries that can.
    for (const [q, owed] of g.loans) {
      const p = e.polities[q]!;
      if (p.ended >= 0) {
        g.loans.delete(q);
        continue;
      }
      let debt = owed * (1 + HIST.loanInterest);
      const pay = Math.min(debt, 0.25 * p.income, Math.max(0, p.treasury - 0.2 * p.income));
      p.treasury -= pay;
      g.wealth += pay;
      debt -= pay;
      if (debt < 1e-9) g.loans.delete(q);
      else if (debt > HIST.defaultIncomes * Math.max(p.income, 1e-9)) defaultOn(e, g, p);
      else g.loans.set(q, debt);
    }
    // A mining consortium buys its host a map it lacks.
    if (g.kind === 0 && r.next() < 0.1) buyMap(e, g, e.polities[host]!);
    // A rich guild whose host defaulted on it takes its home: a company state.
    const p = e.polities[host]!;
    if (
      g.company < 0 &&
      h !== p.capital &&
      g.wealth > HIST.companyWealth * Math.max(p.income, 1e-9) &&
      r.next() < (g.charter === NONE ? 0.1 : 0.03)
    )
      companyState(e, g, p);
  }
}

/** A ruler who will not pay: the guild writes the loan off and backs a pretender. */
function defaultOn(e: HistoryEngine, g: Guild, p: Polity): void {
  g.loans.delete(p.id);
  g.charter = NONE;
  note(e, g, G["defaulted on by"], p.id);
  p.legitimacy = Math.max(0, p.legitimacy - 0.25);
  e.unrest[p.capital] = e.unrest[p.capital]! + 0.15;
  note(e, g, G["backed a pretender in"], p.id);
  if (p.members.length >= 5)
    e.event(
      "guild",
      `The ${p.name} defaults on its debts to ${g.name}; the guild's money turns to a pretender's cause`,
      [g.home, p.capital],
      [p.id],
      [p.ruler],
    );
}

function buyMap(e: HistoryEngine, g: Guild, host: Polity): void {
  const r = e.rng;
  // A seller: a realm with a good map of a bauble the host has no good map of.
  const sellers = e.polities.filter((q) => q.ended < 0 && q.id !== host.id && q.maps.size > 0);
  if (!sellers.length) return;
  const q = sellers[Math.floor(r.next() * sellers.length)]!;
  for (const [b, m] of q.maps) {
    if (m.conf < HIST.expeditionConf || (host.maps.get(b)?.conf ?? 0) >= m.conf - 0.2) continue;
    const price = 0.5 * Math.max(host.income, 1e-9);
    if (g.wealth < price) return;
    g.wealth -= price;
    q.treasury += price;
    host.maps.set(b, { ...m, starts: [...m.starts], busyUntil: 0 });
    e.baubles.mapLog.push(e.day, 5, q.id, host.id, b);
    note(e, g, G["bought a map for"], host.id);
    return;
  }
}

/** The guild takes its home (and willing neighbours of the same realm) and rules as a company. */
function companyState(e: HistoryEngine, g: Guild, host: Polity): void {
  const h = g.home;
  const c = e.newPolity(h, host.id, "syndicate");
  c.name = `${e.hname(h)} Company`;
  const taken = [h];
  e.setOwner(h, c.id);
  // Habitats of the host around it whose loyalty is weak join the company.
  const L = e.lanes;
  for (let s = L.start[h]!; s < L.start[h + 1]! && taken.length < 4; s++) {
    const j = L.other(L.list[s]!, h);
    if (e.owner[j] === host.id && j !== host.capital && e.loyalty[j]! < 0.5) {
      e.setOwner(j, c.id);
      taken.push(j);
    }
  }
  foundCourt(e, c, h);
  c.treasury = 0.5 * g.wealth;
  g.wealth *= 0.5;
  g.company = c.id;
  g.charter = c.id;
  g.charterUntil = Number.MAX_SAFE_INTEGER;
  e.diplo.push(e.day, DIPLO.company, host.id, c.id);
  note(e, g, G["became a company state, breaking from"], host.id);
  e.counters.companies++;
  e.event(
    "guild",
    `${cap(g.name)} takes ${e.hname(h)}${taken.length > 1 ? ` and ${taken.length - 1} more habitat${taken.length > 2 ? "s" : ""}` : ""} from the ${host.name} and rules them as the ${c.name}`,
    taken,
    [c.id, host.id],
    [c.ruler],
  );
}

const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** Council options: borrow from a guild, sell a charter, refuse to pay. */
export function guildOptions(
  e: HistoryEngine,
  p: Polity,
  opts: { u: number; run: () => void }[],
  has: (t: number) => number,
  income: number,
): void {
  const day = e.day;
  // The richest guild that would lend: one at home, or any guild if none.
  let lender: Guild | null = null;
  let mine: Guild | null = null;
  for (const g of e.guilds.list) {
    if (g.ended >= 0) continue;
    const home = e.owner[g.home] === p.id;
    if (home && (!mine || g.wealth > mine.wealth)) mine = g;
    if (g.wealth > income && (!lender || g.wealth > lender.wealth)) lender = g;
  }
  const owed = debtOf(e, p.id);
  if (lender && owed < 2 * income && p.treasury < 0.5 * income) {
    const g = lender;
    opts.push({
      u:
        -0.2 + (p.wars.size ? 0.6 : 0) + 0.2 * has(T.ambitious) - 0.2 * has(T.cautious) + 0.1 * has(T.greedy),
      run: () => {
        const amount = Math.min(g.wealth * 0.5, income);
        g.wealth -= amount;
        p.treasury += amount;
        g.loans.set(p.id, (g.loans.get(p.id) ?? 0) + amount);
        note(e, g, G["lent to"], p.id);
      },
    });
  }
  if (mine && (mine.charter !== p.id || mine.charterUntil <= day)) {
    const g = mine;
    opts.push({
      u: -0.1 + 0.3 * has(T.greedy) + (p.treasury < income ? 0.3 : 0) - 0.1 * has(T.generous),
      run: () => {
        const fee = Math.min(g.wealth * 0.5, 0.5 * income);
        g.wealth -= fee;
        p.treasury += fee;
        g.charter = p.id;
        g.charterUntil = day + Math.round(20 * YEAR);
        note(e, g, G["chartered by"], p.id);
        for (const h of p.members) e.unrest[h] = e.unrest[h]! + 0.01;
      },
    });
  }
  // Refuse to pay a debt that has grown too large.
  if (owed > 1.5 * income)
    opts.push({
      u:
        -0.3 +
        0.3 * (owed / Math.max(income, 1e-9) - 1.5) +
        0.25 * has(T.treacherous) +
        0.15 * has(T.cruel) -
        0.4 * has(T.honourable),
      run: () => {
        for (const g of e.guilds.list) if (g.ended < 0 && g.loans.has(p.id)) defaultOn(e, g, p);
      },
    });
}
