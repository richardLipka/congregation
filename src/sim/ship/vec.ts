/** Tiny float64 3-vector helpers for single-ship dynamics (clarity over allocation-free speed). */
export type Vec3 = [number, number, number];

export const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const norm = (a: Vec3): number => Math.hypot(a[0], a[1], a[2]);
export const unit = (a: Vec3): Vec3 => {
  const n = norm(a);
  return n > 0 ? scale(a, 1 / n) : [0, 0, 0];
};

/** Radial / transverse / normal unit vectors of the osculating orbit (heliocentric). */
export function rtnFrame(r: Vec3, v: Vec3): { R: Vec3; T: Vec3; N: Vec3 } {
  const R = unit(r);
  let N = unit(cross(r, v));
  if (norm(N) === 0) N = [0, 0, 1];
  const T = cross(N, R);
  return { R, T, N };
}
