import { dayOfYear } from "./calendar";
import type { CaptainAct, LiveRequest, LiveResponse } from "./liveProtocol";
import type { HabitatDetail, LivePolity, LiveSnapshot } from "./liveState";
import { mergeHistory, unpackArrays, type HistoryData } from "./record";
import { HistoryReplay } from "./replay";
import { augurReadings, type AugurReading, type Enlisted, type Recruit } from "./crewing";

export type LiveStatus = "loading" | "catching-up" | "ready" | "error";

/**
 * The history of a live game (history-engine-design.md §13): the recorded history up to the keyframe
 * the game started from, then whatever the live engine (in a worker) has lived through since. `view`
 * is that history as a replay that ends today: the game never shows anything after the current day.
 */
export class LiveHistory {
  status: LiveStatus = "loading";
  message = "";
  /** Catch-up progress (0–1) while the engine runs from its keyframe to the start. */
  progress = 0;
  /** The engine's day, and the player's captain (a person id). */
  day = 0;
  captain = -1;
  view: HistoryReplay | null = null;
  /** Bumped whenever `view` is rebuilt. */
  version = 0;
  /** The state of the world today (habitats, realms, merchants, the captain's standing). */
  state: LiveSnapshot | null = null;
  /** Bumped whenever `state` is replaced. */
  stateVersion = 0;
  /** Detail of the habitat last asked for (its market). */
  detail: HabitatDetail | null = null;
  /** The augur's latest readings of the baubles (asked for with askAugur). */
  augur: { day: number; craft: number; readings: AugurReading[] } | null = null;
  /** Called with the hands the world has taken in as people (enlist). */
  onEnlisted: ((hands: Enlisted[]) => void) | null = null;
  private asking = false;
  private auguring = false;
  private augurCraft = 10;
  private stating = false;
  private lastState = 0;
  private dirty = false;
  private polities = new Map<number, LivePolity>();
  private readonly worker: Worker;
  private advancing = false;
  private outputting = false;
  private viewDay = -1;
  private lastOutput = 0;
  private listeners = new Set<() => void>();

  constructor(
    private readonly record: HistoryData,
    seed: number,
    count: number,
    year: number,
    home: number,
    base: string,
  ) {
    this.worker = new Worker(new URL("./liveWorker.ts", import.meta.url), { type: "module" });
    this.worker.onmessage = (e: MessageEvent<LiveResponse>) => this.receive(e.data);
    // Until the engine is ready there is no history to show: the record alone knows the future (how
    // long a war went on, how many a plague killed), so nothing is shown from it.
    this.day = Math.min(dayOfYear(year), record.index.historyDays);
    this.send({ type: "start", seed, count, years: record.index.years, year, home, base });
  }

  subscribe(f: () => void): () => void {
    this.listeners.add(f);
    return () => this.listeners.delete(f);
  }

  private notify(): void {
    for (const f of this.listeners) f();
  }

  private send(m: LiveRequest): void {
    this.worker.postMessage(m);
  }

  private receive(m: LiveResponse): void {
    if (m.type === "progress") {
      this.status = "catching-up";
      this.progress = (m.day - m.from) / Math.max(1, m.target - m.from);
    } else if (m.type === "ready") {
      this.status = "ready";
      this.progress = 1;
      this.day = m.day;
      this.captain = m.captain;
      this.requestOutput();
      this.requestState();
    } else if (m.type === "at") {
      this.advancing = false;
      this.day = m.day;
    } else if (m.type === "output") {
      this.outputting = false;
      const live = { index: m.index, arrays: unpackArrays(m.index.sections, m.bytes.buffer as ArrayBuffer) };
      const merged = mergeHistory(this.record, live);
      const v = new HistoryReplay(merged);
      v.seek(v.days);
      this.view = v;
      this.viewDay = m.index.until ?? this.day;
      this.version++;
    } else if (m.type === "state") {
      this.stating = false;
      this.state = m.state;
      this.polities = new Map(m.state.polities.map((p) => [p.id, p]));
      this.stateVersion++;
    } else if (m.type === "habitat") {
      this.asking = false;
      this.detail = m.detail;
    } else if (m.type === "enlisted") {
      this.onEnlisted?.(m.hands);
      this.dirty = true;
    } else if (m.type === "fields") {
      this.auguring = false;
      const v = this.view;
      if (v) {
        const habs = (v.index.baubles ?? []).map((b) => b.habitat);
        const craft = this.augurCraft;
        const rs = augurReadings((b) => v.openingsOf(b), habs, m.openSince, Math.min(m.day, v.days), craft);
        this.augur = { day: m.day, craft, readings: rs };
      }
    } else if (m.type === "error") {
      this.status = "error";
      this.message = m.message;
      this.advancing = false;
      this.outputting = false;
    }
    this.notify();
  }

  /** Keep the engine up with the game clock (call often; at most one step request is in flight). */
  advanceTo(day: number): void {
    if (this.status !== "ready" || this.advancing || day < this.day + 1) return;
    this.advancing = true;
    this.send({ type: "advance", day });
  }

  /** Ask for the state of the world if the engine has moved on (at most every `minMs` of real time). */
  refreshState(minMs = 1000): void {
    if (this.status !== "ready" || this.stating) return;
    if (this.state && this.state.day >= this.day && !this.dirty) return;
    if (performance.now() - this.lastState < minMs) return;
    this.requestState();
  }

  private requestState(): void {
    this.stating = true;
    this.dirty = false;
    this.lastState = performance.now();
    this.send({ type: "state" });
  }

  /** Ask for a habitat's detail (its market); the answer replaces `detail`. */
  askHabitat(habitat: number): void {
    if (this.status !== "ready" || this.asking) return;
    this.asking = true;
    this.send({ type: "habitat", habitat });
  }

  /** The ship's new hands become people of the world; the answer goes to onEnlisted. */
  enlist(recruits: Recruit[]): boolean {
    if (this.status !== "ready" || !recruits.length) return false;
    this.send({ type: "enlist", recruits });
    return true;
  }

  /** Ask the augur to read the baubles; the answer replaces `augur`. */
  askAugur(craft: number): void {
    if (this.status !== "ready" || this.auguring) return;
    this.auguring = true;
    this.augurCraft = craft;
    this.send({ type: "fields" });
  }

  /** A living realm in the latest state. */
  polity(id: number): LivePolity | undefined {
    return this.polities.get(id);
  }

  /** The captain did something the realms notice. */
  act(a: CaptainAct): void {
    if (this.status !== "ready") return;
    this.send({ type: "act", act: a });
    this.dirty = true;
    this.lastState = 0;
  }

  /**
   * The latest day the game clock may show: the engine's day and a little slack (the clock waits for the
   * world). Null while there is no engine to wait for.
   */
  clockLimitDay(): number | null {
    if (this.status === "error") return null;
    return this.day + 2;
  }

  /** Rebuild the view if the engine has moved on (at most every `minMs` of real time). */
  refresh(minMs = 3000): void {
    if (this.status !== "ready" || this.outputting) return;
    if (this.day <= this.viewDay || performance.now() - this.lastOutput < minMs) return;
    this.requestOutput();
  }

  private requestOutput(): void {
    this.outputting = true;
    this.lastOutput = performance.now();
    this.send({ type: "output" });
  }

  dispose(): void {
    this.worker.terminate();
  }
}
