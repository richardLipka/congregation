import type { Government } from "./govern";
import type { indices } from "./market";

/** The captain's standing labels, best to worst. */
export const STANDING_LABELS = ["Honoured", "Trusted", "Tolerated", "Suspected", "Unwelcome"] as const;
export type StandingLabel = (typeof STANDING_LABELS)[number];

export interface Standing {
  trust: number;
  suspicion: number;
  label: StandingLabel;
  /** Whether its ports let the captain dock. */
  welcome: boolean;
}

/** A port refuses a ship when suspicion exceeds trust by this much. */
export const REFUSE_MARGIN = 0.45;

/** Standing from trust and suspicion. */
export function standingFrom(trust: number, suspicion: number): Standing {
  const welcome = suspicion - trust < REFUSE_MARGIN;
  const score = trust - suspicion;
  const label: StandingLabel = !welcome
    ? "Unwelcome"
    : score > 0.4
      ? "Honoured"
      : score > 0.15
        ? "Trusted"
        : score > -0.15
          ? "Tolerated"
          : "Suspected";
  return { trust, suspicion, label, welcome };
}

/**
 * What the game shows of the live engine (history-engine-design.md §13), sent by the worker: the state
 * of every habitat and living realm today, the merchant fleet, railgun relief, factions and the
 * captain's standing. The page never holds the engine; it reads these snapshots, asks for the detail of
 * one habitat (its market) when a panel shows it, and sends the captain's deeds back.
 */

/** Habitat flags of a snapshot. */
export const FLAG = {
  besieged: 1,
  blockaded: 2,
  quarantined: 4,
  sick: 8,
  immune: 16,
  blight: 32,
} as const;

export interface LivePolity {
  id: number;
  name: string;
  gov: Government;
  capital: number;
  founded: number;
  members: number;
  population: number;
  treasury: number;
  income: number;
  tax: number;
  legitimacy: number;
  navy: number;
  ruler: number;
  heir: number;
  regent: number;
  overlord: number;
  vassals: number;
  faith: number;
  slavery: boolean;
  radio: boolean;
  wars: number[];
  allies: number[];
  embargo: number[];
}

export interface LiveShip {
  id: number;
  name: string;
  captain: string;
  polity: number;
  home: number;
  at: number;
  from: number;
  to: number;
  dep: number;
  arr: number;
  next: number;
  cargo: number;
  units: number;
  hold: number;
  wear: number;
  profit: number;
  repairs: number;
  voyages: number;
}

export interface LiveFaction {
  id: number;
  name: string;
  polity: number;
  seat: number;
  cause: number;
  members: number[];
  founded: number;
  sponsor: number;
  leader: number;
}

export interface LiveSnapshot {
  day: number;
  captain: number;
  /** The realm the captain serves (−1: none). */
  flag: number;
  owner: Int32Array;
  pop: Float32Array;
  integrity: Float32Array;
  prosperity: Float32Array;
  loyalty: Float32Array;
  unrest: Float32Array;
  grievance: Float32Array;
  /** Main grievance (GRIEVANCES index) and faction (−1: none) of each habitat. */
  cause: Uint8Array;
  faction: Int32Array;
  flags: Uint8Array;
  /** Strain of the outbreak at each habitat (−1: none) and the share sick. */
  strain: Int32Array;
  sick: Float32Array;
  polities: LivePolity[];
  ships: LiveShip[];
  /** Railgun relief of the last year: day, from, to, people fed. */
  rail: Int32Array;
  factions: LiveFaction[];
  /** The captain's trust and suspicion with each realm (by polity id; 0 for fallen realms). */
  trust: Float32Array;
  suspicion: Float32Array;
  /** Bumped when the captain's reputation changes. */
  repVersion: number;
}

export interface HabitatDetail {
  habitat: number;
  day: number;
  settled: boolean;
  indices: ReturnType<typeof indices>;
  prosperity: number;
  /** Prices of the 84 goods today (quoins per tonne; empty if unsettled). */
  prices: Float64Array;
  /** Food landed last month as a share of need, and the farms' own share. */
  foodIn: number;
  farms: number;
}

/** The captain's standing with a realm, from a snapshot (as reputation.ts computes it). */
export function standingIn(s: LiveSnapshot, polity: number): Standing {
  return standingFrom(s.trust[polity] ?? 0, s.suspicion[polity] ?? 0);
}

/** Whether habitat h lets the captain dock, by a snapshot (empty habitats always do). */
export function welcomeIn(s: LiveSnapshot, h: number): boolean {
  const q = s.owner[h]!;
  return q < 0 || s.captain < 0 || standingIn(s, q).welcome;
}
