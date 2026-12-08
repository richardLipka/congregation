import { TWO_PI } from "./constants";
import { perifocalBasis, solveKepler, meanMotion, type OrbitalElements, type StateVector } from "./kepler";

/**
 * Struct-of-arrays Kepler propagator for many bodies orbiting one central mass.
 * Positions at any time are exact two-body solutions (no accumulated error, any time warp).
 */
export class Ephemeris {
  readonly count: number;
  private readonly a: Float64Array;
  private readonly e: Float64Array;
  private readonly b: Float64Array;
  private readonly n: Float64Array;
  private readonly m0: Float64Array;
  /** P and Q basis vectors, 6 values per body. */
  private readonly basis: Float64Array;

  constructor(
    elements: readonly OrbitalElements[],
    readonly mu: number,
  ) {
    const count = elements.length;
    this.count = count;
    this.a = new Float64Array(count);
    this.e = new Float64Array(count);
    this.b = new Float64Array(count);
    this.n = new Float64Array(count);
    this.m0 = new Float64Array(count);
    this.basis = new Float64Array(count * 6);
    elements.forEach((el, k) => {
      this.a[k] = el.a;
      this.e[k] = el.e;
      this.b[k] = Math.sqrt(1 - el.e * el.e);
      this.n[k] = meanMotion(el.a, mu);
      this.m0[k] = el.m0;
      const p = perifocalBasis(el);
      this.basis.set([p.px, p.py, p.pz, p.qx, p.qy, p.qz], k * 6);
    });
  }

  /** Writes heliocentric positions (x, y, z per body, metres) at time t into out. */
  positionsAt(t: number, out: Float64Array): void {
    const { a, e, b, n, m0, basis } = this;
    for (let k = 0; k < this.count; k++) {
      const ek = e[k]!;
      // Inlined Kepler solve: M reduced to [0, 2π), third-order starting guess, Newton to 1e-12 rad
      // (sub-metre at 3.6 AU). Near-circular lanes converge in 1–2 iterations; sin/cos are reused.
      let M = (m0[k]! + n[k]! * t) % TWO_PI;
      if (M < 0) M += TWO_PI;
      const sM = Math.sin(M);
      let E = M + ek * sM * (1 + ek * Math.cos(M));
      let sE = Math.sin(E);
      let cE = Math.cos(E);
      for (let it = 0; it < 12; it++) {
        const dE = (E - ek * sE - M) / (1 - ek * cE);
        E -= dE;
        sE = Math.sin(E);
        cE = Math.cos(E);
        if (dE < 1e-12 && dE > -1e-12) break;
      }
      const ak = a[k]!;
      const xp = ak * (cE - ek);
      const yp = ak * b[k]! * sE;
      const o = k * 6;
      out[k * 3] = xp * basis[o]! + yp * basis[o + 3]!;
      out[k * 3 + 1] = xp * basis[o + 1]! + yp * basis[o + 4]!;
      out[k * 3 + 2] = xp * basis[o + 2]! + yp * basis[o + 5]!;
    }
  }

  /** Full state (position and velocity) of one body at time t. */
  stateAt(k: number, t: number): StateVector {
    const ek = this.e[k]!;
    const ak = this.a[k]!;
    const bk = this.b[k]!;
    const E = solveKepler(this.m0[k]! + this.n[k]! * t, ek);
    const cE = Math.cos(E);
    const sE = Math.sin(E);
    const xp = ak * (cE - ek);
    const yp = ak * bk * sE;
    const vk = Math.sqrt(this.mu * ak) / (ak * (1 - ek * cE));
    const vxp = -vk * sE;
    const vyp = vk * bk * cE;
    const o = k * 6;
    const B = this.basis;
    return {
      x: xp * B[o]! + yp * B[o + 3]!,
      y: xp * B[o + 1]! + yp * B[o + 4]!,
      z: xp * B[o + 2]! + yp * B[o + 5]!,
      vx: vxp * B[o]! + vyp * B[o + 3]!,
      vy: vxp * B[o + 1]! + vyp * B[o + 4]!,
      vz: vxp * B[o + 2]! + vyp * B[o + 5]!,
    };
  }
}

/** Samples an orbit ellipse (by eccentric anomaly) into out as x, y, z triples. */
export function sampleOrbit(el: Omit<OrbitalElements, "m0">, segments: number, out: Float64Array): void {
  const p = perifocalBasis(el);
  const b = Math.sqrt(1 - el.e * el.e);
  for (let s = 0; s < segments; s++) {
    const E = (s / segments) * Math.PI * 2;
    const xp = el.a * (Math.cos(E) - el.e);
    const yp = el.a * b * Math.sin(E);
    out[s * 3] = xp * p.px + yp * p.qx;
    out[s * 3 + 1] = xp * p.py + yp * p.qy;
    out[s * 3 + 2] = xp * p.pz + yp * p.qz;
  }
}

export function distance(ax: number, ay: number, az: number, bx: number, by: number, bz: number): number {
  return Math.hypot(ax - bx, ay - by, az - bz);
}
