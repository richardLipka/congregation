import { DAY, SUN_GM } from "../sim/constants";
import { propagateKepler } from "../sim/ship/universal";
import type { Vec3 } from "../sim/ship/vec";
import { HEAD_TITLE } from "./govern";
import { FAMILY, GIVEN } from "./names";
import type { Government } from "./govern";
import { DAYS_PER_YEAR, tOfDay, yearOfDay } from "./calendar";
import { EPITHETS, FATES, TRAITS } from "./people";
import {
  AI_GOALS,
  AI_TEMPERS,
  GUILD_KINDS,
  SCHOLAR_LOG,
  decodePop,
  historyDir,
  type AiRecord,
  unpackArrays,
  type HistoryData,
  type HistoryEvent,
  type ArtifactRecord,
  type HistoryIndex,
  type WarRecord,
} from "./record";

const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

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
  /** Habitats settled at least once by `ownerDay` (an empty one that was settled is emptied, not wild). */
  readonly once: Uint8Array;
  private ownerDay = 0;
  /** Next ownership change to apply (index of the triplet in owner.log). */
  private ptr = 0;
  private readonly snaps: { day: number; ptr: number; owners: Int32Array; once: Uint8Array }[] = [];
  /** Reign rows (indices into the reign table) of each polity, in order. */
  private readonly reignsBy = new Map<number, number[]>();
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
    this.once = new Uint8Array(n);
    const onceWork = new Uint8Array(n);
    // Ownership snapshots every SNAP_DAYS, built by applying the log once.
    const log = data.arrays.ownerLog;
    const work = new Int32Array(n).fill(-1);
    let p = 0;
    for (let d = 0; d <= this.days; d += SNAP_DAYS) {
      while (p < log.length && log[p]! <= d) {
        work[log[p + 1]!] = log[p + 2]!;
        if (log[p + 2]! >= 0) onceWork[log[p + 1]!] = 1;
        p += 3;
      }
      this.snaps.push({ day: d, ptr: p, owners: work.slice(), once: onceWork.slice() });
    }
    const a = data.arrays;
    const order = Array.from({ length: a.voyageDep.length }, (_, k) => k);
    order.sort((x, y) => a.voyageDep[x]! - a.voyageDep[y]!);
    this.byDep = Int32Array.from(order);
    let maxDur = 1;
    for (let k = 0; k < a.voyageDep.length; k++) maxDur = Math.max(maxDur, a.voyageArr[k]! - a.voyageDep[k]!);
    this.maxDuration = maxDur;
    const r = a.reign;
    for (let k = 0; k < r.length; k += 5) {
      const p = r[k]!;
      if (!this.reignsBy.has(p)) this.reignsBy.set(p, []);
      this.reignsBy.get(p)!.push(k);
    }
    this.seek(0);
  }

  /** The record's logs. */
  get arrays(): HistoryData["arrays"] {
    return this.data.arrays;
  }

  /** Last day of the record: the end of the history, or today in a live game (nothing after it exists). */
  get days(): number {
    return this.index.until ?? this.index.historyDays;
  }

  /** Day of game time 0 (the calendar's anchor: the end of the 800 recorded years). */
  get anchor(): number {
    return this.index.historyDays;
  }

  /** Game time (s) of the replay day: the map draws the system at this time. */
  get t(): number {
    return tOfDay(this.day, this.anchor);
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
      this.once.set(s.once);
      this.ptr = s.ptr;
      changed = true;
    }
    while (this.ptr < log.length && log[this.ptr]! <= whole) {
      this.owners[log[this.ptr + 1]!] = log[this.ptr + 2]!;
      if (log[this.ptr + 2]! >= 0) this.once[log[this.ptr + 1]!] = 1;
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
    kind: number;
    from: number;
    to: number;
    polity: number;
    dep: number;
    arr: number;
    sailShare: number;
  } {
    const a = this.data.arrays;
    return {
      kind: a.voyageKind[v]!,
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

  /** Population of a habitat at the start of each year up to the current day (every `step` years). */
  popSeries(h: number, step = 5): { years: number[]; values: number[] } {
    const a = this.data.arrays.popYear;
    const n = this.index.count;
    const last = Math.min(this.year, Math.floor(a.length / n) - 1);
    const years: number[] = [];
    const values: number[] = [];
    const push = (y: number) => {
      years.push(y);
      values.push(decodePop(a[y * n + h]!));
    };
    for (let y = 0; y <= last; y += step) push(y);
    if (last >= 0 && years[years.length - 1] !== last) push(last);
    return { years, values };
  }

  /** Owner of every habitat on a day (from the snapshots and the log; the replay itself is untouched). */
  ownersOn(day: number): Int32Array {
    const d = Math.min(Math.max(Math.floor(day), 0), Math.floor(this.days));
    const s = this.snaps[Math.min(Math.floor(d / SNAP_DAYS), this.snaps.length - 1)]!;
    const out = s.owners.slice();
    const log = this.data.arrays.ownerLog;
    for (let p = s.ptr; p < log.length && log[p]! <= d; p += 3) out[log[p + 1]!] = log[p + 2]!;
    return out;
  }

  /** Events about a habitat up to the current day, newest first. */
  eventsAt(h: number, limit = 10): HistoryEvent[] {
    const out: HistoryEvent[] = [];
    const ev = this.index.events;
    for (let k = ev.length - 1; k >= 0 && out.length < limit; k--)
      if (ev[k]!.day <= this.day && ev[k]!.habitats.includes(h)) out.push(ev[k]!);
    return out;
  }

  /** Day a habitat was first settled, and by whom (null: never in the record). */
  settlement(h: number): { day: number; polity: number } | null {
    const log = this.data.arrays.ownerLog;
    for (let p = 0; p < log.length; p += 3)
      if (log[p + 1] === h) return { day: log[p]!, polity: log[p + 2]! };
    return null;
  }

  /** Kind of a voyage (VOYAGE_KIND index). */
  voyageKind(v: number): number {
    return this.data.arrays.voyageKind[v]!;
  }

  // ---------------------------------------------------------------- people and polities

  /** A person's name; the epithet only once it was earned (their reign over by the replay day). */
  personName(x: number, withEpithet = true): string {
    const a = this.data.arrays;
    const base = `${GIVEN[a.personGiven[x]!]} ${FAMILY[a.personFamily[x]!]}`;
    const ep = a.personEpithet[x]!;
    if (!withEpithet || !ep) return base;
    const died = a.personDied[x]!;
    return died >= 0 && died <= this.day ? `${base} ${EPITHETS[ep]}` : base;
  }

  person(x: number): {
    name: string;
    age: number;
    alive: boolean;
    fate: string;
    traits: string[];
    skills: number[];
    parent: number;
    spouse: number;
  } {
    const a = this.data.arrays;
    const died = a.personDied[x]!;
    const alive = died < 0 || died > this.day;
    const end = alive ? this.day : died;
    const skills: number[] = [];
    for (let k = 0; k < 5; k++) skills.push((a.personSkills[x]! >>> (5 * k)) & 31);
    return {
      name: this.personName(x),
      age: Math.floor((end - a.personBorn[x]!) / DAYS_PER_YEAR),
      alive,
      fate: alive ? "" : FATES[a.personFate[x]!]!,
      traits: TRAITS.filter((_, k) => a.personTraits[x]! & (1 << k)),
      skills,
      parent: a.personParent[x]!,
      spouse: a.personSpouse[x]!,
    };
  }

  /** Whether a person exists on the replay day (born by then: nobody is shown before their birth). */
  known(x: number): boolean {
    return x >= 0 && x < this.data.arrays.personBorn.length && this.data.arrays.personBorn[x]! <= this.day;
  }

  /** Year of birth, and year of death (−1: living on the replay day). */
  lifespan(x: number): { born: number; died: number } {
    const a = this.data.arrays;
    const d = a.personDied[x]!;
    return { born: yearOfDay(a.personBorn[x]!), died: d >= 0 && d <= this.day ? yearOfDay(d) : -1 };
  }

  /** Children of a person born by the replay day, eldest first. */
  children(x: number): number[] {
    if (!this.kids) {
      const par = this.data.arrays.personParent;
      this.kids = new Map();
      for (let k = 0; k < par.length; k++) {
        const p = par[k]!;
        if (p < 0) continue;
        let l = this.kids.get(p);
        if (!l) this.kids.set(p, (l = []));
        l.push(k);
      }
    }
    return (this.kids.get(x) ?? []).filter((k) => this.known(k));
  }
  private kids: Map<number, number[]> | null = null;

  /** Reigns a person held by the replay day: realm, first and last day (−1: reigning), end. */
  reignsOf(x: number): { polity: number; from: number; to: number; end: number }[] {
    const r = this.data.arrays.reign;
    const out = [];
    for (let k = 0; k < r.length; k += 5) {
      if (r[k + 1] !== x || r[k + 2]! > this.day) continue;
      const to = r[k + 3]!;
      const over = to >= 0 && to <= this.day;
      out.push({ polity: r[k]!, from: r[k + 2]!, to: over ? to : -1, end: over ? r[k + 4]! : 0 });
    }
    return out;
  }

  /** Houses (family names) that have ruled a realm by the replay day, with their reigns, first-ruled order. */
  houses(polity: number): { family: string; reigns: number; from: number; to: number }[] {
    const fam = this.data.arrays.personFamily;
    const byName = new Map<string, { family: string; reigns: number; from: number; to: number }>();
    for (const r of this.reigns(polity)) {
      const f = FAMILY[fam[r.person]!]!;
      const h = byName.get(f) ?? { family: f, reigns: 0, from: r.from, to: r.to };
      h.reigns++;
      h.to = r.to; // reigns come in order: the house's last reign ends its rule (−1: rules now)
      byName.set(f, h);
    }
    return [...byName.values()];
  }

  /** The realm a person served (their polity when last recorded). */
  personPolity(x: number): number {
    return this.data.arrays.personPolity[x]!;
  }

  /** Parent of a person (−1: none recorded). */
  parentOf(x: number): number {
    return this.data.arrays.personParent[x]!;
  }

  /** Title of a polity's ruler. */
  rulerTitle(polity: number): string {
    return HEAD_TITLE[this.index.polities[polity]!.gov as Government] ?? "Ruler";
  }

  /** Reigns of a polity up to the replay day: person, first day, last day (−1: reigning then), end. */
  reigns(polity: number): { person: number; from: number; to: number; end: number }[] {
    const r = this.data.arrays.reign;
    const out = [];
    for (const k of this.reignsBy.get(polity) ?? []) {
      if (r[k + 2]! > this.day) break;
      const to = r[k + 3]!;
      const over = to >= 0 && to <= this.day;
      out.push({ person: r[k + 1]!, from: r[k + 2]!, to: over ? to : -1, end: over ? r[k + 4]! : 0 });
    }
    return out;
  }

  /** Allies of a polity on the replay day (from the diplomacy log). */
  allies(polity: number): number[] {
    const d = this.data.arrays.diplo;
    const set = new Set<number>();
    for (let k = 0; k < d.length; k += 4) {
      if (d[k]! > this.day) break;
      const kind = d[k + 1]!;
      const a = d[k + 2]!;
      const b = d[k + 3]!;
      if (a !== polity && b !== polity) continue;
      const o = a === polity ? b : a;
      if (kind === 0 || kind === 6) set.add(o);
      else if (kind === 1 || kind === 4 || kind === 11) set.delete(o);
    }
    for (const o of [...set]) {
      const p = this.index.polities[o]!;
      if (p.ended >= 0 && p.ended <= this.day) set.delete(o);
    }
    return [...set];
  }

  // ---------------------------------------------------------------- what a realm knew

  /** Owner-log entries of each habitat (CSR over the triplets of owner.log), built on first use. */
  private habLog: { start: Int32Array; idx: Int32Array } | null = null;
  /** Transmitter changes of each polity: days (sorted) and on/off. */
  private radioBy: Map<number, number[]> | null = null;
  private beliefCache: { key: string; owners: Int32Array; age: Float32Array } | null = null;

  /** Owner of a habitat on a day (−1: unsettled). */
  ownerAt(h: number, day: number): number {
    if (!this.habLog) {
      const log = this.data.arrays.ownerLog;
      const n = this.index.count;
      const start = new Int32Array(n + 1);
      for (let k = 0; k < log.length; k += 3) start[log[k + 1]! + 1]!++;
      for (let i = 0; i < n; i++) start[i + 1] = start[i + 1]! + start[i]!;
      const fill = start.slice(0, n);
      const idx = new Int32Array(log.length / 3);
      for (let k = 0; k < log.length; k += 3) idx[fill[log[k + 1]!]!++] = k;
      this.habLog = { start, idx };
    }
    const { start, idx } = this.habLog;
    const log = this.data.arrays.ownerLog;
    let lo = start[h]!;
    let hi = start[h + 1]! - 1;
    let found = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (log[idx[mid]!]! <= day) {
        found = idx[mid]!;
        lo = mid + 1;
      } else hi = mid - 1;
    }
    return found < 0 ? -1 : log[found + 2]!;
  }

  /** Whether a polity's capital kept long-range transmitters (heard the system's radio) on a day. */
  hasRadio(polity: number, day: number): boolean {
    if (!this.radioBy) {
      this.radioBy = new Map();
      const r = this.data.arrays.radio;
      for (let k = 0; k < r.length; k += 3) {
        const p = r[k + 1]!;
        if (!this.radioBy.has(p)) this.radioBy.set(p, []);
        this.radioBy.get(p)!.push(r[k]!, r[k + 2]!);
      }
    }
    const list = this.radioBy.get(polity);
    let on = false;
    if (list) for (let k = 0; k < list.length && list[k]! <= day; k += 2) on = list[k + 1] === 1;
    return on;
  }

  /**
   * What a realm believed on the replay day: the owner of each habitat as last heard (−2: never heard
   * of), and how old that news was (days). Realms that both keep transmitters hear each other's news by
   * radio the same day; others hear it from traders along the lanes, as old as the last year of trade.
   */
  belief(polity: number): { owners: Int32Array; age: Float32Array } {
    const day = Math.floor(this.day);
    const key = `${polity}|${Math.floor(day / 30)}|${this.version}`;
    if (this.beliefCache?.key === key) return this.beliefCache;
    const a = this.data.arrays;
    const n = this.index.count;
    const lanes = a.laneA.length;
    const rows = lanes ? a.laneYear.length / lanes : 0;
    const Y = Math.min(rows, Math.floor(day / DAYS_PER_YEAR));
    // Age of the news of each realm: radio, else the last year of trade along a lane between them.
    const ageOf = new Map<number, number>([[polity, 0]]);
    const radio = this.hasRadio(polity, day);
    for (let k = 0; k < lanes; k++) {
      const oa = this.owners[a.laneA[k]!]!;
      const ob = this.owners[a.laneB[k]!]!;
      const q = oa === polity ? ob : ob === polity ? oa : -1;
      if (q < 0 || q === polity) continue;
      const known = ageOf.get(q) ?? Infinity;
      for (let y = Y - 1; y >= 0; y--) {
        const age = day - (y + 1) * DAYS_PER_YEAR + 60;
        if (age >= known) break;
        if (a.laneYear[y * lanes + k]! > 0) {
          ageOf.set(q, Math.max(30, age));
          break;
        }
      }
    }
    const owners = new Int32Array(n);
    const age = new Float32Array(n);
    for (let h = 0; h < n; h++) {
      const q = this.owners[h]!;
      if (q < 0) {
        owners[h] = q;
        continue;
      }
      let g = radio && this.hasRadio(q, day) ? 0 : (ageOf.get(q) ?? Infinity);
      if (q === polity) g = 0;
      if (!Number.isFinite(g)) {
        owners[h] = -2;
        age[h] = Infinity;
        continue;
      }
      age[h] = g;
      owners[h] = g > 0 ? this.ownerAt(h, day - g) : q;
    }
    this.beliefCache = { key, owners, age };
    return this.beliefCache;
  }

  // ---------------------------------------------------------------- baubles, finds and plague

  private baubleBy: Map<number, number> | null = null;
  private openBy: number[][] | null = null;
  private sickCache: { month: number; set: Set<number> } | null = null;

  /** The bauble at a habitat (index into index.baubles), or −1. */
  baubleAt(h: number): number {
    if (!this.baubleBy) this.baubleBy = new Map((this.index.baubles ?? []).map((b, k) => [b.habitat, k]));
    return this.baubleBy.get(h) ?? -1;
  }

  /** Openings of a bauble (pairs: start, end), in order. */
  openingsOf(b: number): number[] {
    if (!this.openBy) {
      this.openBy = (this.index.baubles ?? []).map(() => []);
      const o = this.data.arrays.baubleOpen;
      for (let k = 0; k < o.length; k += 3) this.openBy[o[k]!]?.push(o[k + 1]!, o[k + 2]!);
    }
    return this.openBy[b] ?? [];
  }

  /** Best confidence of any realm's map of a bauble, per year (0–1). */
  mapConfidence(b: number): number[] {
    const nb = this.index.baubles?.length ?? 0;
    const c = this.data.arrays.baubleConf;
    const out: number[] = [];
    if (!nb) return out;
    for (let y = 0; y * nb + b < c.length; y++) out.push(c[y * nb + b]! / 250);
    return out;
  }

  /** Realms holding a map of a bauble on the replay day (living ones). */
  mapHolders(b: number): number[] {
    const m = this.data.arrays.mapLog;
    const day = this.day;
    const out = new Set<number>();
    for (let k = 0; k < m.length && m[k]! <= day; k += 5) if (m[k + 4] === b) out.add(m[k + 3]!);
    return [...out].filter((p) => {
      const e = this.index.polities[p]!.ended;
      return e < 0 || e > day;
    });
  }

  /** Rare finds made so far, at a bauble (−1: anywhere). */
  findsUntilNow(b = -1): ArtifactRecord[] {
    return (this.index.artifacts ?? []).filter((a) => a.day <= this.day && (b < 0 || a.bauble === b));
  }

  /** Artifacts a polity holds on the replay day. */
  artifactsOf(polity: number): ArtifactRecord[] {
    const log = this.data.arrays.artifact;
    const holder = new Map<number, number>();
    for (let k = 0; k < log.length && log[k]! <= this.day; k += 3) holder.set(log[k + 1]!, log[k + 2]!);
    return [...holder].filter(([, p]) => p === polity).map(([a]) => this.index.artifacts[a]!);
  }

  /** Habitats with an outbreak on the replay day. */
  sick(): Set<number> {
    const month = Math.floor(this.day / 30);
    if (this.sickCache?.month === month) return this.sickCache.set;
    const log = this.data.arrays.plague;
    const set = new Set<number>();
    for (let k = 0; k < log.length && log[k]! <= this.day; k += 5) {
      if (log[k + 3] === 1) set.add(log[k + 1]!);
      else set.delete(log[k + 1]!);
    }
    this.sickCache = { month, set };
    return set;
  }

  private faithNow: { day: number; ptr: number; of: Int32Array } | null = null;

  /** Faith of every habitat on the replay day (−1: none). */
  faiths(): Int32Array {
    const log = this.data.arrays.faithLog ?? new Int32Array(0);
    const day = Math.floor(this.day);
    if (!this.faithNow || day < this.faithNow.day)
      this.faithNow = { day: 0, ptr: 0, of: new Int32Array(this.index.count).fill(-1) };
    const f = this.faithNow;
    while (f.ptr < log.length && log[f.ptr]! <= day) {
      f.of[log[f.ptr + 1]!] = log[f.ptr + 2]!;
      f.ptr += 3;
    }
    f.day = day;
    return f.of;
  }

  /** Official faith of a realm on the replay day (−1: none). */
  realmFaith(polity: number): number {
    const log = this.data.arrays.faithRealm ?? new Int32Array(0);
    let f = -1;
    for (let k = 0; k < log.length && log[k]! <= this.day; k += 3) if (log[k + 1] === polity) f = log[k + 2]!;
    return f;
  }

  /** Faiths followed somewhere on the replay day. */
  faithsNow(): number {
    const seen = new Set<number>();
    const of = this.faiths();
    for (let i = 0; i < of.length; i++) if (of[i]! >= 0 && this.owners[i]! >= 0) seen.add(of[i]!);
    return seen.size;
  }

  /** What else is at a habitat on the replay day: an academy, a guild hall, an outlaw base, an old mind. */
  actorsAt(h: number): string[] {
    const d = this.day;
    const alive = (from: number, to: number) => from <= d && (to < 0 || to > d);
    const out: string[] = [];
    const ix = this.index;
    for (const a of ix.academies ?? [])
      if (a.habitat === h && alive(a.founded, a.ended)) out.push(cap(a.name));
    for (const g of ix.guilds ?? [])
      if (g.home === h && alive(g.founded, g.ended)) out.push(`Hall of ${g.name} (${GUILD_KINDS[g.kind]})`);
    for (const b of ix.bands ?? [])
      if (b.base === h && alive(b.founded, b.ended))
        out.push(`Base of ${b.name}${b.kind === 1 ? ", slave hunters" : ""}`);
    for (const a of ix.ais ?? [])
      if (a.habitat === h && a.found <= d)
        out.push(`${cap(a.name)}, a mind of an earlier Occupation: ${this.aiState(a)}`);
    return out;
  }

  /** State of an old mind on the replay day, from the scholar log. */
  private aiState(a: AiRecord): string {
    const log = this.data.arrays.scholarLog ?? new Int32Array(0);
    let s = "dormant";
    for (let k = 0; k < log.length && log[k]! <= this.day; k += 5) {
      if (log[k + 2] !== a.id || log[k + 1]! < SCHOLAR_LOG.indexOf("core found")) continue;
      const kind = SCHOLAR_LOG[log[k + 1]!];
      if (kind === "core woke") s = `awake, ${AI_TEMPERS[a.temper]}, seeking to ${AI_GOALS[a.goal]}`;
      else if (kind === "AI slept") s = "asleep";
      else if (kind === "AI sealed") s = "sealed";
      else if (kind === "AI destroyed") s = "destroyed";
    }
    return s;
  }

  /** Guilds with a hall in a realm on the replay day. */
  guildsOf(polity: number): string[] {
    const d = this.day;
    return (this.index.guilds ?? [])
      .filter((g) => g.founded <= d && (g.ended < 0 || g.ended > d) && this.owners[g.home] === polity)
      .map((g) => g.name);
  }

  /** Wars a polity is fighting on the replay day. */
  warsOf(polity: number): WarRecord[] {
    const d = this.day;
    return this.index.wars.filter(
      (w) =>
        w.start <= d && (w.end < 0 || w.end > d) && (w.sideA.includes(polity) || w.sideD.includes(polity)),
    );
  }

  /** Wars going on on the replay day. */
  warsNow(): number {
    const d = this.day;
    let n = 0;
    for (const w of this.index.wars) if (w.start <= d && (w.end < 0 || w.end > d)) n++;
    return n;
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
    // The deadliest plagues.
    const end = this.days;
    for (const s of [...(this.index.strains ?? [])]
      .filter((s) => s.day <= end && s.deaths > 1e5)
      .sort((a, b) => b.deaths - a.deaths)
      .slice(0, 6))
      out.push({ day: s.day, label: `${s.name.charAt(0).toUpperCase()}${s.name.slice(1)} breaks out` });
    let breakaway = false;
    for (const e of this.index.events) {
      if (e.kind === "milestone" && !e.text.includes("farthest")) out.push({ day: e.day, label: e.text });
      else if (e.kind === "storm" && e.text.startsWith("The Great Storm"))
        out.push({ day: e.day, label: "The Great Storm" });
      else if (e.kind === "crash" && e.polities.length >= 5)
        out.push({ day: e.day, label: "A depression spreads" });
      else if (e.kind === "secession" && e.habitats.length >= 8) out.push({ day: e.day, label: e.text });
      else if (e.kind === "diplomacy" && e.text.startsWith("The crowns are joined"))
        out.push({ day: e.day, label: "A union of crowns" });
      else if (e.kind === "independence" && !breakaway) {
        breakaway = true;
        out.push({ day: e.day, label: "The first colony breaks away" });
      }
    }
    // The great wars: the most battles and conquests.
    const great = [...this.index.wars]
      .filter((w) => w.start <= end && (w.end < 0 || w.end <= end) && w.battles + w.takenA + w.takenD >= 6)
      .sort((a, b) => b.battles + b.takenA + b.takenD - (a.battles + a.takenA + a.takenD))
      .slice(0, 12);
    for (const w of great) out.push({ day: w.start, label: `The ${w.name} begins` });
    for (let y = 100; y < this.index.years; y += 100)
      out.push({ day: Math.ceil(y * DAYS_PER_YEAR), label: "a new century" });
    out.push({ day: end, label: "The present" });
    // Nothing after the end of this history (today, in a live game).
    return out.filter((ep) => ep.day <= end).sort((a, b) => a.day - b.day);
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
  const data = await loadRecord(seed, count, check, base);
  return data ? new HistoryReplay(data) : null;
}

/** The recorded history of a world, decoded (null if missing or recorded for another world). */
export async function loadRecord(
  seed: number,
  count: number,
  check: number,
  base = import.meta.env?.BASE_URL ?? "/",
): Promise<HistoryData | null> {
  const dir = `${base}${historyDir(seed, count)}`;
  const res = await fetch(`${dir}/index.json`);
  if (!res.ok || !res.headers.get("content-type")?.includes("json")) return null;
  const index = (await res.json()) as HistoryIndex;
  if (index.check !== check) return null;
  const bin = await fetch(`${dir}/history.bin.gz`);
  if (!bin.ok) return null;
  const arrays = unpackArrays(index.sections, await gunzip(await bin.arrayBuffer()));
  return { index, arrays };
}

/** Unpack gzip bytes (unless a server already did, sending them with Content-Encoding: gzip). */
export async function gunzip(buf: ArrayBuffer): Promise<ArrayBuffer> {
  const b = new Uint8Array(buf);
  if (b[0] !== 0x1f || b[1] !== 0x8b) return buf;
  const stream = new Blob([b]).stream().pipeThrough(new DecompressionStream("gzip"));
  return new Response(stream).arrayBuffer();
}
