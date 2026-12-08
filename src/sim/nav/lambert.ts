import { cross, dot, norm, type Vec3 } from "../ship/vec";

export interface LambertSolution {
  v1: Vec3;
  v2: Vec3;
}

function stumpffC(z: number): number {
  if (z > 1e-6) return (1 - Math.cos(Math.sqrt(z))) / z;
  if (z < -1e-6) return (Math.cosh(Math.sqrt(-z)) - 1) / -z;
  return 1 / 2 - z / 24 + (z * z) / 720;
}

function stumpffS(z: number): number {
  if (z > 1e-6) {
    const s = Math.sqrt(z);
    return (s - Math.sin(s)) / (s * s * s);
  }
  if (z < -1e-6) {
    const s = Math.sqrt(-z);
    return (Math.sinh(s) - s) / (s * s * s);
  }
  return 1 / 6 - z / 120 + (z * z) / 5040;
}

const Z_MAX = 4 * Math.PI * Math.PI * (1 - 1e-12);

/**
 * Lambert's problem: the conic that goes from r1 to r2 in time dt (zero-revolution).
 * Universal-variable formulation solved by bisection on z = α·χ², which is robust for every
 * transfer angle except exactly 0 or 180°. The transfer direction follows `refNormal`
 * (usually the ship's angular momentum), so retrograde geometry is handled consistently.
 * Returns null when there is no solution (degenerate geometry or dt ≤ 0).
 */
export function solveLambert(
  r1: Vec3,
  r2: Vec3,
  dt: number,
  mu: number,
  refNormal: Vec3,
): LambertSolution | null {
  if (!(dt > 0)) return null;
  const r1n = norm(r1);
  const r2n = norm(r2);
  const cosDth = Math.min(Math.max(dot(r1, r2) / (r1n * r2n), -1), 1);
  const prograde = dot(cross(r1, r2), refNormal) >= 0;
  const dth = prograde ? Math.acos(cosDth) : 2 * Math.PI - Math.acos(cosDth);
  if (Math.abs(1 - cosDth) < 1e-12) return null;
  const A = Math.sin(dth) * Math.sqrt((r1n * r2n) / (1 - cosDth));
  if (Math.abs(A) < 1e-9 * Math.sqrt(r1n * r2n)) return null;
  const sqrtMu = Math.sqrt(mu);

  const y = (z: number) => r1n + r2n + (A * (z * stumpffS(z) - 1)) / Math.sqrt(stumpffC(z));
  const F = (z: number) => {
    const yz = y(z);
    if (yz < 0) return -Infinity;
    return Math.pow(yz / stumpffC(z), 1.5) * stumpffS(z) + A * Math.sqrt(yz) - sqrtMu * dt;
  };

  // Bracket: F increases monotonically with z on the single-revolution branch.
  let lo = -4 * Math.PI * Math.PI;
  // Make sure y(lo) ≥ 0 (needed when A > 0).
  while (y(lo) < 0 && lo < Z_MAX) lo += 0.1;
  let guard = 0;
  while (F(lo) > 0 && guard++ < 60) lo -= 4 * Math.PI * Math.PI * 2 ** guard;
  if (F(lo) > 0) return null;
  let hi = Z_MAX; // F → +∞ as z → 4π² (time of flight → ∞)
  for (let k = 0; k < 200; k++) {
    const mid = 0.5 * (lo + hi);
    const fm = F(mid);
    if (fm > 0) hi = mid;
    else lo = mid;
    if (hi - lo < 1e-13 * Math.max(1, Math.abs(mid))) break;
  }
  const z = 0.5 * (lo + hi);
  const yz = y(z);
  if (!(yz > 0)) return null;
  const f = 1 - yz / r1n;
  const g = A * Math.sqrt(yz / mu);
  const gdot = 1 - yz / r2n;
  if (Math.abs(g) < 1e-12) return null;
  const v1: Vec3 = [(r2[0] - f * r1[0]) / g, (r2[1] - f * r1[1]) / g, (r2[2] - f * r1[2]) / g];
  const v2: Vec3 = [(gdot * r2[0] - r1[0]) / g, (gdot * r2[1] - r1[1]) / g, (gdot * r2[2] - r1[2]) / g];
  if (![...v1, ...v2].every(Number.isFinite)) return null;
  return { v1, v2 };
}
