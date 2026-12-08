import { DEG } from "../constants";

/** Ion thrust direction: velocity/orbit-based presets or explicit angles in the RTN frame. */
export type IonDirection =
  | { kind: "prograde" | "retrograde" | "radialOut" | "radialIn" | "normal" | "antinormal" }
  | {
      kind: "rtn";
      /** Angle in the orbit plane from the transverse direction towards radial-out (rad). */
      azimuth: number;
      /** Angle out of the orbit plane towards the orbit normal (rad). */
      elevation: number;
    };

export interface IonCommand {
  /** 0–1 of maximum thrust. */
  throttle: number;
  direction: IonDirection;
}

export interface SailCommand {
  /** Cone angle α between sail normal and sun line, 0 (face-on) to < 90° (edge-on) (rad). */
  cone: number;
  /** Clock angle δ around the sun line: 0 = tilted towards transverse (raises orbit), π lowers, ±π/2 tilts out of plane (rad). */
  clock: number;
}

export type PlanSegment =
  | { id: number; kind: "ion"; start: number; duration: number; ion: IonCommand }
  | { id: number; kind: "sail"; start: number; duration: number; sail: SailCommand };

/** A flight plan: timed segments in absolute simulation time. Ion and sail segments may overlap. */
export interface FlightPlan {
  segments: PlanSegment[];
}

export interface Control {
  ion: IonCommand | null;
  sail: SailCommand | null;
}

/** Locally optimal cone angle for maximum transverse sail thrust: tan α = 1/√2 (≈35.26°). */
export const SAIL_OPTIMAL_CONE = Math.atan(1 / Math.SQRT2);

export const SAIL_PRESETS: Record<string, SailCommand> = {
  "Raise orbit": { cone: SAIL_OPTIMAL_CONE, clock: 0 },
  "Lower orbit": { cone: SAIL_OPTIMAL_CONE, clock: Math.PI },
  "Face sun (push out)": { cone: 0, clock: 0 },
  "Plane change +": { cone: SAIL_OPTIMAL_CONE, clock: Math.PI / 2 },
  "Plane change −": { cone: SAIL_OPTIMAL_CONE, clock: -Math.PI / 2 },
  "Feathered (minimal)": { cone: 85 * DEG, clock: 0 },
};

const end = (s: PlanSegment) => s.start + s.duration;

/** The control in force at time t: the latest-started active segment of each kind wins. */
export function controlAt(plan: FlightPlan, t: number): Control {
  let ion: (PlanSegment & { kind: "ion" }) | null = null;
  let sail: (PlanSegment & { kind: "sail" }) | null = null;
  for (const s of plan.segments) {
    if (t < s.start || t >= end(s) || s.duration <= 0) continue;
    if (s.kind === "ion" && (!ion || s.start >= ion.start)) ion = s;
    if (s.kind === "sail" && (!sail || s.start >= sail.start)) sail = s;
  }
  return { ion: ion && ion.ion.throttle > 0 ? ion.ion : null, sail: sail ? sail.sail : null };
}

/** Sorted, de-duplicated segment boundary times strictly inside (t0, t1). */
export function boundariesBetween(plan: FlightPlan, t0: number, t1: number): number[] {
  const set = new Set<number>();
  for (const s of plan.segments) {
    for (const b of [s.start, end(s)]) if (b > t0 && b < t1) set.add(b);
  }
  return [...set].sort((a, b) => a - b);
}

export function planEnd(plan: FlightPlan): number {
  return plan.segments.reduce((m, s) => Math.max(m, end(s)), -Infinity);
}

/** Drops segments that ended before t. */
export function prunePlan(plan: FlightPlan, t: number): FlightPlan {
  return { segments: plan.segments.filter((s) => end(s) > t) };
}
