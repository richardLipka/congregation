import { AU, DAY } from "../constants";
import { characteristicAcceleration, propellantFor, type ShipSpec } from "../ship/spec";
import { dot, norm, type Vec3 } from "../ship/vec";

/**
 * How a sail-first flight splits its velocity changes between the sail and the ion drive.
 *
 * A sail pushes only away from the Sun, so the sunward part of each velocity change is the ion drive's.
 * Which end of a transfer has one depends on the flight time and the direction (see
 * docs/navigation-sails.md): near a Hohmann flight time neither end has much; faster flights need a
 * sunward kick at departure when heading inward and sunward braking on arrival when heading outward,
 * slower ones the other way round. The rest the sail can give, as fast as its push at that end allows
 * (it falls with the square of the distance from the Sun) within the part of the flight spent on it:
 * the first part for departure, the second half for the rendezvous. The ion drive makes up what the
 * sail cannot give in time.
 */

/** Share of the flight over which the departure change is spread, and the rendezvous share. */
export const DEPART_SHARE = 0.4;
export const ARRIVE_SHARE = 0.5;
/** Useful share of the sail's full push: steering losses (cos²α·sin α is at most 0.385) and the parts of
 * the flight the sail points the wrong way; fitted to flown sail-first routes (unbiased, scatter ±2×). */
export const SAIL_EFFICIENCY = 0.15;
/** Margin on the ion Δv for finite burns, and the Δv kept for the last metres of a rendezvous. */
export const ION_MARGIN = 1.15;
export const SAIL_RESERVE = 800;

export interface SailBudget {
  /** Δv the ion drive must give (m/s), margin and reserve included. */
  ionDv: number;
  /** Δv the sail is expected to give (m/s). */
  sailDv: number;
  /** The sunward part of the transfer (m/s), which only the ion drive can give. */
  sunward: number;
}

/** Sail push (m/s²) for a ship of this mass at distance r, sail facing the Sun. */
export const sailPush = (spec: ShipSpec, mass: number, r: number): number =>
  (characteristicAcceleration(spec, mass) * AU * AU) / (r * r);

/**
 * Budget from the two ends of a transfer, each given as the part the sail can give (`free`) and the
 * sunward part (`sun`), with the distance from the Sun there.
 */
export function sailBudget(
  spec: ShipSpec,
  mass: number,
  dep: { free: number; sun: number; r: number },
  arr: { free: number; sun: number; r: number },
  tof: number,
): SailBudget {
  const cap1 = SAIL_EFFICIENCY * sailPush(spec, mass, dep.r) * Math.min(DEPART_SHARE * tof, 90 * DAY);
  const cap2 = SAIL_EFFICIENCY * sailPush(spec, mass, arr.r) * ARRIVE_SHARE * tof;
  const sail1 = Math.min(dep.free, cap1);
  const sail2 = Math.min(arr.free, cap2);
  const ion = dep.sun + arr.sun + (dep.free - sail1) + (arr.free - sail2);
  return { ionDv: ion * ION_MARGIN + SAIL_RESERVE, sailDv: sail1 + sail2, sunward: dep.sun + arr.sun };
}

/** Split an impulsive velocity change at position r into its sunward part and the rest. */
export function splitSunward(dv: Vec3, r: Vec3): { free: number; sun: number; r: number } {
  const rn = norm(r);
  const radial = dot(dv, r) / rn;
  const sun = Math.max(0, -radial);
  const m = norm(dv);
  return { free: Math.sqrt(Math.max(0, m * m - sun * sun)), sun, r: rn };
}

/** Propellant (kg) for a budget, starting at total mass `mass`. */
export const budgetPropellant = (spec: ShipSpec, mass: number, b: SailBudget): number =>
  propellantFor(spec, mass, b.ionDv);
