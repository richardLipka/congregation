import type { StateVector } from "../kepler";
import type { FlightPlan } from "./plan";
import { propagateShip, type ShipState } from "./propagate";
import type { ShipSpec } from "./spec";
import type { Vec3 } from "./vec";

/** Sampled future trajectory of a ship following a plan. */
export interface Prediction {
  t: Float64Array;
  pos: Float64Array;
  vel: Float64Array;
  mass: Float64Array;
  kind: Uint8Array;
  depletedAt: number | null;
  end: ShipState;
}

export function predict(spec: ShipSpec, start: ShipState, plan: FlightPlan, tEnd: number): Prediction {
  const t: number[] = [start.t];
  const pos: number[] = [...start.r];
  const vel: number[] = [...start.v];
  const mass: number[] = [start.mass];
  const kind: number[] = [0];
  let depletedAt: number | null = null;
  const end = propagateShip(spec, start, plan, tEnd, {
    onSample: (s, k) => {
      if (s.t <= t[t.length - 1]!) return;
      t.push(s.t);
      pos.push(...s.r);
      vel.push(...s.v);
      mass.push(s.mass);
      kind.push(k);
    },
    onDepleted: (td) => (depletedAt = td),
  });
  if (kind.length > 1) kind[0] = kind[1]!;
  return {
    t: Float64Array.from(t),
    pos: Float64Array.from(pos),
    vel: Float64Array.from(vel),
    mass: Float64Array.from(mass),
    kind: Uint8Array.from(kind),
    depletedAt,
    end,
  };
}

/** Index i with t[i] ≤ time < t[i+1] (clamped). */
export function sampleIndex(p: Prediction, time: number): number {
  let lo = 0;
  let hi = p.t.length - 1;
  if (time <= p.t[0]!) return 0;
  if (time >= p.t[hi]!) return Math.max(hi - 1, 0);
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (p.t[mid]! <= time) lo = mid;
    else hi = mid;
  }
  return lo;
}

/** Ship position/velocity at any time within the prediction (cubic Hermite between samples). */
export function predictedStateAt(p: Prediction, time: number): { r: Vec3; v: Vec3; mass: number } {
  const i = sampleIndex(p, time);
  const j = Math.min(i + 1, p.t.length - 1);
  const t0 = p.t[i]!;
  const h = p.t[j]! - t0;
  if (h <= 0) {
    return {
      r: [p.pos[i * 3]!, p.pos[i * 3 + 1]!, p.pos[i * 3 + 2]!],
      v: [p.vel[i * 3]!, p.vel[i * 3 + 1]!, p.vel[i * 3 + 2]!],
      mass: p.mass[i]!,
    };
  }
  const s = Math.min(Math.max((time - t0) / h, 0), 1);
  const s2 = s * s;
  const s3 = s2 * s;
  const h00 = 2 * s3 - 3 * s2 + 1;
  const h10 = s3 - 2 * s2 + s;
  const h01 = -2 * s3 + 3 * s2;
  const h11 = s3 - s2;
  const r: Vec3 = [0, 0, 0];
  const v: Vec3 = [0, 0, 0];
  for (let c = 0; c < 3; c++) {
    const p0 = p.pos[i * 3 + c]!;
    const p1 = p.pos[j * 3 + c]!;
    const m0 = p.vel[i * 3 + c]!;
    const m1 = p.vel[j * 3 + c]!;
    r[c] = h00 * p0 + h10 * h * m0 + h01 * p1 + h11 * h * m1;
    v[c] =
      ((6 * s2 - 6 * s) * p0 +
        (3 * s2 - 4 * s + 1) * h * m0 +
        (-6 * s2 + 6 * s) * p1 +
        (3 * s2 - 2 * s) * h * m1) /
      h;
  }
  return { r, v, mass: p.mass[i]! + (p.mass[j]! - p.mass[i]!) * s };
}

export interface Approach {
  t: number;
  distance: number;
  relativeSpeed: number;
  shipPos: Vec3;
  targetPos: Vec3;
}

/** Closest approach between the predicted trajectory (from tFrom on) and a target's ephemeris. */
export function closestApproach(
  p: Prediction,
  target: (t: number) => StateVector,
  tFrom: number,
): Approach | null {
  const n = p.t.length;
  if (n < 2) return null;
  const dist = (time: number) => {
    const s = predictedStateAt(p, time);
    const o = target(time);
    return Math.hypot(s.r[0] - o.x, s.r[1] - o.y, s.r[2] - o.z);
  };
  let best = -1;
  let bestD = Infinity;
  for (let i = 0; i < n; i++) {
    if (p.t[i]! < tFrom) continue;
    const o = target(p.t[i]!);
    const d = Math.hypot(p.pos[i * 3]! - o.x, p.pos[i * 3 + 1]! - o.y, p.pos[i * 3 + 2]! - o.z);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  if (best < 0) return null;
  // Golden-section refinement over the neighbouring samples.
  let lo = Math.max(p.t[Math.max(best - 1, 0)]!, tFrom);
  let hi = p.t[Math.min(best + 1, n - 1)]!;
  const g = (Math.sqrt(5) - 1) / 2;
  let x1 = hi - g * (hi - lo);
  let x2 = lo + g * (hi - lo);
  let f1 = dist(x1);
  let f2 = dist(x2);
  for (let k = 0; k < 60 && hi - lo > 1; k++) {
    if (f1 < f2) {
      hi = x2;
      x2 = x1;
      f2 = f1;
      x1 = hi - g * (hi - lo);
      f1 = dist(x1);
    } else {
      lo = x1;
      x1 = x2;
      f1 = f2;
      x2 = lo + g * (hi - lo);
      f2 = dist(x2);
    }
  }
  const tc = (lo + hi) / 2;
  const s = predictedStateAt(p, tc);
  const o = target(tc);
  return {
    t: tc,
    distance: Math.hypot(s.r[0] - o.x, s.r[1] - o.y, s.r[2] - o.z),
    relativeSpeed: Math.hypot(s.v[0] - o.vx, s.v[1] - o.vy, s.v[2] - o.vz),
    shipPos: s.r,
    targetPos: [o.x, o.y, o.z],
  };
}
