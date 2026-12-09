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

export interface SailMatch {
  command: SailCommand;
  /** Full-sail acceleration of that attitude (m/s²). */
  accel: Vec3;
  /** Share of the time at full sail (the rest feathered) that best gives the wanted acceleration. */
  duty: number;
  /** What is left over: want − duty·accel (m/s²). */
  residual: Vec3;
}

const CONES = 18;
const CLOCKS = 24;

/**
 * The sail attitude and duty cycle whose average push comes closest to a wanted acceleration w:
 * minimises |w − f·a(α, δ)| over cone α, clock δ and f ∈ [0, 1] (coarse grid, then the locally
 * optimal direction as a candidate). A sail cannot push sunward, so a residual is left whenever w has
 * a sunward part or exceeds the sail; the ion drive makes up that residual.
 */
export function matchSail(spec: ShipSpec, w: Vec3, r: Vec3, v: Vec3, mass: number): SailMatch {
  const { R, T, N } = rtnFrame(r, v);
  const A = sailAcceleration(spec.sail, mass, norm(r));
  const w2 = dot(w, w);
  let best: SailMatch = { command: SAIL_FEATHERED, accel: [0, 0, 0], duty: 0, residual: w };
  let bestErr = w2;
  const consider = (cone: number, clock: number) => {
    const ca = Math.cos(cone);
    const sa = Math.sin(cone);
    const cd = Math.cos(clock);
    const sd = Math.sin(clock);
    const k = A * ca * ca;
    const a: Vec3 = [
      k * (ca * R[0] + sa * (cd * T[0] + sd * N[0])),
      k * (ca * R[1] + sa * (cd * T[1] + sd * N[1])),
      k * (ca * R[2] + sa * (cd * T[2] + sd * N[2])),
    ];
    const a2 = dot(a, a);
    if (a2 <= 0) return;
    const f = Math.min(1, Math.max(0, dot(w, a) / a2));
    if (f <= 0) return;
    const res: Vec3 = [w[0] - f * a[0], w[1] - f * a[1], w[2] - f * a[2]];
    const err = dot(res, res);
    if (err < bestErr) {
      bestErr = err;
      best = { command: { cone, clock }, accel: a, duty: f, residual: res };
    }
  };
  for (let i = 0; i < CONES; i++) {
    const cone = ((i + 0.5) / CONES) * 0.5 * Math.PI;
    for (let j = 0; j < CLOCKS; j++) consider(cone, (j / CLOCKS) * 2 * Math.PI - Math.PI);
  }
  // Refine around the best grid point.
  if (best.duty > 0) {
    let { cone, clock } = best.command;
    let dc = (0.5 * Math.PI) / CONES / 2;
    let dk = Math.PI / CLOCKS;
    for (let it = 0; it < 4; it++, dc /= 2, dk /= 2)
      for (const [x, y] of [
        [cone + dc, clock],
        [cone - dc, clock],
        [cone, clock + dk],
        [cone, clock - dk],
      ] as const) {
        if (x > 0 && x < 0.5 * Math.PI) consider(x, y);
        ({ cone, clock } = best.command);
      }
  }
  return best;
}
