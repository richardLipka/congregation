import type { Vec3 } from "./vec";
import { solveKepler } from "../kepler";

/** Stumpff functions C(z), S(z) with series expansions near z = 0. */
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

/**
 * Exact two-body propagation of a state vector by dt with universal variables (any conic).
 * Used for coasting arcs: no integration error however long the coast.
 */
export function propagateKepler(r0: Vec3, v0: Vec3, dt: number, mu: number): { r: Vec3; v: Vec3 } {
  const r0n = Math.hypot(r0[0], r0[1], r0[2]);
  const v0sq = v0[0] ** 2 + v0[1] ** 2 + v0[2] ** 2;
  const vr0 = (r0[0] * v0[0] + r0[1] * v0[1] + r0[2] * v0[2]) / r0n;
  const alpha = 2 / r0n - v0sq / mu; // 1/a
  const sqrtMu = Math.sqrt(mu);

  let chi: number;
  if (alpha > 0) {
    // Elliptic: drop whole periods (to within half a period either way), then solve Kepler's equation
    // for the eccentric anomaly; the universal variable is its change over √a. (Newton on the
    // universal variable itself can leave the first branch near a full period or near apoapsis of an
    // eccentric orbit, and return a point far off the orbit.)
    const period = 2 * Math.PI * Math.sqrt(1 / (alpha * alpha * alpha * mu));
    dt = dt % period;
    if (dt > period / 2) dt -= period;
    else if (dt < -period / 2) dt += period;
    const eCos = 1 - r0n * alpha;
    const eSin = (r0n * vr0) / Math.sqrt(mu / alpha);
    const e = Math.hypot(eCos, eSin);
    const E0 = Math.atan2(eSin, eCos);
    const dM = Math.sqrt(mu * alpha ** 3) * dt;
    const E1 = solveKepler(E0 - eSin + dM, e);
    let dE = E1 - E0;
    dE += 2 * Math.PI * Math.round((dM - dE) / (2 * Math.PI));
    chi = dE / Math.sqrt(alpha);
  } else chi = (sqrtMu * dt) / r0n;
  for (let k = 0; alpha <= 0 && k < 60; k++) {
    const z = alpha * chi * chi;
    const C = stumpffC(z);
    const S = stumpffS(z);
    const F =
      ((r0n * vr0) / sqrtMu) * chi * chi * C + (1 - alpha * r0n) * chi ** 3 * S + r0n * chi - sqrtMu * dt;
    const dF = ((r0n * vr0) / sqrtMu) * chi * (1 - z * S) + (1 - alpha * r0n) * chi * chi * C + r0n;
    const step = F / dF;
    chi -= step;
    if (Math.abs(step) < 1e-9 * Math.max(1, Math.abs(chi))) break;
  }

  const z = alpha * chi * chi;
  const C = stumpffC(z);
  const S = stumpffS(z);
  const f = 1 - ((chi * chi) / r0n) * C;
  const g = dt - (chi ** 3 / sqrtMu) * S;
  const r: Vec3 = [f * r0[0] + g * v0[0], f * r0[1] + g * v0[1], f * r0[2] + g * v0[2]];
  const rn = Math.hypot(r[0], r[1], r[2]);
  const fdot = (sqrtMu / (rn * r0n)) * (alpha * chi ** 3 * S - chi);
  const gdot = 1 - ((chi * chi) / rn) * C;
  const v: Vec3 = [fdot * r0[0] + gdot * v0[0], fdot * r0[1] + gdot * v0[1], fdot * r0[2] + gdot * v0[2]];
  return { r, v };
}
