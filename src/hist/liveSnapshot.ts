import type { HistoryEngine } from "./engine";
import { GOOD_COUNT } from "./goods";
import { goodPrices, indices, prosperity } from "./market";
import { allowsSlavery } from "./court";
import { flagOf, standingOf } from "./reputation";
import { FLAG, type HabitatDetail, type LivePolity, type LiveSnapshot } from "./liveState";

/** The live state of the engine, in the worker (liveState.ts describes it). */

export function snapshotOf(e: HistoryEngine): LiveSnapshot {
  const n = e.n;
  const f32 = (src: ArrayLike<number>) => Float32Array.from(src);
  const prosp = new Float32Array(n);
  const flags = new Uint8Array(n);
  const strain = new Int32Array(n).fill(-1);
  const sick = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    if (e.owner[i]! < 0) continue;
    prosp[i] = prosperity(e, i);
    let fl = 0;
    if (e.besieged[i]! >= 0) fl |= FLAG.besieged;
    if (e.blockadeUntil[i]! > e.day) fl |= FLAG.blockaded;
    if (e.quarantined(i)) fl |= FLAG.quarantined;
    if (e.blightUntil[i]! > e.day) fl |= FLAG.blight;
    const st = e.plagues.active.get(i);
    if (st) {
      fl |= FLAG.sick;
      strain[i] = st[0]!;
      sick[i] = st[3]!;
    }
    const imm = e.plagues.immune.get(i);
    if (imm) for (const until of imm.values()) if (until > e.day) fl |= FLAG.immune;
    flags[i] = fl;
  }
  const polities: LivePolity[] = [];
  for (const p of e.polities) {
    if (p.ended >= 0) continue;
    polities.push({
      id: p.id,
      name: p.name,
      gov: p.gov,
      capital: p.capital,
      founded: p.founded,
      members: p.members.length,
      population: p.members.reduce((a, h) => a + e.pop[h]!, 0),
      treasury: p.treasury,
      income: p.income,
      tax: p.tax,
      legitimacy: p.legitimacy,
      navy: p.navy,
      ruler: p.ruler,
      heir: p.heir,
      regent: p.regent,
      overlord: p.overlord,
      vassals: p.vassals,
      faith: p.faith,
      slavery: allowsSlavery(e, p),
      radio: p.radio,
      wars: [...p.wars],
      allies: [...p.allies],
      embargo: [...p.embargo],
    });
  }
  const trust = new Float32Array(e.polities.length);
  const suspicion = new Float32Array(e.polities.length);
  if (e.reputation)
    for (const p of polities) {
      const s = standingOf(e, p.id);
      trust[p.id] = s.trust;
      suspicion[p.id] = s.suspicion;
    }
  return {
    day: e.day,
    captain: e.captain,
    flag: flagOf(e),
    owner: Int32Array.from(e.owner),
    pop: f32(e.pop),
    integrity: f32(e.integrity),
    prosperity: prosp,
    loyalty: f32(e.loyalty),
    unrest: f32(e.unrest),
    grievance: Float32Array.from(e.factions.grievance),
    cause: Uint8Array.from(e.factions.cause),
    faction: Int32Array.from(e.factions.of),
    flags,
    strain,
    sick,
    polities,
    ships: e.market.ships.map((s) => ({
      id: s.id,
      name: s.name,
      captain: s.captain,
      polity: s.polity,
      home: s.home,
      at: s.at,
      from: s.from,
      to: s.to,
      dep: s.dep,
      arr: s.arr,
      next: s.next,
      cargo: s.cargo,
      units: s.units,
      hold: s.hold,
      wear: s.wear,
      profit: s.profit,
      repairs: s.repairs,
      voyages: s.voyages,
    })),
    rail: Int32Array.from(e.rail),
    factions: e.factions.list
      .filter((f) => f.ended < 0)
      .map((f) => ({
        id: f.id,
        name: f.name,
        polity: f.polity,
        seat: f.seat,
        cause: f.cause,
        members: [...f.members],
        founded: f.founded,
        sponsor: f.sponsor,
        leader: f.leader,
      })),
    trust,
    suspicion,
    repVersion: e.reputation?.version ?? 0,
  };
}

/** Typed arrays of a snapshot (to transfer rather than copy). */
export function snapshotBuffers(s: LiveSnapshot): ArrayBuffer[] {
  return [
    s.owner,
    s.pop,
    s.integrity,
    s.prosperity,
    s.loyalty,
    s.unrest,
    s.grievance,
    s.cause,
    s.faction,
    s.flags,
    s.strain,
    s.sick,
    s.rail,
    s.trust,
    s.suspicion,
  ].map((a) => a.buffer as ArrayBuffer);
}

export function habitatDetail(e: HistoryEngine, h: number): HabitatDetail {
  const settled = e.owner[h]! >= 0;
  return {
    habitat: h,
    day: e.day,
    settled,
    indices: indices(e, h),
    prosperity: prosperity(e, h),
    prices: settled ? goodPrices(e, h) : new Float64Array(GOOD_COUNT),
    foodIn: e.market.foodIn[h]!,
    farms: e.ag[h]! / 0.45,
  };
}
