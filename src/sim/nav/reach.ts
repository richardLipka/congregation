import { DAY, SUN_GM, YEAR } from "../constants";
import type { OrbitalElements } from "../kepler";
import { propellantFor, type ShipSpec } from "../ship/spec";
import { sailBudget } from "./sailBudget";
import type { Vec3 } from "../ship/vec";

/**
 * Reach of the ship across the Congregation, estimated without flying anything: which habitats it can
 * reach on the propellant it carries, which need refuelling stops on the way, and the stops themselves.
 *
 * A leg is rated from a Hohmann transfer between the two (near-circular) orbits, a plane change and
 * a phasing allowance (see hohmann()); on average that matches the porkchop minimum. The
 * ion drive pays that Δv with the finite-burn margin, less what the sail is credited with over the
 * flight (as for sail-first routes), plus a reserve for the rendezvous. The navigation computer then
 * flies each leg in full; the estimate only decides what is worth asking it.
 */

/** Margin on impulsive Δv for finite burns (as in the porkchop screen). */
const MARGIN = 1.15;
/** Days spent in port at each refuelling stop. */
const PORT_DAYS = 5;

export interface Leg {
  /** Impulsive Δv estimate (m/s), and its parts at departure and at arrival. */
  dv: number;
  dvDep: number;
  dvArr: number;
  /** Hohmann flight time (s). */
  tof: number;
  /** Mean wait for a transfer window (s): a quarter of the synodic period, at most half a year. */
  wait: number;
}

const normalOf = (e: OrbitalElements): Vec3 => [
  Math.sin(e.i) * Math.sin(e.raan),
  -Math.sin(e.i) * Math.cos(e.raan),
  Math.cos(e.i),
];

/** Time over which phasing between near co-orbital habitats is assumed to be spread. */
const PHASING_TIME = 2 * YEAR;

/**
 * A leg between circular orbits of radius r1 and r2 whose planes differ by di (rad): a Hohmann transfer,
 * the plane change paid at the faster end (impulsive transfers near 180° handle plane changes badly),
 * and a phasing term for orbits so alike that they rarely line up: the orbit is shifted just enough to
 * drift a quarter turn within two years. Calibrated against porkchop minima on the test worlds: mean
 * error a few per cent, but single legs can be 40 % off either way, so it is only a guide.
 */
export function hohmann(r1: number, r2: number, di: number): Leg {
  const at = (r1 + r2) / 2;
  const v1 = Math.sqrt(SUN_GM / r1);
  const v2 = Math.sqrt(SUN_GM / r2);
  const vt1 = Math.sqrt(SUN_GM * (2 / r1 - 1 / at));
  const vt2 = Math.sqrt(SUN_GM * (2 / r2 - 1 / at));
  const n1 = Math.sqrt(SUN_GM / (r1 * r1 * r1));
  const n2 = Math.sqrt(SUN_GM / (r2 * r2 * r2));
  const dn = Math.abs(n1 - n2);
  const n = (n1 + n2) / 2;
  const v = (v1 + v2) / 2;
  const phasing = (v * Math.max(0, Math.PI / 2 / PHASING_TIME - dn)) / (1.5 * n);
  // Hohmann burns are along the orbit, never sunward; the plane change goes with the faster end.
  const plane = di * Math.max(v1, v2);
  const dvDep = Math.abs(vt1 - v1) + (r1 <= r2 ? plane : 0) + phasing / 2;
  const dvArr = Math.abs(v2 - vt2) + (r1 <= r2 ? 0 : plane) + phasing / 2;
  const dv = dvDep + dvArr;
  const tof = Math.PI * Math.sqrt((at * at * at) / SUN_GM);
  const synodic = dn > 1e-12 ? (2 * Math.PI) / dn : Infinity;
  return { dv, dvDep, dvArr, tof, wait: Math.min(0.25 * synodic, 0.5 * YEAR) };
}

/** Leg between two habitat orbits. */
export function legBetween(a: OrbitalElements, b: OrbitalElements): Leg {
  const na = normalOf(a);
  const nb = normalOf(b);
  const c = Math.min(1, Math.max(-1, na[0] * nb[0] + na[1] * nb[1] + na[2] * nb[2]));
  return hohmann(a.a, b.a, Math.acos(c));
}

/**
 * Propellant (kg) a leg needs: sailing first (the sail's share at each end limited by its push there,
 * see sailBudget), or by the ion drive alone if that is less.
 */
export function legPropellant(spec: ShipSpec, mass: number, leg: Leg, r1: number, r2: number): number {
  const b = sailBudget(
    spec,
    mass,
    { free: leg.dvDep, sun: 0, r: r1 },
    { free: leg.dvArr, sun: 0, r: r2 },
    leg.tof,
  );
  return propellantFor(spec, mass, Math.min(b.ionDv, leg.dv * MARGIN));
}

export interface ReachRequest {
  spec: ShipSpec;
  elements: readonly OrbitalElements[];
  /** Where the ship starts: a habitat (docked) or its own orbit. */
  origin: number | OrbitalElements;
  /** Propellant on board now (kg). */
  propellant: number;
  /** 1 where the ship may dock, 2 where it may also refuel (a dockable, inhabited port). */
  ports: Uint8Array;
  /**
   * Game time now (s). Given, each leg waits for its real window: the phase of the two orbits on the day
   * it would leave. Without it, the mean wait (a quarter of the synodic period).
   */
  t?: number;
  /** Longitude of the ship now (rad), for an origin in flight (taken from its position). */
  originLongitude?: number;
}

/** Mean longitude of an orbit at a time (near-circular orbits: Ω + ω + M). */
export const longitudeAt = (e: OrbitalElements, t: number): number =>
  e.raan + e.argp + e.m0 + Math.sqrt(SUN_GM / (e.a * e.a * e.a)) * t;

const TWO_PI = 2 * Math.PI;

/**
 * Days to wait for a Hohmann window from an orbit of size a1 at longitude l1 to one of size a2 at l2:
 * the target must lead by π − n₂·tof when the ship leaves. Capped as the mean wait is (a later window
 * is traded for Δv by the navigation computer, as the phasing term assumes).
 */
export function windowWait(a1: number, l1: number, a2: number, l2: number, leg: Leg): number {
  const n1 = Math.sqrt(SUN_GM / (a1 * a1 * a1));
  const n2 = Math.sqrt(SUN_GM / (a2 * a2 * a2));
  const dn = n2 - n1;
  // Orbits too alike to line up in time: the phasing term pays for it, as in the mean estimate.
  if (Math.abs(dn) < TWO_PI / (4 * YEAR)) return leg.wait;
  const need = Math.PI - n2 * leg.tof;
  let x = (need - (l2 - l1)) / dn;
  const syn = TWO_PI / Math.abs(dn);
  x = ((x % syn) + syn) % syn;
  return Math.min(x, 0.5 * YEAR);
}

export interface Reach {
  /** −1 out of reach, 0 directly on the propellant aboard, n: n refuelling stops on the way. */
  stops: Int8Array;
  /** Previous stop on the best route (−1: straight from the origin). */
  parent: Int32Array;
  /** Estimated time to arrive (s from now), including waits for windows and days in port. */
  time: Float64Array;
}

/** Most stops a route may make. */
export const MAX_STOPS = 6;
/** Ports grouped for expansion: orbit-size bins (relative width) and plane bins (rad). */
const BIN_A = 0.025;
const BIN_PLANE = 0.015;

/**
 * Best routes from the origin to every habitat: fewest refuelling stops first, then the earliest
 * estimated arrival. Searched in layers (direct, one stop, two stops…); legs after the first start
 * with a full tank, and stops must be ports that refuel. Candidates for a leg lie in a window of orbit
 * sizes the tank can bridge (a plane change only adds Δv). Of the ports reached in a layer only the
 * earliest in each bin of orbit size and plane goes on to the next, since ports in the same bin reach
 * nearly the same places; this keeps a 10,000-habitat search well under a second.
 */
export function computeReach(req: ReachRequest): Reach {
  const { spec, elements, ports } = req;
  const n = elements.length;
  const full = spec.dryMass + spec.propellantCapacity;
  const stops = new Int8Array(n).fill(-1);
  const parent = new Int32Array(n).fill(-1);
  const time = new Float64Array(n).fill(Infinity);
  const origin = req.origin;
  const originId = typeof origin === "number" ? origin : -1;
  const A = Float64Array.from(elements, (e) => e.a);
  // Longitudes now and mean motions (phase of each orbit; s from now).
  const now = req.t ?? null;
  const L = Float64Array.from(elements, (e) => longitudeAt(e, now ?? 0));
  const M = Float64Array.from(elements, (e) => Math.sqrt(SUN_GM / (e.a * e.a * e.a)));
  const N = new Float64Array(3 * n);
  elements.forEach((e, k) => N.set(normalOf(e), 3 * k));
  const order = Int32Array.from({ length: n }, (_, k) => k).sort((x, y) => A[x]! - A[y]!);
  const sortedA = Float64Array.from(order, (k) => A[k]!);
  const lowerBound = (x: number) => {
    let lo = 0;
    let hi = n;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (sortedA[mid]! < x) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };

  // Rate every leg from one place (orbit size a, normal nrm, leaving at t0 with propellant p) and keep
  // the earliest arrival at each habitat not reached in an earlier layer.
  const relax = (
    fromId: number,
    a: number,
    nrm: Vec3,
    t0: number,
    p: number,
    mass: number,
    layer: number,
    lon: number,
  ) => {
    const ok = (a2: number) => legPropellant(spec, mass, hohmann(a, a2, 0), a, a2) <= p;
    if (!ok(a)) return;
    const edge = (dir: number) => {
      let lo = 0;
      let hi = 3;
      if (ok(a * Math.exp(dir * hi))) return a * Math.exp(dir * hi);
      for (let k = 0; k < 24; k++) {
        const mid = (lo + hi) / 2;
        if (ok(a * Math.exp(dir * mid))) lo = mid;
        else hi = mid;
      }
      return a * Math.exp(dir * lo);
    };
    const k1 = lowerBound(edge(1) * (1 + 1e-9));
    for (let k = lowerBound(edge(-1)); k < k1; k++) {
      const j = order[k]!;
      if (j === fromId || j === originId || !ports[j] || (stops[j]! >= 0 && stops[j]! < layer)) continue;
      const c = nrm[0] * N[3 * j]! + nrm[1] * N[3 * j + 1]! + nrm[2] * N[3 * j + 2]!;
      const leg = hohmann(a, A[j]!, Math.acos(Math.min(1, Math.max(-1, c))));
      if (legPropellant(spec, mass, leg, a, A[j]!) > p) continue;
      const wait = now === null ? leg.wait : windowWait(a, lon, A[j]!, L[j]! + M[j]! * t0, leg);
      const t = t0 + wait + leg.tof;
      if (t < time[j]! || stops[j]! < 0) {
        time[j] = t;
        stops[j] = layer;
        parent[j] = layer === 0 ? -1 : fromId;
      }
    }
  };

  const oe = typeof origin === "number" ? elements[origin]! : origin;
  const lon0 = typeof origin === "number" ? L[origin]! : (req.originLongitude ?? oe.raan + oe.argp + oe.m0);
  relax(originId, oe.a, normalOf(oe), 0, req.propellant, spec.dryMass + req.propellant, 0, lon0);

  for (let layer = 0; layer < MAX_STOPS; layer++) {
    // Representatives of the refuelling ports reached in this layer, one per bin.
    const reps = new Map<string, number>();
    for (let j = 0; j < n; j++) {
      if (stops[j] !== layer || ports[j] !== 2) continue;
      const key = `${Math.round(Math.log(A[j]!) / BIN_A)}:${Math.round(N[3 * j]! / BIN_PLANE)}:${Math.round(N[3 * j + 1]! / BIN_PLANE)}`;
      const r = reps.get(key);
      if (r === undefined || time[j]! < time[r]!) reps.set(key, j);
    }
    if (reps.size === 0) break;
    for (const j of reps.values())
      relax(
        j,
        A[j]!,
        [N[3 * j]!, N[3 * j + 1]!, N[3 * j + 2]!],
        time[j]! + PORT_DAYS * DAY,
        spec.propellantCapacity,
        full,
        layer + 1,
        L[j]! + M[j]! * (time[j]! + PORT_DAYS * DAY),
      );
  }
  return { stops, parent, time };
}

/** The stops of the best route to a habitat, in order, ending with the habitat itself. */
export function routeTo(reach: Reach, target: number): number[] {
  if (reach.stops[target]! < 0) return [];
  const path: number[] = [];
  for (let k = target; k >= 0; k = reach.parent[k]!) path.unshift(k);
  return path;
}

/**
 * The orbit a ship in flight is on, as far as reach is concerned: its plane, and its size taken as the
 * semi-latus rectum h²/μ (near-circular orbits; unaffected by the sail's push along the sun line).
 */
export function orbitOfState(r: Vec3, v: Vec3): OrbitalElements {
  const h: Vec3 = [r[1] * v[2] - r[2] * v[1], r[2] * v[0] - r[0] * v[2], r[0] * v[1] - r[1] * v[0]];
  const hn = Math.hypot(h[0], h[1], h[2]);
  const i = Math.acos(Math.min(1, Math.max(-1, h[2] / hn)));
  // Ascending node along z × h.
  const raan = Math.atan2(h[0], -h[1]);
  return { a: (hn * hn) / SUN_GM, e: 0, i, raan, argp: 0, m0: 0 };
}
