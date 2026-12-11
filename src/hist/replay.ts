import { DAY, SUN_GM } from "../sim/constants";
import { propagateKepler } from "../sim/ship/universal";
import type { Vec3 } from "../sim/ship/vec";
import { DAYS_PER_YEAR, tOfDay, yearOfDay } from "./calendar";
import {
  decodePop,
  historyDir,
  unpackArrays,
  type HistoryData,
  type HistoryEvent,
  type HistoryIndex,
} from "./record";

/** Days between stored ownership snapshots (for fast seeking backwards). */
const SNAP_DAYS = 3650;

export interface Epoch {
  day: number;
  label: string;
}

/**
 * Plays back a recorded history: who owned each habitat on any day, which ships were in flight and
 * where (analytic positions on their transfer conics), and the events and statistics around it.
 * The replay clock (`day`) is separate from the game clock; the map shows the system at `t`.
 */
export class HistoryReplay {
  readonly index: HistoryIndex;
  private readonly data: HistoryData;
  /** Current replay day (fractional), whether it is playing and its speed (days per real second). */
  day = 0;
  playing = false;
  speed = 30;
  /** Owner of each habitat on `ownerDay` (−1: unsettled). */
  readonly owners: Int32Array;
  private ownerDay = 0;
  /** Next ownership change to apply (index of the triplet in owner.log). */
  private ptr = 0;
  private readonly snaps: { day: number; ptr: number; owners: Int32Array }[] = [];
  /** Bumped when the ownership changes (the map recolours). */
  version = 0;
  /** Voyages ordered by departure, and the longest voyage (days). */
  private readonly byDep: Int32Array;
  private readonly maxDuration: number;

  constructor(data: HistoryData) {
    this.data = data;
    this.index = data.index;
    const n = data.index.count;
    this.owners = new Int32Array(n).fill(-1);
    // Ownership snapshots every SNAP_DAYS, built by applying the log once.
    const log = data.arrays.ownerLog;
    const work = new Int32Array(n).fill(-1);
    let p = 0;
    for (let d = 0; d <= this.days; d += SNAP_DAYS) {
      while (p < log.length && log[p]! <= d) {
        work[log[p + 1]!] = log[p + 2]!;
        p += 3;
      }
      this.snaps.push({ day: d, ptr: p, owners: work.slice() });
    }
    const a = data.arrays;
    const order = Array.from({ length: a.voyageDep.length }, (_, k) => k);
    order.sort((x, y) => a.voyageDep[x]! - a.voyageDep[y]!);
    this.byDep = Int32Array.from(order);
    let maxDur = 1;
    for (let k = 0; k < a.voyageDep.length; k++) maxDur = Math.max(maxDur, a.voyageArr[k]! - a.voyageDep[k]!);
    this.maxDuration = maxDur;
    this.seek(0);
  }

  get days(): number {
    return this.index.historyDays;
  }

  /** Game time (s) of the replay day: the map draws the system at this time. */
  get t(): number {
    return tOfDay(this.day, this.days);
  }

  get year(): number {
    return yearOfDay(this.day);
  }

  /** Advance by real seconds while playing; stops at the end. */
  advance(dtReal: number): void {
    if (!this.playing) return;
    this.seek(this.day + dtReal * this.speed);
    if (this.day >= this.days) this.playing = false;
  }

  /** Jump to a day, updating the ownership state. */
  seek(day: number): void {
    const d = Math.min(Math.max(day, 0), this.days);
    this.day = d;
    const log = this.data.arrays.ownerLog;
    const whole = Math.floor(d);
    let changed = false;
    if (whole < this.ownerDay) {
      const s = this.snaps[Math.min(Math.floor(whole / SNAP_DAYS), this.snaps.length - 1)]!;
      this.owners.set(s.owners);
      this.ptr = s.ptr;
      changed = true;
    }
    while (this.ptr < log.length && log[this.ptr]! <= whole) {
      this.owners[log[this.ptr + 1]!] = log[this.ptr + 2]!;
      this.ptr += 3;
      changed = true;
    }
    this.ownerDay = whole;
    if (changed) this.version++;
  }

  /** Voyages in flight on the current day (indices into the voyage arrays). */
  activeVoyages(out: number[] = []): number[] {
    out.length = 0;
    const a = this.data.arrays;
    const d = this.day;
    // First voyage that may still be in flight: departed no earlier than d − longest voyage.
    let lo = 0;
    let hi = this.byDep.length;
    const from = d - this.maxDuration;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (a.voyageDep[this.byDep[m]!]! < from) lo = m + 1;
      else hi = m;
    }
    for (let k = lo; k < this.byDep.length; k++) {
      const v = this.byDep[k]!;
      if (a.voyageDep[v]! > d) break;
      if (a.voyageArr[v]! > d) out.push(v);
    }
    return out;
  }

  /** Heliocentric position (m) of a voyage's ship on the current day. */
  voyagePosition(v: number): Vec3 {
    const a = this.data.arrays;
    const r: Vec3 = [a.voyageR[v * 3]! * 1000, a.voyageR[v * 3 + 1]! * 1000, a.voyageR[v * 3 + 2]! * 1000];
    const vel: Vec3 = [a.voyageV[v * 3]!, a.voyageV[v * 3 + 1]!, a.voyageV[v * 3 + 2]!];
    return propagateKepler(r, vel, (this.day - a.voyageDep[v]!) * DAY, SUN_GM).r;
  }

  voyage(v: number): {
    from: number;
    to: number;
    polity: number;
    dep: number;
    arr: number;
    sailShare: number;
  } {
    const a = this.data.arrays;
    return {
      from: a.voyageFrom[v]!,
      to: a.voyageTo[v]!,
      polity: a.voyagePolity[v]!,
      dep: a.voyageDep[v]!,
      arr: a.voyageArr[v]!,
      sailShare: a.voyageSail[v]! / 255,
    };
  }

  get voyageCount(): number {
    return this.data.arrays.voyageDep.length;
  }

  /** Population of a habitat at the start of the current year. */
  population(h: number): number {
    const y = Math.min(this.year, this.index.years);
    return decodePop(this.data.arrays.popYear[y * this.index.count + h]!);
  }

  /** Day a habitat was first settled, and by whom (null: never in the record). */
  settlement(h: number): { day: number; polity: number } | null {
    const log = this.data.arrays.ownerLog;
    for (let p = 0; p < log.length; p += 3)
      if (log[p + 1] === h) return { day: log[p]!, polity: log[p + 2]! };
    return null;
  }

  /** Habitats per polity on the current day. */
  holdings(): Map<number, number> {
    const m = new Map<number, number>();
    for (const o of this.owners) if (o >= 0) m.set(o, (m.get(o) ?? 0) + 1);
    return m;
  }

  /** Events from `fromDay` up to the current day, newest first. */
  eventsUntilNow(limit = 12): HistoryEvent[] {
    const out: HistoryEvent[] = [];
    const ev = this.index.events;
    for (let k = ev.length - 1; k >= 0 && out.length < limit; k--)
      if (ev[k]!.day <= this.day) out.push(ev[k]!);
    return out;
  }

  /** Statistics of the current year. */
  stats(): HistoryIndex["stats"][number] {
    const s = this.index.stats;
    return s[Math.min(this.year, s.length - 1)]!;
  }

  /** Moments to jump to: the landing, events of note and every century. */
  epochs(): Epoch[] {
    const out: Epoch[] = [{ day: 0, label: "The landing" }];
    let breakaway = false;
    for (const e of this.index.events) {
      if (e.kind === "milestone") out.push({ day: e.day, label: e.text });
      else if (e.kind === "independence" && !breakaway) {
        breakaway = true;
        out.push({ day: e.day, label: "The first colony breaks away" });
      }
    }
    for (let y = 100; y < this.index.years; y += 100)
      out.push({ day: Math.ceil(y * DAYS_PER_YEAR), label: "a new century" });
    out.push({ day: this.days, label: "The present" });
    return out.sort((a, b) => a.day - b.day);
  }
}

/**
 * Load the recorded history of a world from the site (public/history), or null if there is none or
 * it was recorded for a different world.
 */
export async function loadReplay(
  seed: number,
  count: number,
  check: number,
  base = import.meta.env?.BASE_URL ?? "/",
): Promise<HistoryReplay | null> {
  const dir = `${base}${historyDir(seed, count)}`;
  const res = await fetch(`${dir}/index.json`);
  if (!res.ok) return null;
  const index = (await res.json()) as HistoryIndex;
  if (index.check !== check) return null;
  const bin = await fetch(`${dir}/history.bin`);
  if (!bin.ok) return null;
  const arrays = unpackArrays(index.sections, await bin.arrayBuffer());
  return new HistoryReplay({ index, arrays });
}
