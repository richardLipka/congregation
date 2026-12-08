import { TWO_PI } from "./constants";

/** Classical orbital elements (heliocentric ecliptic frame). Angles in radians, a in metres. */
export interface OrbitalElements {
  a: number;
  e: number;
  i: number;
  /** Longitude of ascending node Ω. */
  raan: number;
  /** Argument of periapsis ω. */
  argp: number;
  /** Mean anomaly at epoch t = 0. */
  m0: number;
}

/** Perifocal basis vectors P (towards periapsis) and Q (90° ahead in the orbit plane). */
export interface PerifocalBasis {
  px: number;
  py: number;
  pz: number;
  qx: number;
  qy: number;
  qz: number;
}

export function perifocalBasis(el: Pick<OrbitalElements, "i" | "raan" | "argp">): PerifocalBasis {
  const cO = Math.cos(el.raan);
  const sO = Math.sin(el.raan);
  const cw = Math.cos(el.argp);
  const sw = Math.sin(el.argp);
  const ci = Math.cos(el.i);
  const si = Math.sin(el.i);
  return {
    px: cO * cw - sO * sw * ci,
    py: sO * cw + cO * sw * ci,
    pz: sw * si,
    qx: -cO * sw - sO * cw * ci,
    qy: -sO * sw + cO * cw * ci,
    qz: cw * si,
  };
}

export function meanMotion(a: number, mu: number): number {
  return Math.sqrt(mu / (a * a * a));
}

export function orbitalPeriod(a: number, mu: number): number {
  return TWO_PI / meanMotion(a, mu);
}

/** Wrap an angle to [0, 2π). */
export function wrapAngle(x: number): number {
  const r = x % TWO_PI;
  return r < 0 ? r + TWO_PI : r;
}

/**
 * Solve Kepler's equation M = E − e·sin E for the eccentric anomaly (elliptic orbits, 0 ≤ e < 1).
 * Newton iteration with a starting guess that converges for all e < 1.
 */
export function solveKepler(meanAnomaly: number, e: number): number {
  const M = wrapAngle(meanAnomaly);
  let E = e < 0.8 ? M : Math.PI;
  for (let k = 0; k < 30; k++) {
    const f = E - e * Math.sin(E) - M;
    const dE = f / (1 - e * Math.cos(E));
    E -= dE;
    if (Math.abs(dE) < 1e-14) break;
  }
  return E;
}

export interface StateVector {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
}

/** Position and velocity at time t (seconds since epoch) for an elliptic orbit around a body with GM = mu. */
export function stateAt(
  el: OrbitalElements,
  mu: number,
  t: number,
  basis: PerifocalBasis = perifocalBasis(el),
): StateVector {
  const n = meanMotion(el.a, mu);
  const E = solveKepler(el.m0 + n * t, el.e);
  const cE = Math.cos(E);
  const sE = Math.sin(E);
  const b = Math.sqrt(1 - el.e * el.e);
  const xp = el.a * (cE - el.e);
  const yp = el.a * b * sE;
  const r = el.a * (1 - el.e * cE);
  const k = Math.sqrt(mu * el.a) / r;
  const vxp = -k * sE;
  const vyp = k * b * cE;
  return {
    x: xp * basis.px + yp * basis.qx,
    y: xp * basis.py + yp * basis.qy,
    z: xp * basis.pz + yp * basis.qz,
    vx: vxp * basis.px + vyp * basis.qx,
    vy: vxp * basis.py + vyp * basis.qy,
    vz: vxp * basis.pz + vyp * basis.qz,
  };
}

export function periapsis(el: Pick<OrbitalElements, "a" | "e">): number {
  return el.a * (1 - el.e);
}

export function apoapsis(el: Pick<OrbitalElements, "a" | "e">): number {
  return el.a * (1 + el.e);
}
