import { SUN_GM } from "../constants";
import { stateAt, type OrbitalElements } from "../kepler";
import { propagateKepler } from "../ship/universal";
import type { Vec3 } from "../ship/vec";
import { solveLambert } from "./lambert";

/**
 * Something whose ballistic state can be computed at any time: a habitat orbit, a coasting state, or a
 * voyage between two habitats (another sunjammer: in its port's orbit until it departs, on the
 * transfer arc while under way, in its destination's orbit once it has arrived).
 */
export type Body =
  | { kind: "orbit"; elements: OrbitalElements }
  | { kind: "state"; t: number; r: Vec3; v: Vec3 }
  | {
      kind: "voyage";
      from: OrbitalElements;
      to: OrbitalElements;
      depart: number;
      arrive: number;
      /** Start of the arc and its velocity (null: no Lambert solution, drawn as a straight line). */
      r0: Vec3;
      v0: Vec3 | null;
      r1: Vec3;
    };

export interface BodyState {
  r: Vec3;
  v: Vec3;
}

/**
 * A voyage between two orbits: the mean path of a sail-driven merchant, the ballistic transfer arc
 * from its port at departure to its destination at arrival (the same arc the traffic layer draws).
 */
export function voyageBody(from: OrbitalElements, to: OrbitalElements, depart: number, arrive: number): Body {
  const a = stateAt(from, SUN_GM, depart);
  const b = stateAt(to, SUN_GM, arrive);
  const r0: Vec3 = [a.x, a.y, a.z];
  const r1: Vec3 = [b.x, b.y, b.z];
  const sol = arrive > depart ? solveLambert(r0, r1, arrive - depart, SUN_GM, [0, 0, 1]) : null;
  return { kind: "voyage", from, to, depart, arrive, r0, v0: sol ? sol.v1 : null, r1 };
}

const orbitState = (elements: OrbitalElements, t: number): BodyState => {
  const s = stateAt(elements, SUN_GM, t);
  return { r: [s.x, s.y, s.z], v: [s.vx, s.vy, s.vz] };
};

export function bodyState(b: Body, t: number): BodyState {
  if (b.kind === "orbit") return orbitState(b.elements, t);
  if (b.kind === "state") return propagateKepler(b.r, b.v, t - b.t, SUN_GM);
  if (t < b.depart) return orbitState(b.from, t);
  if (t >= b.arrive) return orbitState(b.to, t);
  if (b.v0) return propagateKepler(b.r0, b.v0, t - b.depart, SUN_GM);
  const T = b.arrive - b.depart;
  const u = (t - b.depart) / T;
  const v: Vec3 = [(b.r1[0] - b.r0[0]) / T, (b.r1[1] - b.r0[1]) / T, (b.r1[2] - b.r0[2]) / T];
  return { r: [b.r0[0] + v[0] * u * T, b.r0[1] + v[1] * u * T, b.r0[2] + v[2] * u * T], v };
}
