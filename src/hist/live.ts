import { dayOfYear } from "./calendar";
import type { LiveRequest, LiveResponse } from "./liveProtocol";
import { mergeHistory, unpackArrays, type HistoryData } from "./record";
import { HistoryReplay } from "./replay";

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
