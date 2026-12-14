import { DAYS_PER_YEAR } from "./calendar";
import { NONE, type HistoryEngine, type Polity } from "./engine";
import { HIST } from "./params";
import { abhorsSlavery } from "./court";
import { G, aggrieve } from "./factions";
import { F, S, T } from "./people";
import { DIPLO, WAR_OUTCOMES } from "./record";

export { WAR_OUTCOMES };
import { believedNavy, deceivedBy, hear, luredAgainst, newsAge, shipsOf } from "./news";
import { partnersOf } from "./council";
import { edges } from "./baubles";
import { AU } from "../sim/constants";

/**
 * War (history-engine-design.md §6, milestone 4). Polities keep navies built from their industry.
 * Rulers declare wars over grudges, refused demands, rival claims and ambition; allies may join.
 * Fleets fly real transfers to enemy habitats; defenders hear of a launch at once and may race a
 * fleet of their own there. Battles follow Lanchester's square law on effective strength (ships ×
 * tech × admiral). An undefended habitat is besieged: its trade stops until it falls or is relieved.
 * War weariness brings peace, with truces and long grudges.
 */

const YEAR = DAYS_PER_YEAR;
const ORDINAL = [
  "First",
  "Second",
  "Third",
  "Fourth",
  "Fifth",
  "Sixth",
  "Seventh",
  "Eighth",
  "Ninth",
  "Last",
];

export const WAR_CAUSES = [
  "ambition",
  "grudge",
  "refusal",
  "succession",
  "secession",
  "embargo",
  "faith",
  "liberation",
] as const;
export type WarCause = (typeof WAR_CAUSES)[number];
/** How a war ended: attackers won, defenders won, white peace, or one side was gone. */

export interface War {
  id: number;
  name: string;
  /** Leaders of the two sides, and every member. */
  a: number;
  d: number;
  sideA: Set<number>;
  sideD: Set<number>;
  start: number;
  end: number;
  cause: WarCause;
  outcome: number;
  /** Battles fought, and habitats taken by each side. */
  battles: number;
  takenA: number;
  takenD: number;
  /** War weariness of each side (0 → sues for peace near 1). */
  wearyA: number;
  wearyD: number;
  /** The attacker went to war on old news (1) or a planted rumour (2), and who planted it. */
  misled: number;
  misledBy: number;
}

export interface Fleet {
  id: number;
  polity: number;
  war: number;
  ships: number;
  admiral: number;
  from: number;
  to: number;
  arr: number;
  mission: "strike" | "defend";
  /** Its drive plumes were seen at launch (the target knows it is coming). */
  seen: boolean;
  /** At its target: holding it (defenders) or besieging since a day (attackers). */
  at: boolean;
  siegeSince: number;
  alive: boolean;
}

// ------------------------------------------------------------------ navies

/** Most warships a realm can keep: its industry and people. */
export function navyCap(e: HistoryEngine, p: Polity): number {
  let s = 0;
  for (const h of p.members) s += e.ind[h]! * Math.sqrt(e.pop[h]!);
  return Math.max(1, Math.round(s / HIST.navyPerShip));
}

/** Technology multiplier of a realm's ships (culture of its capital). */
function tech(e: HistoryEngine, p: Polity): number {
  return (0.6 + 0.8 * e.culture[p.capital]!) * edges(e, p.id).war;
}

/**
 * Strength a realm and its allies could bring, as `by` believes it (`by` null: the truth). Holdings
 * and tech are public; navies are known from news (news.ts).
 */
function might(e: HistoryEngine, p: Polity, withAllies: boolean, by: Polity | null = null): number {
  const navy = (o: Polity) => (by ? believedNavy(e, by, o) : shipsOf(e, o));
  let m = (navy(p) + 0.3 * p.members.length) * tech(e, p);
  if (withAllies)
    for (const a of p.allies) {
      const o = e.polities[a]!;
      if (o.ended < 0) m += 0.5 * navy(o) * tech(e, o);
    }
  return m;
}

export function atWar(e: HistoryEngine, a: number, b: number): War | null {
  for (const w of e.polities[a]!.wars) {
    const war = e.wars[w]!;
    if ((war.sideA.has(a) && war.sideD.has(b)) || (war.sideD.has(a) && war.sideA.has(b))) return war;
  }
  return null;
}

function enemiesOf(e: HistoryEngine, p: Polity): number[] {
  const out = new Set<number>();
  for (const w of p.wars) {
    const war = e.wars[w]!;
    const them = war.sideA.has(p.id) ? war.sideD : war.sideA;
    for (const q of them) if (e.polities[q]!.ended < 0) out.add(q);
  }
  return [...out];
}

// ------------------------------------------------------------------ council options

interface Option {
  u: number;
  run: () => void;
}

/** The war options of a council, and the standing orders of a realm at war. */
export function warCouncil(
  e: HistoryEngine,
  p: Polity,
  opts: Option[],
  has: (t: number) => number,
  enemyGoal: number,
  income: number,
): void {
  const P = e.people;
  const day = e.day;
  const cap = navyCap(e, p);
  if (p.navy > cap) p.navy = cap;
  const fighting = p.wars.size > 0;
  // Build warships.
  if (p.navy < cap && p.treasury >= 0.5 * income)
    opts.push({
      u:
        -0.1 +
        (fighting ? 0.6 : 0) +
        0.2 * has(T.bold) +
        0.2 * has(T.ambitious) +
        0.15 * has(T.paranoid) -
        0.15 * has(T.greedy) +
        0.4 * (1 - p.navy / cap),
      run: () => {
        p.treasury -= 0.5 * income;
        p.navy = Math.min(cap, p.navy + Math.max(1, Math.round(cap * 0.25)));
      },
    });
  if (fighting) {
    // Sue for peace when weary.
    let weary = 0;
    for (const w of p.wars) {
      const war = e.wars[w]!;
      weary = Math.max(weary, war.sideA.has(p.id) ? war.wearyA : war.wearyD);
    }
    if (weary >= 0.3)
      opts.push({
        u: 2 * weary - 0.6 + 0.3 * has(T.cautious) - 0.3 * has(T.ambitious) - 0.2 * has(T.wrathful),
        run: () => {
          for (const w of [...p.wars]) {
            const war = e.wars[w]!;
            if (war.a === p.id || war.d === p.id) sueForPeace(e, war, p);
          }
        },
      });
    strike(e, p);
    return;
  }
  // Declare war on a neighbour, a rival or the target of a grudge; not soon after the last war.
  if (p.navy < 2 || p.ruler < 0) return;
  if (day - p.peaceDay < HIST.peaceYears * YEAR) return;
  const candidates = new Set<number>();
  if (enemyGoal >= 0) candidates.add(enemyGoal);
  for (const q of p.embargo) candidates.add(q);
  for (const g of P.grudges(p.ruler, day).slice(0, 3)) {
    const q = P.polity[g]!;
    if (q >= 0 && P.opinion(p.ruler, g, day) < -40) candidates.add(q);
  }
  // Rumour says a realm has lost its fleet: an opportunity.
  for (const q of p.intel.keys()) if (luredAgainst(e, p, q)) candidates.add(q);
  // Faith: a zealous ruler of a faith that converts others turns on neighbours of another faith; a faith
  // that abhors slavery, on neighbours that buy slaves.
  const holy = new Set<number>();
  const freeing = new Set<number>();
  if (p.faith >= 0)
    for (const [q, d] of p.deals) {
      const o = e.polities[q]!;
      if (o.ended >= 0 || day - d > 15 * YEAR) continue;
      if (
        (P.has(p.ruler, T.zealous) || P.has(p.ruler, T.traditional)) &&
        e.faiths.is(p.faith, "others", 1) &&
        o.faith >= 0 &&
        o.faith !== p.faith
      )
        holy.add(q);
      if (abhorsSlavery(e, p) && day - o.slaverDay < 10 * YEAR && !P.has(p.ruler, T.cynical)) freeing.add(q);
    }
  for (const q of holy) candidates.add(q);
  for (const q of freeing) candidates.add(q);
  // Ambition looks only at neighbours, and only from a realm of some size.
  if (p.members.length >= HIST.ambitionMembers)
    for (const [q, d] of p.deals)
      if (day - d < 15 * YEAR && e.polities[q]!.members.length <= p.members.length) candidates.add(q);
  for (const qi of candidates) {
    const q = e.polities[qi]!;
    if (qi === p.id || q.ended >= 0 || q.ruler < 0 || p.allies.has(qi)) continue;
    if ((p.truce.get(qi) ?? -1) > day) continue;
    // The court weighs the enemy as it believes it to be.
    const ratio = might(e, p, true) / Math.max(1e-6, might(e, q, true, p));
    // Ambition alone needs a clear upper hand.
    const believer = (holy.has(qi) || freeing.has(qi)) && ratio >= 1;
    if (ratio < HIST.ambitionRatio && qi !== enemyGoal && !p.embargo.has(qi) && !believer) continue;
    const op = P.opinion(p.ruler, q.ruler, day);
    const cause: (typeof WAR_CAUSES)[number] =
      qi === enemyGoal
        ? "grudge"
        : freeing.has(qi)
          ? "liberation"
          : holy.has(qi)
            ? "faith"
            : p.embargo.has(qi)
              ? "embargo"
              : op < -30
                ? "grudge"
                : "ambition";
    opts.push({
      u:
        HIST.warBase +
        0.35 * has(T.ambitious) +
        0.25 * has(T.bold) +
        0.3 * has(T.wrathful) +
        0.15 * has(T.cruel) -
        0.3 * has(T.cautious) -
        0.2 * has(T.content) +
        (qi === enemyGoal ? 0.6 : 0) +
        (luredAgainst(e, p, qi) ? 0.8 : 0) +
        (cause === "faith" ? 0.5 : 0) +
        (cause === "liberation" ? 0.5 + 0.3 * has(T.merciful) : 0) -
        op / 200 +
        0.4 * Math.min(1.5, Math.log(ratio)) +
        P.skill(p.ruler, S.martial) / 60,
      run: () => {
        const war = declareWar(e, p, q, cause);
        if (!war) return;
        // Was the court misled? It believed itself stronger than it truly was.
        const truth = might(e, p, true) / Math.max(1e-6, might(e, q, true));
        if (ratio >= 1.2 && truth < 0.85 * ratio) {
          const src = deceivedBy(p, q.id);
          war.misled = src >= 0 ? 2 : 1;
          war.misledBy = src;
          const months = Math.round(Math.min(newsAge(e, p, q), 999));
          const ev = e.events[e.events.length - 1];
          if (ev && ev.kind === "war" && ev.text.startsWith(`The ${war.name}`))
            ev.text +=
              src >= 0
                ? `, deceived by rumours the ${e.polities[src]!.name} spread that the ${q.name} was weak`
                : months < 999
                  ? `, trusting news of the ${q.name}'s fleet ${months} months old`
                  : `, never having had true news of the ${q.name}'s fleet`;
        }
      },
    });
  }
}

// ------------------------------------------------------------------ war and peace

export function declareWar(e: HistoryEngine, p: Polity, q: Polity, cause: WarCause): War | null {
  if (p.ended >= 0 || q.ended >= 0 || atWar(e, p.id, q.id)) return null;
  const P = e.people;
  const day = e.day;
  const id = e.wars.length;
  const base =
    cause === "succession"
      ? `War of the ${e.hname(p.capital)} Succession`
      : cause === "secession"
        ? `${e.hname(q.capital)} War of Independence`
        : cause === "faith"
          ? `Holy War of ${e.hname(q.capital)}`
          : cause === "liberation"
            ? `${e.hname(q.capital)} War of Liberation`
            : `${e.hname(q.capital)} War`;
  const nth = (e.warNames.get(base) ?? 0) + 1;
  e.warNames.set(base, nth);
  const name = nth > 1 ? `${ORDINAL[Math.min(nth, ORDINAL.length) - 1]} ${base}` : base;
  const war: War = {
    id,
    name,
    a: p.id,
    d: q.id,
    sideA: new Set([p.id]),
    sideD: new Set([q.id]),
    start: day,
    end: NONE,
    cause,
    outcome: 0,
    battles: 0,
    takenA: 0,
    takenD: 0,
    wearyA: 0,
    wearyD: 0,
    misled: 0,
    misledBy: NONE,
  };
  e.wars.push(war);
  p.wars.add(id);
  q.wars.add(id);
  if (p.allies.has(q.id)) e.diplo.push(day, DIPLO.allianceBroken, p.id, q.id);
  for (const [a, b] of [
    [p, q],
    [q, p],
  ] as const) {
    a.allies.delete(b.id);
    a.pacts.delete(b.id);
    a.embargo.add(b.id);
  }
  if (p.ruler >= 0 && q.ruler >= 0) {
    P.remember(q.ruler, p.ruler, "insulted", day);
    P.remember(p.ruler, q.ruler, "insulted", day);
  }
  // Allies answer the call: the honourable and the friendly more often.
  const joined: number[] = [];
  for (const [side, set, lead] of [
    [war.sideD, q.allies, q],
    [war.sideA, p.allies, p],
  ] as const)
    for (const ai of [...set]) {
      const ally = e.polities[ai]!;
      if (ally.ended >= 0 || ally.ruler < 0 || war.sideA.has(ai) || war.sideD.has(ai)) continue;
      const op = lead.ruler >= 0 ? P.opinion(ally.ruler, lead.ruler, day) : 0;
      const chance =
        0.4 +
        (P.has(ally.ruler, T.honourable) ? 0.35 : 0) +
        op / 200 -
        (P.has(ally.ruler, T.cautious) ? 0.15 : 0);
      if (e.rng.next() < chance) {
        side.add(ai);
        ally.wars.add(id);
        joined.push(ai);
      } else {
        // An ally that does not answer the call is an ally no more.
        if (lead.ruler >= 0) P.remember(lead.ruler, ally.ruler, "brokePact", day);
        lead.allies.delete(ai);
        ally.allies.delete(lead.id);
        e.diplo.push(day, DIPLO.allianceBroken, lead.id, ai);
      }
    }
  // Realms that fear or hate the attacker join the defence; those that hate the defender join the attack.
  if (!["succession", "secession"].includes(cause))
    for (const [side, foe, friend] of [
      [war.sideD, p, q],
      [war.sideA, q, p],
    ] as const) {
      if (foe.ruler < 0) continue;
      for (const [ri] of partnersOf(e, friend.id).slice(0, 8)) {
        const o = e.polities[ri]!;
        if (o.ended >= 0 || o.ruler < 0 || o.wars.size > 0 || war.sideA.has(ri) || war.sideD.has(ri))
          continue;
        if (o.allies.has(foe.id) || (o.truce.get(foe.id) ?? -1) > day || o.navy < 2) continue;
        const op = P.opinion(o.ruler, foe.ruler, day);
        const fear =
          side === war.sideD ? Math.min(1, foe.members.length / Math.max(1, 3 * o.members.length)) : 0;
        const chance =
          -0.1 -
          op / 150 +
          0.3 * fear +
          (P.has(o.ruler, T.bold) ? 0.1 : 0) -
          (P.has(o.ruler, T.cautious) ? 0.15 : 0);
        if (e.rng.next() < chance * HIST.coalitionChance) {
          side.add(ri);
          o.wars.add(id);
          o.embargo.add(foe.id);
          foe.embargo.add(ri);
          joined.push(ri);
        }
      }
    }
  e.warLog.push(day, 0, id, p.id, q.id);
  const big = p.members.length + q.members.length >= 12 || joined.length >= 2;
  if (big)
    e.event(
      "war",
      `The ${war.name} begins: the ${p.name} declares war on the ${q.name}${cause === "faith" ? ` to bring it ${e.faiths.list[p.faith]?.name ?? "the true faith"}` : cause === "liberation" ? " to free the people it holds in bondage" : ""}${joined.length ? ` (${joined.length} allies join)` : ""}`,
      [q.capital, p.capital],
      [p.id, q.id, ...joined],
      [p.ruler, q.ruler],
    );
  return war;
}

/** One side offers peace; it is accepted if the other is weary or losing. */
function sueForPeace(e: HistoryEngine, war: War, p: Polity): void {
  const mine = war.sideA.has(p.id);
  const theirs = mine ? war.wearyD : war.wearyA;
  const score = war.takenA - war.takenD;
  const winning = mine ? score > 0 : score < 0;
  if (theirs < HIST.acceptPeace && !winning) return;
  endWar(e, war, score > 1 ? 1 : score < -1 ? 2 : 3);
}

export function endWar(e: HistoryEngine, war: War, outcome: number): void {
  if (war.end >= 0) return;
  const P = e.people;
  const day = e.day;
  war.end = day;
  war.outcome = outcome;
  const truce = day + Math.round(HIST.truceYears * YEAR);
  for (const a of war.sideA)
    for (const d of war.sideD) {
      const pa = e.polities[a]!;
      const pd = e.polities[d]!;
      pa.truce.set(d, truce);
      pd.truce.set(a, truce);
      pa.embargo.delete(d);
      pd.embargo.delete(a);
    }
  for (const s of [...war.sideA, ...war.sideD]) {
    e.polities[s]!.wars.delete(war.id);
    e.polities[s]!.peaceDay = day;
  }
  // Fleets go home; sieges are lifted.
  for (const f of [...e.liveFleets]) if (f.war === war.id) recall(e, f);
  // Tribute from the loser.
  const A = e.polities[war.a]!;
  const D = e.polities[war.d]!;
  if (outcome === 1 || outcome === 2) {
    const [win, lose] = outcome === 1 ? [A, D] : [D, A];
    const t = 0.5 * lose.treasury;
    lose.treasury -= t;
    win.treasury += t;
    if (win.ruler >= 0 && lose.ruler >= 0) P.remember(lose.ruler, win.ruler, "insulted", day);
  }
  e.warLog.push(day, 1, war.id, outcome, war.takenA - war.takenD);
  if (war.battles >= 2 || war.takenA + war.takenD > 0)
    e.event(
      "peace",
      `The ${war.name} ends after ${Math.max(1, Math.round((day - war.start) / YEAR))} years: ${WAR_OUTCOMES[outcome]}` +
        (war.takenA + war.takenD
          ? ` (${war.takenA + war.takenD} habitat${war.takenA + war.takenD > 1 ? "s" : ""} changed hands)`
          : ""),
      [D.capital, A.capital],
      [war.a, war.d],
      [A.ruler, D.ruler],
    );
}

/** Monthly: weariness grows; wars whose leaders are gone, or that drag on, end. */
export function warMonth(e: HistoryEngine, war: War): void {
  if (war.end >= 0) return;
  const A = e.polities[war.a]!;
  const D = e.polities[war.d]!;
  if (A.ended >= 0 || D.ended >= 0) {
    endWar(e, war, A.ended >= 0 && D.ended < 0 ? 2 : D.ended >= 0 && A.ended < 0 ? 1 : 4);
    return;
  }
  const base = HIST.wearyRate / 12;
  war.wearyA += (base * (1 + war.takenD)) / Math.max(0.5, Math.sqrt(A.members.length) / 3);
  war.wearyD += (base * (1 + war.takenA)) / Math.max(0.5, Math.sqrt(D.members.length) / 3);
  if (war.wearyA > 1 || war.wearyD > 1 || e.day - war.start > HIST.maxWarYears * YEAR) {
    const s = war.takenA - war.takenD;
    endWar(e, war, s > 1 ? 1 : s < -1 ? 2 : 3);
  }
}

// ------------------------------------------------------------------ fleets

/** A realm at war sends its idle navy against the most valuable enemy habitat it can reach. */
function strike(e: HistoryEngine, p: Polity): void {
  if (p.navy < 2) return;
  for (const f of e.liveFleets) if (f.polity === p.id && f.mission === "strike") return;
  let best = NONE;
  let bestScore = 0;
  let base = p.capital;
  let war = -1;
  for (const qi of enemiesOf(e, p)) {
    const q = e.polities[qi]!;
    for (const h of q.members) {
      if (e.besieged[h]! >= 0) continue;
      const dv = e.dvEstimate(p.capital, h);
      const s = (Math.sqrt(e.pop[h]!) * (h === q.capital ? 2 : 1)) / (1 + (dv / 3000) ** 2);
      if (s > bestScore) {
        bestScore = s;
        best = h;
        war = atWar(e, p.id, qi)!.id;
      }
    }
  }
  if (best < 0) return;
  // Sail from the member nearest the target.
  let near = Infinity;
  for (const h of p.members) {
    const dv = e.dvEstimate(h, best);
    if (dv < near) {
      near = dv;
      base = h;
    }
  }
  const ships = Math.max(1, Math.round(p.navy * 0.7));
  const f = launch(e, p, war, ships, base, best, "strike");
  if (!f) return;
  // Drive plumes are seen by habitats of the target's realm within sensor range; then it may race a
  // fleet there. Unseen, the fleet is known only when it arrives.
  const q = e.polities[e.owner[best]!]!;
  // Cloaked fleets are not seen.
  f.seen = !edges(e, p.id).cloak && sighted(e, q, base);
  if (f.seen) hear(e, q, p, e.day);
  if (f.seen) defend(e, q, war, best);
}

/** Whether any habitat of a realm sees a launch from a habitat today. */
function sighted(e: HistoryEngine, q: Polity, from: number): boolean {
  const pos = e.positionsToday();
  const range = HIST.sensorAU * AU * tech(e, q);
  const x = pos[from * 3]!;
  const y = pos[from * 3 + 1]!;
  const z = pos[from * 3 + 2]!;
  const r2 = range * range;
  for (const h of q.members) {
    const dx = pos[h * 3]! - x;
    const dy = pos[h * 3 + 1]! - y;
    const dz = pos[h * 3 + 2]! - z;
    if (dx * dx + dy * dy + dz * dz < r2) return true;
  }
  return false;
}

/** A realm sends its navy to defend (or relieve) one of its habitats. */
function defend(e: HistoryEngine, q: Polity, war: number, best: number): void {
  if (q.navy >= 1) {
    let qb = q.capital;
    let qd = Infinity;
    for (const h of q.members) {
      const dv = e.dvEstimate(h, best);
      if (dv < qd) {
        qd = dv;
        qb = h;
      }
    }
    if (qb === best) {
      // Already home: the navy stands guard.
      const g = launch(e, q, war, Math.max(1, Math.round(q.navy * 0.8)), best, best, "defend");
      if (g) g.at = true;
    } else launch(e, q, war, Math.max(1, Math.round(q.navy * 0.8)), qb, best, "defend");
  }
}

function launch(
  e: HistoryEngine,
  p: Polity,
  war: number,
  ships: number,
  from: number,
  to: number,
  mission: Fleet["mission"],
): Fleet | null {
  const id = e.fleets.length;
  let arr = e.day;
  if (from !== to) {
    const v = e.sendFleet(from, to, p.id, ships, id);
    if (v === null) return null;
    arr = v;
  }
  p.navy -= ships;
  const admiral = p.seats[1]! >= 0 && e.people.alive(p.seats[1]!) ? p.seats[1]! : NONE;
  const f: Fleet = {
    id,
    polity: p.id,
    war,
    ships,
    admiral,
    from,
    to,
    arr,
    mission,
    seen: true,
    at: false,
    siegeSince: NONE,
    alive: true,
  };
  e.fleets.push(f);
  e.liveFleets.add(f);
  return f;
}

/** A fleet returns its ships to its navy (the voyage home is not recorded). */
function recall(e: HistoryEngine, f: Fleet): void {
  if (!f.alive) return;
  f.alive = false;
  e.liveFleets.delete(f);
  if (f.siegeSince >= 0 && e.besieged[f.to] === f.id) e.besieged[f.to] = NONE;
  const p = e.polities[f.polity]!;
  if (p.ended < 0) p.navy += f.ships;
}

/** Fleets at a habitat (alive, arrived). */
function fleetsAt(e: HistoryEngine, h: number): Fleet[] {
  const out: Fleet[] = [];
  for (const f of e.liveFleets) if (f.at && f.to === h) out.push(f);
  return out;
}

/** A fleet arrives at its target. */
export function fleetArrives(e: HistoryEngine, fid: number): void {
  const f = e.fleets[fid]!;
  if (!f.alive) return;
  const war = e.wars[f.war]!;
  if (war.end >= 0 || e.polities[f.polity]!.ended >= 0) {
    recall(e, f);
    return;
  }
  f.at = true;
  const h = f.to;
  const mine = war.sideA.has(f.polity) ? war.sideA : war.sideD;
  const foes = fleetsAt(e, h).filter((g) => g.war === f.war && !mine.has(g.polity));
  if (foes.length) {
    battle(e, war, f, foes, h);
    return;
  }
  if (f.mission === "strike") {
    const owner = e.owner[h]!;
    if (owner < 0 || mine.has(owner) || !(war.sideA.has(owner) || war.sideD.has(owner))) {
      recall(e, f);
      return;
    }
    if (e.besieged[h]! < 0) {
      e.besieged[h] = f.id;
      f.siegeSince = e.day;
      e.counters.sieges++;
      // A surprise: the realm learns of it now, and may send its navy to lift the siege.
      if (!f.seen) {
        const q = e.polities[owner]!;
        hear(e, q, e.polities[f.polity]!, e.day);
        e.counters.surprises++;
        defend(e, q, war.id, h);
      }
    }
  }
}

/** Lanchester's square law on effective strength; the loser's fleets are destroyed or flee. */
function battle(e: HistoryEngine, war: War, f: Fleet, foes: Fleet[], h: number): void {
  const P = e.people;
  const r = e.rng;
  const eff = (g: Fleet) => {
    const p = e.polities[g.polity]!;
    const adm =
      g.admiral >= 0 && P.alive(g.admiral)
        ? 1 + P.skill(g.admiral, S.martial) / 25 + (P.has(g.admiral, T.bold) ? 0.1 : 0)
        : 0.9;
    return g.ships * tech(e, p) * adm * (0.8 + 0.4 * r.next());
  };
  const home = e.owner[h]!;
  const ea = eff(f) * (f.polity === home ? 1.2 : 1);
  let ed = 0;
  for (const g of foes) ed += eff(g) * (g.polity === home ? 1.2 : 1);
  const aWins = ea >= ed;
  const ratio = aWins ? ed / Math.max(ea, 1e-9) : ea / Math.max(ed, 1e-9);
  const winnerLoss = 1 - Math.sqrt(Math.max(0, 1 - ratio * ratio));
  const loserLoss = 0.6 + 0.4 * r.next();
  const lossOf = (g: Fleet, won: boolean) => {
    const lost = Math.min(g.ships, Math.round(g.ships * (won ? winnerLoss : loserLoss)));
    g.ships -= lost;
    return lost;
  };
  const shipsA = f.ships;
  let shipsD = 0;
  for (const g of foes) shipsD += g.ships;
  const lostA = lossOf(f, aWins);
  let lostD = 0;
  for (const g of foes) lostD += lossOf(g, !aWins);
  // Admirals: the losers' may fall; survivors may come back scarred.
  const fate = (g: Fleet, won: boolean) => {
    const a = g.admiral;
    if (a < 0 || !P.alive(a)) return;
    if (r.next() < (won ? 0.05 : 0.3)) e.killPerson(a, F.battle);
    else if (r.next() < 0.3) P.addTrait(a, T.scarred);
  };
  fate(f, aWins);
  for (const g of foes) fate(g, !aWins);
  war.battles++;
  e.noteYear("battles");
  const fSide = war.sideA.has(f.polity) ? 0 : 1;
  const lead = foes[0]!;
  e.battles.push(
    e.day,
    h,
    war.id,
    f.polity,
    lead.polity,
    shipsA,
    shipsD,
    lostA,
    lostD,
    f.admiral,
    lead.admiral,
    aWins ? 0 : 1,
  );
  // Weariness from losses.
  const wA = fSide === 0 ? lostA / Math.max(1, shipsA) : lostD / Math.max(1, shipsD);
  const wD = fSide === 0 ? lostD / Math.max(1, shipsD) : lostA / Math.max(1, shipsA);
  war.wearyA += 0.15 * wA;
  war.wearyD += 0.15 * wD;
  const losers = aWins ? foes : [f];
  for (const g of losers) recall(e, g);
  if (aWins && f.mission === "strike" && f.ships > 0) fleetArrives(e, f.id);
  if (shipsA + shipsD >= 6) {
    const w = e.polities[aWins ? f.polity : lead.polity]!;
    const l = e.polities[aWins ? lead.polity : f.polity]!;
    e.event(
      "battle",
      `Battle of ${e.hname(h)}: the ${w.name} defeats the ${l.name} (${shipsA + shipsD} warships, ${lostA + lostD} lost)`,
      [h],
      [w.id, l.id],
      [f.admiral, lead.admiral],
    );
  }
}

/** Monthly: sieges grind on; an undefended habitat falls when its stores and spirit run out. */
export function siegeMonth(e: HistoryEngine, f: Fleet): void {
  if (!f.alive || f.siegeSince < 0) return;
  const h = f.to;
  const war = e.wars[f.war]!;
  const owner = e.owner[h]!;
  if (war.end >= 0 || owner < 0 || !(war.sideA.has(owner) || war.sideD.has(owner))) {
    recall(e, f);
    return;
  }
  e.unrest[h] = e.unrest[h]! + 0.02;
  aggrieve(e, h, 0.04, G.war);
  const hold =
    HIST.siegeDays *
    (0.3 + e.integrity[h]!) *
    Math.min(1.5, e.ag[h]! / HIST.foodNeed + 0.3) *
    (h === e.polities[owner]!.capital ? 1.5 : 1);
  if (e.day - f.siegeSince < hold) return;
  // The habitat falls.
  const p = e.polities[f.polity]!;
  const loser = e.polities[owner]!;
  const P = e.people;
  const cruel = p.ruler >= 0 && P.has(p.ruler, T.cruel);
  e.besieged[h] = NONE;
  e.setOwner(h, p.id);
  e.loyalty[h] = 0.3;
  aggrieve(e, h, cruel ? 0.8 : 0.4, G.war);
  if (cruel) {
    e.pop[h] = e.pop[h]! * 0.8;
    e.wealth[h] = 0;
    e.unrest[h] = e.unrest[h]! + 0.3;
  }
  if (war.sideA.has(p.id)) war.takenA++;
  else war.takenD++;
  e.counters.conquests++;
  e.noteYear("conquests");
  e.event(
    "siege",
    `${e.hname(h)} falls to the ${p.name} after a siege of ${Math.round((e.day - f.siegeSince) / 30)} months${cruel ? " and is sacked" : ""}`,
    [h],
    [p.id, loser.id],
    [p.ruler],
  );
  if (loser.ruler >= 0 && p.ruler >= 0)
    P.remember(loser.ruler, p.ruler, cruel ? "killedKin" : "annexed", e.day);
  recall(e, f);
}
