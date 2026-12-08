import type { IonCommand, SailCommand } from "../ship/plan";
import { sailAcceleration, type ShipSpec } from "../ship/spec";
import { dot, norm, rtnFrame, unit, type Vec3 } from "../ship/vec";

/** Feathered sail: edge-on, effectively no force. */
export const SAIL_FEATHERED: SailCommand = { cone: Math.PI / 2, clock: 0 };

/** Express an inertial unit direction as an ion command (RTN azimuth/elevation) for the current state. */
export function ionTowards(dir: Vec3, throttle: number, r: Vec3, v: Vec3): IonCommand {
  const { R, T, N } = rtnFrame(r, v);
  const d = unit(dir);
  return {
    throttle,
    direction: {
      kind: "rtn",
      azimuth: Math.atan2(dot(d, R), dot(d, T)),
      elevation: Math.asin(Math.min(Math.max(dot(d, N), -1), 1)),
    },
  };
}

/** Sail command whose normal is the given inertial unit vector. */
export function sailWithNormal(n: Vec3, r: Vec3, v: Vec3): SailCommand {
  const { R, T, N } = rtnFrame(r, v);
  const c = Math.min(Math.max(dot(n, R), 0), 1);
  return { cone: Math.acos(c), clock: Math.atan2(dot(n, N), dot(n, T)) };
}

export interface SailSteering {
  command: SailCommand;
  /** Sail acceleration vector produced (m/s²). */
  accel: Vec3;
  /** Its component along the requested direction (m/s²). */
  along: number;
}

/**
 * Locally optimal sail steering: the sail normal that maximises thrust along the direction d.
 * With θ the angle between the sun line and d, the optimal cone angle satisfies
 * tan α = (−3 cos θ + √(9 cos²θ + 8 sin²θ)) / (4 sin θ)  (McInnes, Solar Sailing, §4.4).
 */
export function sailTowards(spec: ShipSpec, d: Vec3, r: Vec3, v: Vec3, mass: number): SailSteering {
  const R = unit(r);
  const dh = unit(d);
  const cosT = Math.min(Math.max(dot(R, dh), -1), 1);
  const theta = Math.acos(cosT);
  const sinT = Math.sin(theta);
  let alpha = 0;
  let p: Vec3 = [0, 0, 0];
  if (sinT > 1e-9) {
    alpha = Math.atan((-3 * cosT + Math.sqrt(9 * cosT * cosT + 8 * sinT * sinT)) / (4 * sinT));
    p = unit([dh[0] - cosT * R[0], dh[1] - cosT * R[1], dh[2] - cosT * R[2]]);
  }
  const n: Vec3 = [
    Math.cos(alpha) * R[0] + Math.sin(alpha) * p[0],
    Math.cos(alpha) * R[1] + Math.sin(alpha) * p[1],
    Math.cos(alpha) * R[2] + Math.sin(alpha) * p[2],
  ];
  const a = sailAcceleration(spec.sail, mass, norm(r)) * Math.cos(alpha) ** 2;
  const accel: Vec3 = [a * n[0], a * n[1], a * n[2]];
  return { command: sailWithNormal(n, r, v), accel, along: dot(accel, dh) };
}
