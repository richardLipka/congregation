import type { Ephemeris } from "../sim/ephemeris";
import type { World } from "../sim/generator";
import { NameGenerator } from "../sim/names";
import { Rng } from "../sim/rng";
import { Baubles } from "./baubles";
import { HistoryEngine } from "./engine";
import { Faiths } from "./faith";
import { Guilds } from "./guilds";
import { Lanes } from "./lanes";
import { Outlaws } from "./outlaws";
import { People } from "./people";
import { Plagues } from "./plague";
import { EventQueue } from "./queue";
import { Scholars } from "./scholars";
import { Market } from "./market";
import { Factions } from "./factions";
import { Reputation } from "./reputation";
import { packSnapshot, restore, snapshot, unpackSnapshot } from "./snapshot";
import { TransferService } from "./transfer";

/**
 * Keyframes (history-engine-design.md §13, milestone 8): the history engine's whole state on a day,
 * written every few decades of a recorded history (public/history/w{seed}-{count}/key-{year}.bin.gz).
 * The game restores the nearest keyframe before the year the player starts in and runs the engine on
 * from there; a restored engine continues exactly as the one that wrote it.
 */

/** Every class whose instances live in the engine's state, in a fixed order (the snapshot's tags). */
export const CLASSES = [
  HistoryEngine,
  Baubles,
  Faiths,
  Guilds,
  Lanes,
  Outlaws,
  People,
  Plagues,
  EventQueue,
  Scholars,
  Market,
  Factions,
  Reputation,
  TransferService,
  Rng,
  NameGenerator,
];

/**
 * Keyframe spacing: every 50 years, and every 25 from year 500, where the engine is slow (about 110
 * days a second at 10,000 habitats). The live game then catches up at most 24 years late in the
 * history: under about a minute and a half, and about half that on average.
 */
export const KEYFRAME_YEARS = 50;
export const KEYFRAME_LATE = { from: 500, every: 25 };

export function keyframeName(year: number): string {
  return `key-${String(year).padStart(3, "0")}.bin.gz`;
}

/** Years with a keyframe in a history of `years` years (see KEYFRAME_YEARS), and the last. */
export function keyframeYears(years: number): number[] {
  const out: number[] = [];
  for (let y = KEYFRAME_YEARS; y < years; y += y >= KEYFRAME_LATE.from ? KEYFRAME_LATE.every : KEYFRAME_YEARS)
    out.push(y);
  out.push(years);
  return out;
}

/** The latest keyframe year at or before a year (0: none, start from the landing). */
export function keyframeBefore(year: number, years: number): number {
  let best = 0;
  for (const y of keyframeYears(years)) if (y <= year) best = y;
  return best;
}

/**
 * Output logs the engine only appends to: a keyframe stores them empty, with their lengths (the record
 * has their contents). Each names the record section (or index list) it fills, and how many entries of
 * that section one element of the log makes.
 */
type Holder = Record<string, unknown>;
const LOGS: {
  name: string;
  get: (e: HistoryEngine) => [Holder, string];
  per?: (e: HistoryEngine) => number;
}[] = [
  { name: "events", get: (e) => [e as unknown as Holder, "events"] },
  { name: "stats", get: (e) => [e as unknown as Holder, "stats"] },
  { name: "pop.year", get: (e) => [e as unknown as Holder, "popYears"], per: (e) => e.n },
  { name: "lane.year", get: (e) => [e as unknown as Holder, "laneYears"], per: (e) => e.lanes.count },
  { name: "owner.log", get: (e) => [e as unknown as Holder, "ownerLog"] },
  { name: "diplo", get: (e) => [e as unknown as Holder, "diplo"] },
  { name: "battle", get: (e) => [e as unknown as Holder, "battles"] },
  { name: "radio", get: (e) => [e as unknown as Holder, "radioLog"] },
  { name: "blight", get: (e) => [e as unknown as Holder, "blightLog"] },
  { name: "bauble.open", get: (e) => [e.baubles as unknown as Holder, "openings"] },
  {
    name: "bauble.conf",
    get: (e) => [e.baubles as unknown as Holder, "confYears"],
    per: (e) => e.baubles.count,
  },
  { name: "map.log", get: (e) => [e.baubles as unknown as Holder, "mapLog"] },
  { name: "artifact", get: (e) => [e.baubles as unknown as Holder, "artifactLog"] },
  { name: "plague", get: (e) => [e.plagues as unknown as Holder, "log"] },
  { name: "faith.log", get: (e) => [e.faiths as unknown as Holder, "log"] },
  { name: "faith.realm", get: (e) => [e.faiths as unknown as Holder, "realmLog"] },
  { name: "guild.log", get: (e) => [e.guilds as unknown as Holder, "log"] },
  { name: "raid.log", get: (e) => [e.outlaws as unknown as Holder, "log"] },
  { name: "scholar.log", get: (e) => [e.scholars as unknown as Holder, "log"] },
  { name: "court.log", get: (e) => [e as unknown as Holder, "courtLog"] },
];
const VOYAGE_FIELDS = ["kind", "from", "to", "polity", "dep", "arr", "r", "v", "sail", "load"] as const;

/**
 * The engine's state as a keyframe: everything it needs to go on, without the output logs it only
 * appends to (their lengths are kept in `logBase`) and without voyages that have landed (`voyageBase`).
 */
export function writeKeyframe(e: HistoryEngine): Uint8Array {
  const E = e as unknown as Holder & { voyages: Record<string, number[]>; queue: { items: unknown[] } };
  const saved: [Holder, string, unknown][] = [];
  const base: Record<string, number> = { ...e.logBase };
  for (const L of LOGS) {
    const [obj, key] = L.get(e);
    const arr = obj[key] as unknown[];
    base[L.name] = (base[L.name] ?? 0) + arr.length * (L.per?.(e) ?? 1);
    saved.push([obj, key, arr]);
    obj[key] = [];
  }
  // Voyages: keep those from the oldest still in flight.
  let first = e.voyageBase + E.voyages.kind!.length;
  for (const it of E.queue.items as { kind: string; voyage?: number }[])
    if (it.kind === "arrive" && it.voyage! < first) first = it.voyage!;
  const drop = first - e.voyageBase;
  const voyages = E.voyages;
  const keptVoyages: Record<string, number[]> = {};
  for (const f of VOYAGE_FIELDS) {
    const per = f === "r" || f === "v" ? 3 : 1;
    keptVoyages[f] = voyages[f]!.slice(drop * per);
  }
  const savedBase = e.voyageBase;
  const savedLogBase = e.logBase;
  E.voyages = keptVoyages;
  e.voyageBase = first;
  e.logBase = base;
  try {
    return packSnapshot(snapshot(e, CLASSES, { world: e.world, eph: e.eph }));
  } finally {
    for (const [obj, key, arr] of saved) obj[key] = arr;
    E.voyages = voyages;
    e.voyageBase = savedBase;
    e.logBase = savedLogBase;
  }
}

export function readKeyframe(bytes: Uint8Array, world: World, eph: Ephemeris): HistoryEngine {
  return restore<HistoryEngine>(unpackSnapshot(bytes), CLASSES, { world, eph });
}
