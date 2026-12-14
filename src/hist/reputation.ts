import { DAYS_PER_YEAR } from "./calendar";
import type { HistoryEngine } from "./engine";
import { CATEGORY_OF } from "./goods";
import { atWar } from "./war";
import { standingFrom, type Standing } from "./liveState";

export type { Standing, StandingLabel } from "./liveState";

/**
 * The captain's reputation with each realm (history-engine-design.md §13): trust and suspicion, 0–1.
 *
 * The baseline is how the realm regards the captain's flag: the realm the captain serves. Its own
 * people trust the captain. Others regard the captain as their ruler regards the flag's ruler. Allies
 * add trust, embargoes and wars add suspicion. Deeds add offsets that fade over a few years:
 *
 * - docking earns a little of the host's trust, but its enemies grow suspicious;
 * - landing food where people go hungry earns gratitude;
 * - trading with a realm's enemy at war is noticed.
 *
 * A realm refuses the captain's ship when it suspects the captain much more than it trusts them. When
 * a realm of weight closes or opens its ports to the captain, the chronicle says so.
 */

/** Offsets fade with this time constant (days). */
const FADE = 3 * DAYS_PER_YEAR;

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);

export class Reputation {
  /** Offsets by realm: value and the day it was last set. */
  readonly trust = new Map<number, number>();
  readonly trustDay = new Map<number, number>();
  readonly suspicion = new Map<number, number>();
  readonly suspicionDay = new Map<number, number>();
  /** Realms whose ports were last known closed to the captain. */
  readonly refusing = new Set<number>();
  /** Bumped on every deed (the UI recolours the standing map). */
  version = 0;

  constructor(readonly captain: number) {}
}

/** The captain's flag: the realm they serve, or the one holding their home if it has fallen (−1: none). */
export function flagOf(e: HistoryEngine): number {
  const R = e.reputation;
  if (!R) return -1;
  const P = e.people;
  const p = P.polity[R.captain]!;
  if (p >= 0 && e.polities[p]!.ended < 0) return p;
  return e.owner[P.home[R.captain]!]!;
}

function offset(map: Map<number, number>, days: Map<number, number>, q: number, day: number): number {
  const v = map.get(q);
  return v === undefined ? 0 : v * Math.exp(-Math.max(0, day - days.get(q)!) / FADE);
}

function add(map: Map<number, number>, days: Map<number, number>, q: number, d: number, day: number): void {
  map.set(q, Math.max(-1, Math.min(1, offset(map, days, q, day) + d)));
  days.set(q, day);
}

export function standingOf(e: HistoryEngine, q: number): Standing {
  const R = e.reputation!;
  const day = e.day;
  const flag = flagOf(e);
  let trust: number;
  let suspicion: number;
  const Q = e.polities[q]!;
  if (q === flag) {
    trust = 0.7;
    suspicion = 0.05;
  } else if (flag < 0) {
    trust = 0.3;
    suspicion = 0.3;
  } else {
    const F = e.polities[flag]!;
    const op = Q.ruler >= 0 && F.ruler >= 0 ? e.people.opinion(Q.ruler, F.ruler, day) / 100 : 0;
    trust = 0.3 + 0.35 * Math.max(0, op) + (Q.allies.has(flag) ? 0.15 : 0) + (Q.pacts.has(flag) ? 0.05 : 0);
    suspicion = 0.15 + 0.4 * Math.max(0, -op) + (Q.embargo.has(flag) ? 0.25 : 0);
    if (atWar(e, q, flag)) suspicion = Math.max(suspicion, 0.85);
  }
  trust = clamp01(trust + offset(R.trust, R.trustDay, q, day));
  suspicion = clamp01(suspicion + offset(R.suspicion, R.suspicionDay, q, day));
  return standingFrom(trust, suspicion);
}

/** Whether a habitat lets the captain dock (empty habitats always do). */
export function canDock(e: HistoryEngine, h: number): boolean {
  const q = e.owner[h]!;
  return q < 0 || !e.reputation || standingOf(e, q).welcome;
}

/** Enemies at war of realm q. */
function enemiesOf(e: HistoryEngine, q: number): number[] {
  const out: number[] = [];
  for (const w of e.polities[q]!.wars) {
    const war = e.wars[w]!;
    for (const x of war.sideA.has(q) ? war.sideD : war.sideA) if (e.polities[x]!.ended < 0) out.push(x);
  }
  return out;
}

/** The captain docked at a habitat. */
export function onDock(e: HistoryEngine, h: number): void {
  const R = e.reputation;
  const q = e.owner[h]!;
  if (!R || q < 0) return;
  add(R.trust, R.trustDay, q, 0.04, e.day);
  for (const x of enemiesOf(e, q)) add(R.suspicion, R.suspicionDay, x, 0.06, e.day);
  R.version++;
  noteRefusals(e);
}

/**
 * The captain traded at a habitat: bought (units > 0) or sold (units < 0) a good. Selling food where
 * people go hungry earns gratitude; any trade with a realm at war is noticed by its enemies.
 */
export function onTrade(e: HistoryEngine, h: number, good: number, units: number): void {
  const R = e.reputation;
  const q = e.owner[h]!;
  if (!R || q < 0) return;
  const tonnes = Math.abs(units);
  if (units < 0 && CATEGORY_OF[good] === 0 && e.market.foodIn[h]! + e.ag[h]! / 0.45 < 1 && e.pop[h]! > 0) {
    const share = Math.min(1, (tonnes / (e.pop[h]! * 0.04)) * 10);
    add(R.trust, R.trustDay, q, 0.02 + 0.1 * share, e.day);
  }
  for (const x of enemiesOf(e, q))
    add(R.suspicion, R.suspicionDay, x, Math.min(0.1, 0.01 + tonnes / 20000), e.day);
  R.version++;
  noteRefusals(e);
}

/** Monthly: realms of weight that close or open their ports to the captain are chronicled. */
export function noteRefusals(e: HistoryEngine): void {
  const R = e.reputation;
  if (!R) return;
  const name = e.people.name(R.captain);
  const seen = new Set<number>([...R.trust.keys(), ...R.suspicion.keys(), ...R.refusing]);
  const flag = flagOf(e);
  if (flag >= 0) for (const x of enemiesOf(e, flag)) seen.add(x);
  for (const q of seen) {
    const Q = e.polities[q]!;
    if (Q.ended >= 0) {
      R.refusing.delete(q);
      continue;
    }
    const closed = !standingOf(e, q).welcome;
    if (closed === R.refusing.has(q)) continue;
    if (closed) R.refusing.add(q);
    else R.refusing.delete(q);
    R.version++;
    if (Q.members.length >= 3)
      e.event(
        "captain",
        closed
          ? `The ${Q.name} closes its ports to Captain ${name}`
          : `The ${Q.name} opens its ports to Captain ${name} again`,
        [Q.capital],
        [q],
        [R.captain],
      );
  }
}
