import { DAYS_PER_YEAR } from "./calendar";
import type { HistoryEngine, Polity } from "./engine";
import { G, aggrieve } from "./factions";
import { GOV, GOVERNMENTS, type Government } from "./govern";
import { HIST } from "./params";
import { S, T } from "./people";
import { COURT, DIPLO } from "./record";
import { hasAcademy } from "./scholars";
import { atWar } from "./war";

/**
 * The remaining acts of courts (history-engine-design.md §5.4): vassals and their tribute, buying a
 * habitat, blockades, reform of the government, the laws on slavery, research commissions, bribes and
 * sabotage. Each is an option of the council, weighed by the ruler's traits and goals like the rest.
 *
 * - **Vassals**: a strong realm makes a small neighbour its vassal. The vassal keeps its ruler and
 *   habitats, pays a tenth of its income each year and fights in its overlord's wars (they are allied).
 *   It throws off the yoke when its ruler hates the overlord and dares, and may in time be absorbed.
 * - **Buying a habitat**: a rich realm buys a small habitat of a neighbour whose ruler is greedy or poor.
 * - **Blockade**: at war, a realm with the stronger navy closes an enemy habitat's lanes for a year:
 *   no trade, no merchants, no food in.
 * - **Reform**: a secure ruler changes the government to one of their liking: legitimacy and unrest pay.
 * - **Slavery**: a ruler may outlaw slavery where the faith allows it, or allow it where it is abhorred.
 * - **Research**: a realm with an academy commissions research on a forgotten art (farms, forges, hull
 *   repair); after years its scholars succeed or fail.
 * - **Bribes**: gold to a greedy foreign ruler, to lift an embargo or win a trade pact.
 * - **Sabotage**: the spymaster's agents wreck the works of a rival's habitat; if caught, it is an
 *   insult that is remembered.
 */

const YEAR = DAYS_PER_YEAR;

/** Research subjects. */
export const RESEARCH = ["farms", "forges", "hulls"] as const;

/** Whether a realm allows slavery: by its law, or (with no law of its own) by its faith. */
export function allowsSlavery(e: HistoryEngine, p: Polity): boolean {
  return p.slavery >= 0 ? p.slavery === 0 : e.faiths.is(p.faith, "slavery", 0);
}

/** Whether it abhors it: outlawed by law, or abhorred by its faith with no law of its own. */
export function abhorsSlavery(e: HistoryEngine, p: Polity): boolean {
  return p.slavery >= 0 ? p.slavery === 1 : e.faiths.is(p.faith, "slavery", 1);
}

/** A habitat cut off from trade: besieged, quarantined or blockaded. */
export function cutOff(e: HistoryEngine, h: number): boolean {
  return e.besieged[h]! >= 0 || e.blockadeUntil[h]! > e.day || e.quarantined(h);
}

function who(e: HistoryEngine, x: number): string {
  return e.people.name(x);
}

/** Realms bordering p (owners of its members' neighbours), alive and ruled. */
function borderRealms(e: HistoryEngine, p: Polity): number[] {
  const out = new Set<number>();
  for (const h of p.members.slice(0, 24))
    for (const j of e.neighbours(h).slice(0, 8)) {
      const q = e.owner[j]!;
      if (q >= 0 && q !== p.id && e.polities[q]!.ruler >= 0) out.add(q);
    }
  return [...out];
}

export function courtOptions(
  e: HistoryEngine,
  p: Polity,
  opts: { u: number; run: () => void }[],
  has: (t: number) => number,
  goal: (g: "expand" | "enrich" | "build" | "learn" | "dynasty" | "unite" | "secure" | "avenge") => number,
  income: number,
): void {
  const P = e.people;
  const r = e.rng;
  const day = e.day;
  const x = p.ruler;
  // The court weighs these acts once a season.
  if (x < 0 || (Math.floor(day / 30) + p.id) % 3 !== 0) return;
  const notable = p.members.length >= 5;
  // Years pass between dealings with the same realm.
  const fresh = (qi: number) => day - (p.deals.get(qi) ?? -1e9) >= HIST.dealYears * YEAR;
  const near = borderRealms(e, p).filter(fresh);

  // Vassalise a small neighbour.
  if (p.overlord < 0 && p.members.length >= 4)
    for (const qi of near.slice(0, 3)) {
      const q = e.polities[qi]!;
      if (q.overlord >= 0 || q.members.length > 4 || q.population * 4 > p.population) continue;
      if (q.vassals > 0 || atWar(e, p.id, qi)) continue;
      opts.push({
        u:
          0.25 * has(T.ambitious) +
          0.15 * has(T.charismatic) +
          0.3 * (goal("expand") + goal("unite")) -
          0.15 * has(T.content) -
          0.25,
        run: () => vassalise(e, p, q),
      });
      break;
    }

  // Buy a habitat of a neighbour.
  if (p.treasury > 2 * income && p.members.length >= 2)
    for (const qi of near.slice(0, 3)) {
      const q = e.polities[qi]!;
      if (q.members.length < 3 || atWar(e, p.id, qi) || q.overlord === p.id) continue;
      const h = q.members.find(
        (m) =>
          m !== q.capital &&
          e.pop[m]! < 0.3 * q.population &&
          e.neighbours(m).some((j) => e.owner[j] === p.id),
      );
      if (h === undefined) continue;
      opts.push({
        u: 0.2 * has(T.greedy) + 0.3 * goal("expand") + 0.2 * goal("enrich") - 0.1 * has(T.cautious) - 0.2,
        run: () => buyHabitat(e, p, q, h, income),
      });
      break;
    }

  // Blockade an enemy habitat.
  if (p.wars.size && p.navy >= 4 && day - p.blockadeDay > YEAR) {
    let target = -1;
    for (const w of p.wars) {
      const war = e.wars[w]!;
      const them = war.sideA.has(p.id) ? war.sideD : war.sideA;
      for (const qi of them) {
        const q = e.polities[qi]!;
        if (q.ended >= 0 || q.navy * 2 > p.navy) continue;
        const h = q.members.find((m) => e.blockadeUntil[m]! <= day && e.besieged[m]! < 0 && m !== q.capital);
        if (h !== undefined) {
          target = h;
          break;
        }
      }
      if (target >= 0) break;
    }
    if (target >= 0) {
      const h = target;
      opts.push({
        u: 0.25 + 0.2 * has(T.cautious) + 0.15 * has(T.patient) - 0.15 * has(T.bold),
        run: () => {
          p.blockadeDay = day;
          blockade(e, p, h);
        },
      });
    }
  }

  // Reform the government.
  if (
    day - p.founded > 20 * YEAR &&
    day - p.reformDay > 60 * YEAR &&
    p.legitimacy > 0.65 &&
    p.members.length >= 3
  ) {
    const want = preferredGov(e, x);
    if (want !== p.gov)
      opts.push({
        u: 0.15 * has(T.ambitious) + 0.15 * has(T.bold) - 0.25 * has(T.traditional) - 0.8,
        run: () => reform(e, p, want, notable),
      });
  }

  // The law on slavery.
  if (day - p.slaveryDay > 25 * YEAR) {
    if (allowsSlavery(e, p))
      opts.push({
        u: 0.45 * has(T.merciful) + 0.2 * has(T.honourable) - 0.3 * has(T.greedy) - 0.3 * has(T.cruel) - 0.7,
        run: () => slaveryLaw(e, p, 1, notable),
      });
    else if (P.has(x, T.cruel) && P.has(x, T.greedy))
      opts.push({
        u: 0.2 * has(T.cruel) + 0.2 * has(T.greedy) - 0.3 * has(T.merciful) - 0.7,
        run: () => slaveryLaw(e, p, 0, notable),
      });
  }

  // Commission research.
  if (p.research < 0 && p.treasury > 1.5 * income && hasAcademy(e, p.id))
    opts.push({
      u: 0.3 * has(T.curious) + 0.4 * goal("learn") + 0.2 * goal("build") - 0.1 * has(T.greedy) - 0.2,
      run: () => {
        p.treasury -= 1.5 * income;
        let integ = 0;
        for (const h of p.members) integ += e.integrity[h]!;
        integ /= p.members.length;
        p.research = integ < 0.5 ? 2 : r.next() < 0.5 ? 0 : 1;
        p.researchDue = day + Math.round((3 + 5 * r.next()) * YEAR);
        e.courtLog.push(day, COURT.research, p.id, p.research, 0, 0);
      },
    });
  if (p.research >= 0 && day >= p.researchDue) research(e, p, notable);

  // Bribes and sabotage toward a neighbour.
  for (const qi of near.slice(0, 2)) {
    const q = e.polities[qi]!;
    const y = q.ruler;
    if (y < 0) continue;
    const blocked = p.embargo.has(qi) || q.embargo.has(p.id);
    if (P.has(y, T.greedy) && p.treasury > income && (blocked || !p.pacts.has(qi)))
      opts.push({
        u:
          0.15 +
          (blocked ? 0.3 : 0) +
          0.2 * goal("enrich") +
          0.15 * has(T.greedy) -
          0.2 * has(T.honourable) -
          0.45,
        run: () => bribe(e, p, q, income, blocked),
      });
    const spy = p.seats[2]!;
    const op = P.opinion(x, y, day);
    if (
      spy >= 0 &&
      P.alive(spy) &&
      (op < -20 || p.goalTarget === qi) &&
      !atWar(e, p.id, qi) &&
      day - p.sabotageDay > 15 * YEAR
    )
      opts.push({
        u:
          -op / 200 +
          0.3 * (p.goalTarget === qi ? 1 : 0) +
          0.2 * has(T.treacherous) +
          0.15 * has(T.wrathful) -
          0.25 * has(T.honourable) -
          0.5,
        run: () => {
          p.sabotageDay = day;
          sabotage(e, p, q, spy);
        },
      });
  }
}

function preferredGov(e: HistoryEngine, x: number): Government {
  const P = e.people;
  const w: [Government, number][] = [
    ["hegemony", 0.2 + (P.has(x, T.ambitious) ? 1 : 0) + (P.has(x, T.cruel) ? 0.5 : 0)],
    ["syndicate", 0.2 + (P.has(x, T.greedy) ? 1 : 0)],
    ["league", 0.2 + (P.has(x, T.greedy) ? 0.5 : 0) + (P.has(x, T.trusting) ? 0.5 : 0)],
    ["creed", 0.2 + (P.has(x, T.zealous) ? 1.2 : 0)],
    ["commonwealth", 0.2 + (P.has(x, T.generous) ? 0.8 : 0) + (P.has(x, T.content) ? 0.4 : 0)],
    ["directorate", 0.2 + (P.has(x, T.curious) ? 0.8 : 0) + (P.has(x, T.cautious) ? 0.4 : 0)],
  ];
  return w.reduce((a, b) => (b[1] > a[1] ? b : a))[0];
}

function vassalise(e: HistoryEngine, p: Polity, q: Polity): void {
  const P = e.people;
  const x = p.ruler;
  const y = q.ruler;
  const hasY = (t: number) => (P.has(y, t) ? 1 : 0);
  p.deals.set(q.id, e.day);
  q.deals.set(p.id, e.day);
  const weak = Math.min(1, p.population / Math.max(1, 10 * q.population));
  const yields =
    0.3 * hasY(T.cautious) +
    0.2 * hasY(T.content) -
    0.3 * hasY(T.bold) -
    0.2 * hasY(T.ambitious) +
    P.opinion(y, x, e.day) / 150 +
    0.35 * weak +
    0.3 * e.rng.next();
  if (yields < 0.4) {
    P.remember(y, x, "insulted", e.day);
    if (p.members.length >= 5)
      e.event(
        "diplomacy",
        `${who(e, y)} of the ${q.name} refuses to bend the knee to the ${p.name}`,
        [q.capital, p.capital],
        [q.id, p.id],
        [y, x],
      );
    return;
  }
  q.overlord = p.id;
  q.vassalSince = e.day;
  p.vassals++;
  p.allies.add(q.id);
  q.allies.add(p.id);
  e.diplo.push(e.day, DIPLO.vassal, p.id, q.id);
  P.remember(y, x, "insulted", e.day);
  e.event(
    "diplomacy",
    `The ${q.name} becomes a vassal of the ${p.name}: ${who(e, y)} swears fealty to ${who(e, x)}`,
    [q.capital, p.capital],
    [p.id, q.id],
    [x, y],
  );
}

/** Yearly, for every vassal: tribute; and the yoke thrown off, or the vassal absorbed. */
export function vassalYear(e: HistoryEngine): void {
  const P = e.people;
  for (const q of e.polities) {
    if (q.ended >= 0 || q.overlord < 0) continue;
    const p = e.polities[q.overlord]!;
    const free = (how: string) => {
      q.overlord = -1;
      p.vassals = Math.max(0, p.vassals - 1);
      e.diplo.push(e.day, DIPLO.vassalFreed, p.id, q.id);
      if (how)
        e.event(
          "diplomacy",
          how,
          [q.capital, p.capital],
          [q.id, p.id],
          [q.ruler, p.ruler].filter((z) => z >= 0),
        );
    };
    if (p.ended >= 0) {
      free("");
      continue;
    }
    const tribute = HIST.tribute * q.income;
    const paid = Math.min(Math.max(0, q.treasury), tribute);
    q.treasury -= paid;
    p.treasury += paid;
    const x = p.ruler;
    const y = q.ruler;
    if (x < 0 || y < 0) continue;
    const op = P.opinion(y, x, e.day);
    const dares =
      (P.has(y, T.bold) ? 0.3 : 0) + (P.has(y, T.ambitious) ? 0.3 : 0) + (p.wars.size ? 0.3 : 0) - op / 100;
    if (op < -20 && e.rng.next() < 0.1 * dares) {
      free(`${who(e, y)} of the ${q.name} throws off the yoke of the ${p.name}`);
      p.allies.delete(q.id);
      q.allies.delete(p.id);
      q.embargo.add(p.id);
      P.remember(x, y, "brokePact", e.day);
      continue;
    }
    // A long and willing vassalage ends in union.
    if (e.day - q.vassalSince > 30 * YEAR && op > 30 && e.rng.next() < 0.1) {
      const n = q.members.length;
      free("");
      e.closeReign(q, 5);
      for (const h of [...q.members]) e.setOwner(h, p.id);
      e.diplo.push(e.day, DIPLO.joined, p.id, q.id);
      P.polity[y] = p.id;
      e.event(
        "annexation",
        `After ${Math.round((e.day - q.vassalSince) / YEAR)} years as its vassal, the ${q.name} joins the ${p.name}${n > 1 ? ` with its ${n} habitats` : ""}`,
        [q.capital, p.capital],
        [p.id, q.id],
        [x, y],
      );
    }
  }
}

function buyHabitat(e: HistoryEngine, p: Polity, q: Polity, h: number, income: number): void {
  const P = e.people;
  const y = q.ruler;
  const price = Math.min(
    p.treasury,
    Math.max(0.5 * income, 3 * e.pop[h]! * e.yieldOf(h) * q.tax + 0.2 * income),
  );
  p.deals.set(q.id, e.day);
  q.deals.set(p.id, e.day);
  const sells =
    (P.has(y, T.greedy) ? 0.35 : 0) +
    (q.treasury < 0.3 * q.income ? 0.3 : 0) +
    P.opinion(y, p.ruler, e.day) / 150 -
    (P.has(y, T.traditional) ? 0.3 : 0) +
    0.3 * e.rng.next();
  if (sells < 0.45) return;
  p.treasury -= price;
  q.treasury += price;
  e.setOwner(h, p.id);
  e.loyalty[h] = 0.5;
  aggrieve(e, h, 0.15, G.distance);
  e.courtLog.push(e.day, COURT.bought, p.id, q.id, h, 0);
  if (e.pop[h]! > 50000 || p.members.length >= 8)
    e.event(
      "annexation",
      `The ${p.name} buys ${e.hname(h)} from the ${q.name}`,
      [h],
      [p.id, q.id],
      [p.ruler, y],
    );
}

function blockade(e: HistoryEngine, p: Polity, h: number): void {
  e.blockadeUntil[h] = e.day + YEAR;
  e.blockadeBy[h] = p.id;
  p.navy = Math.max(0, p.navy - 1);
  const o = e.owner[h]!;
  aggrieve(e, h, 0.2, G.war);
  e.courtLog.push(e.day, COURT.blockade, p.id, o, h, 0);
  if (e.pop[h]! > 100000)
    e.event("siege", `The navy of the ${p.name} blockades ${e.hname(h)}`, [h], [p.id, o], []);
}

/** Monthly, for a blockaded habitat: the blockade holds while the blockader is at war with its owner. */
export function blockadeHolds(e: HistoryEngine, h: number): boolean {
  if (e.blockadeUntil[h]! <= e.day) return false;
  const by = e.blockadeBy[h]!;
  const o = e.owner[h]!;
  if (o < 0 || by < 0 || e.polities[by]!.ended >= 0 || !atWar(e, by, o)) {
    e.blockadeUntil[h] = -1;
    e.blockadeBy[h] = -1;
    return false;
  }
  return true;
}

function reform(e: HistoryEngine, p: Polity, gov: Government, notable: boolean): void {
  const old = p.gov;
  p.gov = gov;
  p.reformDay = e.day;
  p.legitimacy -= 0.15;
  for (const h of p.members) e.unrest[h] = e.unrest[h]! + 0.05;
  e.courtLog.push(e.day, COURT.reform, p.id, GOVERNMENTS.indexOf(old), GOVERNMENTS.indexOf(gov), 0);
  if (notable)
    e.event(
      "reform",
      `${who(e, p.ruler)} reforms the ${p.name}: the ${GOV[old].label.toLowerCase()} becomes a ${GOV[gov].label.toLowerCase()}`,
      [p.capital],
      [p.id],
      [p.ruler],
    );
}

function slaveryLaw(e: HistoryEngine, p: Polity, law: 0 | 1, notable: boolean): void {
  p.slavery = law;
  p.slaveryDay = e.day;
  e.courtLog.push(e.day, law ? COURT.abolished : COURT.allowedSlavery, p.id, 0, 0, 0);
  if (law === 0) {
    p.legitimacy -= 0.05;
    for (const h of p.members) aggrieve(e, h, 0.05, G.taxes);
  }
  if (notable)
    e.event(
      "slavery",
      law
        ? `${who(e, p.ruler)} outlaws slavery in the ${p.name}; the slaves are freed`
        : `${who(e, p.ruler)} allows slavery in the ${p.name}, though its faith abhors it`,
      [p.capital],
      [p.id],
      [p.ruler],
    );
}

function research(e: HistoryEngine, p: Polity, notable: boolean): void {
  const P = e.people;
  const kind = p.research;
  p.research = -1;
  const sch = p.seats[3]!;
  const skill = sch >= 0 && P.alive(sch) ? P.skill(sch, S.learning) : 5;
  const ok = e.rng.next() < 0.35 + skill / 40;
  e.courtLog.push(e.day, COURT.researched, p.id, kind, ok ? 1 : 0, 0);
  if (!ok) return;
  for (const h of p.members) {
    if (kind === 0) e.potAg[h] = Math.min(1.8, e.potAg[h]! * 1.08);
    else if (kind === 1) e.potIn[h] = Math.min(1.5, e.potIn[h]! * 1.08);
    else e.integrity[h] = Math.min(1, e.integrity[h]! + 0.15);
  }
  if (notable)
    e.event(
      "scholars",
      `The scholars of the ${p.name} rediscover a forgotten art of ${RESEARCH[kind]}${sch >= 0 ? `, led by ${who(e, sch)}` : ""}`,
      [p.capital],
      [p.id],
      sch >= 0 ? [sch] : [],
    );
}

function bribe(e: HistoryEngine, p: Polity, q: Polity, income: number, blocked: boolean): void {
  const P = e.people;
  const gold = 0.5 * income;
  p.treasury -= gold;
  q.treasury += gold;
  p.deals.set(q.id, e.day);
  q.deals.set(p.id, e.day);
  P.remember(q.ruler, p.ruler, "helped", e.day);
  e.courtLog.push(e.day, COURT.bribe, p.id, q.id, blocked ? 1 : 0, 0);
  if (blocked) {
    q.embargo.delete(p.id);
    p.embargo.delete(q.id);
    e.diplo.push(e.day, DIPLO.embargoLifted, q.id, p.id);
  } else {
    p.pacts.add(q.id);
    q.pacts.add(p.id);
    e.diplo.push(e.day, DIPLO.pact, p.id, q.id);
  }
}

function sabotage(e: HistoryEngine, p: Polity, q: Polity, spy: number): void {
  const P = e.people;
  const r = e.rng;
  const theirs = q.seats[2]!;
  const guard = theirs >= 0 && P.alive(theirs) ? P.skill(theirs, S.intrigue) : 3;
  p.deals.set(q.id, e.day);
  const h = q.members[Math.floor(r.next() * Math.min(q.members.length, 6))]!;
  const done = r.next() < 0.5 + (P.skill(spy, S.intrigue) - guard) / 30;
  if (done) {
    e.integrity[h] = e.integrity[h]! * 0.85;
    e.ind[h] = e.ind[h]! * 0.9;
    q.navy = Math.max(0, q.navy - (r.next() < 0.3 ? 1 : 0));
  }
  const caught = r.next() < 0.25 + guard / 40;
  e.courtLog.push(e.day, COURT.sabotage, p.id, q.id, h, (done ? 1 : 0) + (caught ? 2 : 0));
  if (!caught) return;
  P.remember(q.ruler, p.ruler, "insulted", e.day);
  q.embargo.add(p.id);
  if (q.members.length >= 5 || p.members.length >= 5)
    e.event(
      "plot",
      `Agents of the ${p.name} are caught ${done ? "after wrecking" : "plotting to wreck"} the works of ${e.hname(h)}; the ${q.name} closes its ports to them`,
      [h],
      [q.id, p.id],
      [spy, q.ruler],
    );
}
