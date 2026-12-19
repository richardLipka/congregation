import { DAY, SUN_GM } from "../sim/constants";
import type { Ephemeris } from "../sim/ephemeris";
import { HIST } from "../hist/params";
import { solveLambert } from "../sim/nav/lambert";
import type { Vec3 } from "../sim/ship/vec";

/** Flight times tried for a railgun container (days; the engine keeps a year of shipments). */
export const RAIL_TOFS = [20, 40, 60, 90, 120, 180, 240, 300, 365];

/** A container's path: where and how fast it leaves, and when it is caught at the other end. */
export interface RailArc {
  r0: Vec3;
  v0: Vec3;
  arrive: number;
  /** Launch speed relative to the launcher (m/s). */
  dv: number;
}

/**
 * The path a railgun would fire a container on: of the flight times tried, going either way round the
 * sun, the one with the least launch speed. The engine sends food between habitats on similar orbits
 * without regard to where on them they are; a shipment the railgun could not reach within its Δv
 * (HIST.railDv) on any of these paths is not drawn (null).
 */
export function railArc(eph: Ephemeris, from: number, to: number, depart: number): RailArc | null {
  const a = eph.stateAt(from, depart);
  const r0: Vec3 = [a.x, a.y, a.z];
  const v: Vec3 = [a.vx, a.vy, a.vz];
  // The launcher's own sense of rotation, and the other.
  const h: Vec3 = [r0[1] * v[2] - r0[2] * v[1], r0[2] * v[0] - r0[0] * v[2], r0[0] * v[1] - r0[1] * v[0]];
  const back: Vec3 = [-h[0], -h[1], -h[2]];
  let best: RailArc | null = null;
  for (const d of RAIL_TOFS) {
    const s = eph.stateAt(to, depart + d * DAY);
    for (const n of [h, back]) {
      const sol = solveLambert(r0, [s.x, s.y, s.z], d * DAY, SUN_GM, n);
      if (!sol || !sol.v1.every(Number.isFinite)) continue;
      const dv = Math.hypot(sol.v1[0] - v[0], sol.v1[1] - v[1], sol.v1[2] - v[2]);
      if (!best || dv < best.dv) best = { r0, v0: sol.v1, arrive: depart + d * DAY, dv };
    }
  }
  return best && best.dv <= HIST.railDv ? best : null;
}

/**
 * A merchant's mean path for a voyage of fixed times: the transfer arc going either way round the sun
 * that needs the least launch speed. Null when neither stays near the two orbits (a short hop to a near
 * neighbour on the same lane, where the arc degenerates): the hop is then drawn straight.
 */
export function voyageArc(
  eph: Ephemeris,
  from: number,
  to: number,
  depart: number,
  arrive: number,
): Vec3 | null {
  const a = eph.stateAt(from, depart);
  const r0: Vec3 = [a.x, a.y, a.z];
  const v: Vec3 = [a.vx, a.vy, a.vz];
  const h: Vec3 = [r0[1] * v[2] - r0[2] * v[1], r0[2] * v[0] - r0[0] * v[2], r0[0] * v[1] - r0[1] * v[0]];
  const b = eph.stateAt(to, arrive);
  const rNow = Math.hypot(...r0);
  const rEnd = Math.hypot(b.x, b.y, b.z);
  const vEsc = Math.sqrt((2 * SUN_GM) / rNow);
  let best: Vec3 | null = null;
  let bestDv = Infinity;
  for (const n of [h, [-h[0], -h[1], -h[2]] as Vec3]) {
    const sol = solveLambert(r0, [b.x, b.y, b.z], arrive - depart, SUN_GM, n);
    if (!sol || !sol.v1.every(Number.isFinite) || Math.hypot(...sol.v1) >= vEsc) continue;
    // A path that swings far out past both ends is a degenerate arc, not a voyage.
    const size = 1 / (2 / rNow - Math.hypot(...sol.v1) ** 2 / SUN_GM);
    if (size > 1.5 * Math.max(rNow, rEnd)) continue;
    const dv = Math.hypot(sol.v1[0] - v[0], sol.v1[1] - v[1], sol.v1[2] - v[2]);
    if (dv < bestDv) {
      bestDv = dv;
      best = sol.v1;
    }
  }
  return best;
}
