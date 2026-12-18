import { DAY, SUN_GM, YEAR } from "../constants";
import { propellantFor, type ShipSpec } from "../ship/spec";
import { budgetPropellant, sailBudget, splitSunward } from "./sailBudget";
import { cross, norm, sub, unit } from "../ship/vec";
import {
  simulateAutopilot,
  type AutopilotResult,
  type InterceptGoal,
  type PropulsionMode,
} from "./autopilot";
import { bodyState, type Body } from "./bodies";
import { solveLambert } from "./lambert";

export interface PorkchopRequest {
  spec: ShipSpec;
  /** Current total mass of the ship. */
  mass: number;
  origin: Body;
  target: Body;
  depStart: number;
  depEnd: number;
  tofMin: number;
  tofMax: number;
  nDep: number;
  nTof: number;
  /** Rendezvous (match the target's velocity, the default) or flyby (pass it close, no braking). */
  goal?: InterceptGoal;
}

export interface Porkchop {
  req: PorkchopRequest;
  depTimes: number[];
  tofs: number[];
  /** Impulsive Δv (departure + arrival), m/s, row-major [dep][tof]; NaN where Lambert has no solution. */
  dv: number[];
  /** 1 if the low-thrust ship can fly it: propellant (with 15 % finite-burn margin) and burn time ≤ half the flight. */
  feasible: number[];
  /**
   * Estimated propellant (kg) when the sail is used first: the sail is credited with a share of what it
   * can give over the flight, the ion drive with the rest of the Δv. Infinity without a solution.
   */
  sailPropellant: number[];
  /** Share of the impulsive Δv the sail is expected to give on a sail-first flight (0–1). */
  sailShare: number[];
}

/** Margin on impulsive Δv for finite-burn (gravity) losses of a low-thrust ship. */
export const FINITE_BURN_MARGIN = 1.15;

export function defaultWindow(origin: Body, target: Body, now: number) {
  const radius = (b: Body) => (b.kind === "orbit" ? b.elements.a : norm(bodyState(b, now).r));
  const a1 = radius(origin);
  const a2 = radius(target);
  const at = (a1 + a2) / 2;
  const hohmann = Math.PI * Math.sqrt((at * at * at) / SUN_GM);
  const p1 = 2 * Math.PI * Math.sqrt(a1 ** 3 / SUN_GM);
  const p2 = 2 * Math.PI * Math.sqrt(a2 ** 3 / SUN_GM);
  const synodic = Math.abs(1 / (1 / p1 - 1 / p2));
  return {
    depStart: now,
    depEnd: now + Math.min(Math.max(synodic, 0.5 * YEAR), 2 * YEAR),
    tofMin: Math.max(20 * DAY, 0.25 * hohmann),
    tofMax: Math.min(2 * hohmann + 60 * DAY, 3 * YEAR),
  };
}

export function computePorkchop(req: PorkchopRequest): Porkchop {
  const depTimes: number[] = [];
  const tofs: number[] = [];
  for (let i = 0; i < req.nDep; i++)
    depTimes.push(req.depStart + ((req.depEnd - req.depStart) * i) / (req.nDep - 1));
  for (let j = 0; j < req.nTof; j++) tofs.push(req.tofMin + ((req.tofMax - req.tofMin) * j) / (req.nTof - 1));
  const dv: number[] = [];
  const feasible: number[] = [];
  const sailPropellant: number[] = [];
  const sailShare: number[] = [];
  const propellant = req.mass - req.spec.dryMass;
  const aIon = req.spec.ion.thrust / req.mass;
  for (const td of depTimes) {
    const o = bodyState(req.origin, td);
    const normal = unit(cross(o.r, o.v));
    for (const tof of tofs) {
      const t = bodyState(req.target, td + tof);
      const lam = solveLambert(o.r, t.r, tof, SUN_GM, normal);
      if (!lam) {
        dv.push(NaN);
        feasible.push(0);
        sailPropellant.push(Infinity);
        sailShare.push(0);
        continue;
      }
      const flyby = req.goal === "flyby";
      const total = norm(sub(lam.v1, o.v)) + (flyby ? 0 : norm(sub(t.v, lam.v2)));
      dv.push(total);
      const ok =
        propellantFor(req.spec, req.mass, total * FINITE_BURN_MARGIN) <= propellant &&
        total / aIon <= 0.5 * tof;
      feasible.push(ok ? 1 : 0);
      // Sail first: the sunward parts and what the sail cannot give in time fall to the ion drive.
      const b = sailBudget(
        req.spec,
        req.mass,
        splitSunward(sub(lam.v1, o.v), o.r),
        flyby ? { free: 0, sun: 0, r: norm(t.r) } : splitSunward(sub(t.v, lam.v2), t.r),
        tof,
      );
      sailPropellant.push(budgetPropellant(req.spec, req.mass, b));
      sailShare.push(b.sailDv / Math.max(total, 1));
    }
  }
  return { req, depTimes, tofs, dv, feasible, sailPropellant, sailShare };
}

export interface RouteOption {
  label: string;
  departure: number;
  tof: number;
  impulsiveDv: number;
  mode: PropulsionMode;
  result: AutopilotResult;
}

/** Ship state at a departure time: riding the origin body until then. */
export function departureState(req: PorkchopRequest, t: number) {
  const o = bodyState(req.origin, t);
  return { t, r: o.r, v: o.v, mass: req.mass };
}

export function simulateRoute(
  pc: Porkchop,
  label: string,
  i: number,
  j: number,
  mode: PropulsionMode,
): RouteOption {
  const req = pc.req;
  const departure = pc.depTimes[i]!;
  const tof = pc.tofs[j]!;
  const result = simulateAutopilot({
    spec: req.spec,
    start: departureState(req, departure),
    target: req.target,
    arrival: departure + tof,
    mode,
    goal: req.goal,
  });
  return { label, departure, tof, impulsiveDv: pc.dv[i * pc.tofs.length + j]!, mode, result };
}

/** Picks fastest / balanced / cheapest feasible cells and flies each with the simulated autopilot. */
export function suggestRoutes(pc: Porkchop, mode: PropulsionMode): RouteOption[] {
  const n = pc.tofs.length;
  const cells: number[] = [];
  const propellant = pc.req.mass - pc.req.spec.dryMass;
  // Sail first: any cell whose sail-credited propellant estimate fits the tank is worth a try.
  for (let k = 0; k < pc.dv.length; k++)
    if (mode === "sail" ? pc.sailPropellant[k]! <= propellant : pc.feasible[k]) cells.push(k);
  if (cells.length === 0) return [];
  const arrival = (k: number) => pc.depTimes[Math.floor(k / n)]! + pc.tofs[k % n]!;
  const byDv = [...cells].sort((a, b) => pc.dv[a]! - pc.dv[b]!);
  const byArrival = [...cells].sort((a, b) => arrival(a) - arrival(b) || pc.dv[a]! - pc.dv[b]!);
  const cheapestDv = pc.dv[byDv[0]!]!;

  // The impulsive screen is optimistic near the edge of the ship's capability, so each pick is flown in
  // full and the next candidate is tried if the autopilot cannot make the rendezvous.
  const flown = new Map<number, RouteOption>();
  const fly = (label: string, k: number) => {
    let r = flown.get(k);
    if (!r) {
      r = simulateRoute(pc, label, Math.floor(k / n), k % n, mode);
      flown.set(k, r);
    }
    return r;
  };
  const firstFlyable = (label: string, candidates: number[]) => {
    let last: number | null = null;
    for (const k of candidates.slice(0, MAX_TRIES)) {
      last = k;
      if (fly(label, k).result.success) return k;
    }
    return last;
  };
  // Fastest: the earliest arrival under a Δv cap, with the cap bisected down until the route flies.
  const earliestUnder = (cap: number) => byArrival.find((k) => pc.dv[k]! <= cap) ?? null;
  const fastest = () => {
    let hi = pc.dv[byDv[byDv.length - 1]!]!;
    let lo = cheapestDv;
    const top = earliestUnder(hi)!;
    if (fly("Fastest", top).result.success) return top;
    for (let i = 0; i < BISECT_STEPS; i++) {
      const mid = (lo + hi) / 2;
      const k = earliestUnder(mid)!;
      if (fly("Fastest", k).result.success) lo = mid;
      else hi = mid;
    }
    return earliestUnder(lo);
  };
  // Sail first: the estimate is rough (±2×), so fly the most promising cells and keep whichever
  // flight, of all those flown for any suggestion, actually used the least propellant.
  const leastPropellant = () => {
    const ranked = [...cells].sort((a, b) => pc.sailPropellant[a]! - pc.sailPropellant[b]!);
    for (const k of ranked.slice(0, MAX_TRIES)) fly("Least propellant", k);
    let best: number | null = null;
    for (const [k, r] of flown)
      if (
        r.result.success &&
        (best === null || r.result.propellantUsed < flown.get(best)!.result.propellantUsed)
      )
        best = k;
    return best ?? ranked[0] ?? null;
  };
  const picks: [string, number | null][] = [
    ["Fastest", fastest()],
    [
      "Balanced",
      firstFlyable(
        "Balanced",
        byArrival.filter((k) => pc.dv[k]! <= cheapestDv * 1.3 + 500),
      ),
    ],
    mode === "sail" ? ["Least propellant", leastPropellant()] : ["Cheapest", firstFlyable("Cheapest", byDv)],
  ];
  const out = new Map<number, RouteOption>();
  for (const [label, k] of picks) {
    if (k === null) continue;
    const prev = out.get(k);
    if (prev) prev.label += ` / ${label}`;
    else out.set(k, { ...fly(label, k), label });
  }
  return [...out.values()];
}

/** Candidates flown per suggestion before giving up on it. */
const MAX_TRIES = 6;
const BISECT_STEPS = 5;
