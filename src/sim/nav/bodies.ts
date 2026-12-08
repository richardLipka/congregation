import { SUN_GM } from "../constants";
import { stateAt, type OrbitalElements } from "../kepler";
import { propagateKepler } from "../ship/universal";
import type { Vec3 } from "../ship/vec";

/** Something whose ballistic state can be computed at any time: a habitat orbit or a coasting state. */
export type Body =
  { kind: "orbit"; elements: OrbitalElements } | { kind: "state"; t: number; r: Vec3; v: Vec3 };

export interface BodyState {
  r: Vec3;
  v: Vec3;
}

export function bodyState(b: Body, t: number): BodyState {
  if (b.kind === "orbit") {
    const s = stateAt(b.elements, SUN_GM, t);
    return { r: [s.x, s.y, s.z], v: [s.vx, s.vy, s.vz] };
  }
  return propagateKepler(b.r, b.v, t - b.t, SUN_GM);
}
