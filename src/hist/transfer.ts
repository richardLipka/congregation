import { DAY, SUN_GM } from "../sim/constants";
import type { Ephemeris } from "../sim/ephemeris";
import type { StateVector } from "../sim/kepler";
import { solveLambert } from "../sim/nav/lambert";
import { sailBudget, splitSunward } from "../sim/nav/sailBudget";
import { propellantFor, type ShipSpec } from "../sim/ship/spec";
import { cross, sub, type Vec3 } from "../sim/ship/vec";
import { tOfDay } from "./calendar";

/** A planned voyage: the transfer conic from departure to arrival, and what it costs. */
export interface TransferPlan {
  /** Departure and arrival (history days; whole days). */
  depDay: number;
  arrDay: number;
  /** Heliocentric position (m) and velocity (m/s) on the transfer conic at departure. */
  r1: Vec3;
  v1: Vec3;
  /** Impulsive Δv (m/s), the ion share of it (margin included) and the propellant used (kg). */
  dv: number;
  ionDv: number;
  propellant: number;
  /** Share of the impulsive Δv the sail gives. */
  sailShare: number;
}

export interface PlanRequest {
  from: number;
  to: number;
  /** Earliest departure (history day). */
  earliest: number;
  spec: ShipSpec;
  /** Total mass at departure (kg) and the propellant on board (kg). */
  mass: number;
  propellant: number;
  /** Weight of a day of waiting or flying against a tonne of propellant (tonnes per day). */
  timeWeight: number;
  /** A quick search (half the departures, four flight times), for routine cargo. */
  coarse?: boolean;
  /** Latest arrival (history day): an expedition must be there before its bauble opens. */
  latestArrival?: number;
}

/** Search grid: departures over at most this many days, flight times as shares of the Hohmann time. */
const DEP_STEPS = 12;
const MAX_WINDOW_DAYS = 400;
const TOF_SHARES = [0.55, 0.65, 0.75, 0.85, 0.95, 1.05, 1.2, 1.4, 1.65, 2];
const TOF_COARSE = [0.75, 0.95, 1.2, 1.65];

const vecR = (s: StateVector): Vec3 => [s.x, s.y, s.z];
const vecV = (s: StateVector): Vec3 => [s.vx, s.vy, s.vz];

/**
 * Plans voyages between habitats on their real orbits: a coarse search over departure date and flight
 * time, each cell a Lambert transfer costed with the sail-first budget (the sail gives what it can, the
 * ion drive the sunward parts and the rest). Picks the cell that best trades propellant against time.
 */
export class TransferService {
  /** Lambert solutions computed (for the run report). */
  solved = 0;

  constructor(
    private readonly eph: Ephemeris,
    private readonly historyDays: number,
  ) {}

  /** Hohmann flight time (days) between the orbits of two habitats (semi-major axes). */
  hohmannDays(a1: number, a2: number): number {
    return (Math.PI * Math.sqrt(((a1 + a2) / 2) ** 3 / SUN_GM)) / DAY;
  }

  plan(req: PlanRequest, a1: number, a2: number): TransferPlan | null {
    const hoh = this.hohmannDays(a1, a2);
    // Synodic period of the two orbits bounds the useful departure window.
    const n1 = Math.sqrt(SUN_GM / a1 ** 3);
    const n2 = Math.sqrt(SUN_GM / a2 ** 3);
    const synodic = Math.abs(n1 - n2) > 1e-12 ? (2 * Math.PI) / Math.abs(n1 - n2) / DAY : Infinity;
    const window = Math.min(synodic, MAX_WINDOW_DAYS);
    const steps = req.coarse ? DEP_STEPS / 2 : DEP_STEPS;
    const step = Math.max(1, Math.floor(window / steps));
    let best: TransferPlan | null = null;
    let bestScore = Infinity;
    for (let i = 0; i < steps; i++) {
      const depDay = req.earliest + i * step;
      const o = this.eph.stateAt(req.from, tOfDay(depDay, this.historyDays));
      const ro = vecR(o);
      const vo = vecV(o);
      const h = cross(ro, vo);
      for (const share of req.coarse ? TOF_COARSE : TOF_SHARES) {
        const tofDays = Math.max(5, Math.round(share * hoh));
        const arrDay = depDay + tofDays;
        if (req.latestArrival !== undefined && arrDay > req.latestArrival) continue;
        const t = this.eph.stateAt(req.to, tOfDay(arrDay, this.historyDays));
        const rt = vecR(t);
        const l = solveLambert(ro, rt, tofDays * DAY, SUN_GM, h);
        this.solved++;
        if (!l) continue;
        const d1 = sub(l.v1, vo);
        const d2 = sub(vecV(t), l.v2);
        const dep = splitSunward(d1, ro);
        const arr = splitSunward(d2, rt);
        const dv = Math.hypot(dep.free, dep.sun) + Math.hypot(arr.free, arr.sun);
        const b = sailBudget(req.spec, req.mass, dep, arr, tofDays * DAY);
        const propellant = propellantFor(req.spec, req.mass, b.ionDv);
        if (propellant > req.propellant) continue;
        const score = propellant / 1000 + req.timeWeight * (arrDay - req.earliest);
        if (score < bestScore) {
          bestScore = score;
          best = {
            depDay,
            arrDay,
            r1: ro,
            v1: l.v1,
            dv,
            ionDv: b.ionDv,
            propellant,
            sailShare: dv > 0 ? b.sailDv / dv : 1,
          };
        }
      }
    }
    return best;
  }
}
