import type { HabitatDetail, LiveSnapshot } from "./liveState";
import type { HistoryIndex } from "./record";

/** A deed of the captain the engine hears of. */
export type CaptainAct =
  { kind: "dock"; habitat: number } | { kind: "trade"; habitat: number; good: number; units: number };

/** Messages to and from the live history worker (liveWorker.ts). */
export type LiveRequest =
  | { type: "start"; seed: number; count: number; years: number; year: number; home: number; base: string }
  | { type: "advance"; day: number }
  | { type: "output" }
  | { type: "state" }
  | { type: "habitat"; habitat: number }
  | { type: "act"; act: CaptainAct };

export type LiveResponse =
  | { type: "progress"; day: number; from: number; target: number }
  | { type: "ready"; day: number; captain: number }
  | { type: "at"; day: number }
  | { type: "output"; index: HistoryIndex; bytes: Uint8Array }
  | { type: "state"; state: LiveSnapshot }
  | { type: "habitat"; detail: HabitatDetail }
  | { type: "error"; message: string };
