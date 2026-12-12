import type { HistoryIndex } from "./record";

/** Messages to and from the live history worker (liveWorker.ts). */
export type LiveRequest =
  | { type: "start"; seed: number; count: number; years: number; year: number; home: number; base: string }
  | { type: "advance"; day: number }
  | { type: "output" };

export type LiveResponse =
  | { type: "progress"; day: number; from: number; target: number }
  | { type: "ready"; day: number; captain: number }
  | { type: "at"; day: number }
  | { type: "output"; index: HistoryIndex; bytes: Uint8Array }
  | { type: "error"; message: string };
