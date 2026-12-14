import { yearOfDay } from "./calendar";
import type { HistoryEngine } from "./engine";
import { G, aggrieve } from "./factions";
import { GOV } from "./govern";
import { shipNameOf } from "./names";
import { HIST } from "./params";

/**
 * Railgun relief and collisions (history-engine-design.md, incidents).
 *
 * A habitat that cannot feed itself is fed by railgun. Habitats of its own realm or an allied one
 * within railgun range fire containers of food from their surplus. Help from home earns loyalty; help
 * across a border earns the gratitude of the hungry realm's ruler.
 *
 * Sunjammers collide with habitats, more often where traffic is heavy. A foreign ship's realm may pay
 * reparations and keep the victim's goodwill, or refuse and earn a grudge. A home ship's accident is
 * blamed on the realm's neglect.
 */

/** Railgun flows of the year: day, from, to, people fed (for the map). */
export const RAIL_FIELDS = 4;

/**
 * Monthly, for a hungry habitat: food fired from neighbours with a surplus. Returns the share of the
 * habitat's need it covers.
 */
export function railRelief(e: HistoryEngine, i: number, fed: number): number {
  const n = e.pop[i]!;
  const pol = e.owner[i]!;
  if (n < 1000 || fed > 0.9 || pol < 0) return 0;
  const p = e.polities[pol]!;
  const need = (1 - fed) * n;
  let rem = need;
  const L = e.lanes;
  const donors = e.neighbours(i);
  for (let s = L.start[i]!; s < L.start[i + 1]!; s++) donors.push(L.other(L.list[s]!, i));
  for (const j of donors) {
    if (rem <= 0) break;
    const q = e.owner[j]!;
    if (q < 0 || (q !== pol && !p.allies.has(q)) || e.besieged[j]! >= 0) continue;
    const surplus = (e.ag[j]! / HIST.foodNeed - HIST.reliefKeep) * e.pop[j]!;
    if (surplus <= 0 || e.dvEstimate(i, j) > HIST.railDv) continue;
    const give = Math.min(rem, 0.5 * surplus);
    if (give < 100) continue;
    rem -= give;
    e.wealth[j] = Math.max(0, e.wealth[j]! - (0.05 * give) / Math.max(e.pop[j]!, 1));
    e.rail.push(e.day, j, i, Math.round(give));
    if (q === pol) e.loyalty[i] = Math.min(1, e.loyalty[i]! + 0.02);
    else {
      const Q = e.polities[q]!;
      if (p.ruler >= 0 && Q.ruler >= 0 && give > 0.2 * n)
        e.people.remember(p.ruler, Q.ruler, "helped", e.day);
      if (give > HIST.reliefNotable && !e.reliefNoted.has(i)) {
        e.reliefNoted.add(i);
        e.event(
          "relief",
          `The railguns of ${e.hname(j)} feed ${Math.round(give / 1000)} thousand hungry on ${e.hname(i)}, sent by the ${Q.name} to their allies of the ${p.name}`,
          [j, i],
          [q, pol],
          [Q.ruler, p.ruler],
        );
      }
    }
  }
  return (need - rem) / n;
}

/** Yearly: sunjammers ram habitats, more where trade is heavy. */
export function collisionYear(e: HistoryEngine): void {
  e.reliefNoted.clear();
  // Flows older than a year are of no use to the map.
  const keep = e.rail.findIndex((x, k) => k % 4 === 0 && x >= e.day - 365);
  if (keep > 0) e.rail.splice(0, keep);
  else if (keep < 0) e.rail.length = 0;
  let total = 0;
  let count = 0;
  for (let i = 0; i < e.n; i++)
    if (e.owner[i]! >= 0) {
      total += e.tradeShare[i]!;
      count++;
    }
  const mean = total / Math.max(count, 1);
  if (mean <= 0) return;
  const r = e.rng;
  const P = e.people;
  const L = e.lanes;
  for (let i = 0; i < e.n; i++) {
    const vp = e.owner[i]!;
    if (vp < 0) continue;
    const chance = Math.min(0.02, (HIST.collisionChance * e.tradeShare[i]!) / mean);
    if (r.next() > chance) continue;
    // The culprit sails from a trading partner.
    const deg = L.start[i + 1]! - L.start[i]!;
    const from = deg > 0 ? L.other(L.list[L.start[i]! + Math.floor(r.next() * deg)]!, i) : -1;
    const cp = from >= 0 ? e.owner[from]! : -1;
    const sev = r.next() ** 2;
    const share = 0.005 + 0.1 * sev;
    const loss = e.pop[i]! * share;
    e.pop[i] = e.pop[i]! - loss;
    e.integrity[i] = e.integrity[i]! * (1 - (0.03 + 0.2 * sev));
    e.counters.collisions = (e.counters.collisions ?? 0) + 1;
    const V = e.polities[vp]!;
    if (cp < 0 || cp === vp) {
      aggrieve(e, i, 0.2 + 0.4 * sev, G.neglect);
      if (loss > HIST.collisionNotable)
        e.event(
          "collision",
          `A sunjammer of the ${V.name} rams ${e.hname(i)}; ${Math.round(loss / 1000)} thousand die, and its people blame the realm's neglect`,
          [i],
          [vp],
        );
      continue;
    }
    const C = e.polities[cp]!;
    const friends = V.ruler >= 0 && C.ruler >= 0 && P.opinion(C.ruler, V.ruler, e.day) > 10;
    const pays = GOV[C.gov].coop > 0.6 || friends;
    if (pays) {
      const amount = Math.min(C.treasury, 0.05 * C.income * (0.3 + sev));
      C.treasury -= amount;
      V.treasury += amount;
      if (V.ruler >= 0 && C.ruler >= 0) P.remember(V.ruler, C.ruler, "helped", e.day);
    } else {
      if (V.ruler >= 0 && C.ruler >= 0) P.remember(V.ruler, C.ruler, "insulted", e.day);
      e.unrest[i] = e.unrest[i]! + 0.1 * sev;
    }
    if (loss > HIST.collisionNotable) {
      // A ship of the culprit's merchant fleet, if it has one, is lost.
      const ships = e.market.ships;
      const k = ships.findIndex((s) => s.polity === cp);
      const name = k >= 0 ? ships[k]!.name : shipNameOf(yearOfDay(e.day), i);
      const captain = k >= 0 ? `, Captain ${ships[k]!.captain}` : "";
      if (k >= 0) ships.splice(k, 1);
      e.event(
        "collision",
        `The sunjammer ${name} of the ${C.name}${captain}, rams ${e.hname(i)}: ${Math.round(loss / 1000)} thousand dead; the ${C.name} ${pays ? "pays reparations" : "refuses blame"}`,
        [i],
        [vp, cp],
        [V.ruler, C.ruler],
      );
    }
  }
}
