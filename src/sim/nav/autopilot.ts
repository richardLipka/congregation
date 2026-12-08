import { DAY, SUN_GM } from "../constants";
import type { FlightPlan, PlanSegment } from "../ship/plan";
import { propagateShip, type ShipState } from "../ship/propagate";
import type { Prediction } from "../ship/predict";
import { DOCK_RANGE, propellantFor, type ShipSpec } from "../ship/spec";
import { propagateKepler } from "../ship/universal";
import { cross, norm, sub, unit, type Vec3 } from "../ship/vec";
import { bodyState, type Body } from "./bodies";
import { solveLambert } from "./lambert";
import { ionTowards, sailTowards } from "./steering";

/**
 * Propulsion used by the autopilot. Sail-only rendezvous is not offered yet: a sail cannot thrust
 * sunward, and the terminal guidance below needs arbitrary directions to brake (manual sail plans work).
 */
export type PropulsionMode = "ion" | "ionSail";

export const MODE_LABEL: Record<PropulsionMode, string> = {
  ion: "Ion",
  ionSail: "Ion + sail",
};

/** Arrival = inside half the docking range with a relative speed the docking clamps can absorb. */
export const ARRIVE_DISTANCE = DOCK_RANGE / 2;
export const ARRIVE_SPEED = 100;

export type AutopilotPhase = "departure" | "coast" | "correction" | "braking";

export const PHASE_LABEL: Record<AutopilotPhase, string> = {
  departure: "Departure burn",
  coast: "Coast",
  correction: "Course correction",
  braking: "Braking / rendezvous",
};

export interface PhaseSpan {
  phase: AutopilotPhase;
  start: number;
  end: number;
}

export interface AutopilotRequest {
  spec: ShipSpec;
  /** Ship state at departure (time = departure time). */
  start: ShipState;
  target: Body;
  /** Planned arrival time (absolute). */
  arrival: number;
  mode: PropulsionMode;
}

export interface AutopilotResult {
  plan: FlightPlan;
  phases: PhaseSpan[];
  success: boolean;
  /** Time the arrival condition was met, or the end of the attempt. */
  endTime: number;
  missDistance: number;
  relativeSpeed: number;
  propellantUsed: number;
  minSunDistance: number;
  end: ShipState;
  /** Sampled trajectory of the simulated flight (usable as the ship's prediction). */
  trajectory: Prediction;
}

const COAST_STEP = 1 * DAY;
const BURN_STEP = 0.25 * DAY;
const COAST_THRESHOLD = 5; // m/s of velocity-to-be-gained tolerated while coasting
const CORRECTION_THRESHOLD = 25; // m/s that triggers a correction burn

/**
 * Closed-loop autopilot, simulated ahead of time.
 *
 * Transfer phase: Lambert guidance ("velocity to be gained", as in Apollo/Shuttle cross-product
 * steering). Each guidance step solves Lambert from the current position to the target's position at
 * the arrival time and thrusts along v_req − v. Re-solving every step absorbs finite-burn losses.
 * Terminal phase: energy-optimal ZEM/ZEV rendezvous guidance a = 6·ZEM/t_go² − 2·ZEV/t_go, with the
 * zero-effort miss and velocity computed by exact Kepler propagation; it starts when the remaining time
 * is about what braking needs.
 * Actuators: the sail is steered locally-optimally towards the wanted acceleration (it is free), the ion
 * drive supplies the remainder. The simulation emits a flight plan of short constant-command segments
 * that the ship then executes; the same code path drives the live ship, so it flies what was predicted.
 */
export function simulateAutopilot(req: AutopilotRequest): AutopilotResult {
  const { spec, target, mode } = req;
  let s: ShipState = { ...req.start, r: [...req.start.r], v: [...req.start.v] };
  const t0 = s.t;
  let T = req.arrival;
  const tof = Math.max(T - t0, DAY);
  const tLimit = T + Math.max(0.5 * tof, 30 * DAY);
  const refNormal = unit(cross(s.r, s.v));

  const segments: PlanSegment[] = [];
  const phases: PhaseSpan[] = [];
  let id = 1;
  let phase: "transfer" | "terminal" = "transfer";
  let minSun = norm(s.r);
  let success = false;
  let departed = false;
  let miss: number;
  let relSpeed: number;

  // Trajectory samples.
  const tt: number[] = [s.t];
  const pos: number[] = [...s.r];
  const vel: number[] = [...s.v];
  const mass: number[] = [s.mass];
  const kind: number[] = [0];
  let depletedAt: number | null = null;

  const pushPhase = (p: AutopilotPhase, a: number, b: number) => {
    const last = phases[phases.length - 1];
    if (last && last.phase === p && Math.abs(last.end - a) < 1) last.end = b;
    else phases.push({ phase: p, start: a, end: b });
  };

  for (let iter = 0; iter < 50_000 && s.t < tLimit; iter++) {
    const tgtNow = bodyState(target, s.t);
    const dr = sub(tgtNow.r, s.r);
    const dv = sub(tgtNow.v, s.v);
    miss = norm(dr);
    relSpeed = norm(dv);
    if (miss < ARRIVE_DISTANCE && relSpeed < ARRIVE_SPEED) {
      // Docking absorbs the last relative velocity with propellant; an empty tank cannot dock.
      success = s.mass - spec.dryMass >= propellantFor(spec, s.mass, relSpeed);
      break;
    }

    const propellant = s.mass - spec.dryMass;
    const aIon = propellant > 1e-6 ? spec.ion.thrust / s.mass : 0;
    const sailFace = mode === "ionSail" ? sailTowards(spec, s.r, s.r, s.v, s.mass).along : 0;
    const aBrake = aIon + 0.5 * sailFace;

    let want: Vec3 = [0, 0, 0];
    let dt = COAST_STEP;
    let label: AutopilotPhase = "coast";

    if (phase === "transfer") {
      const tgo = T - s.t;
      const tgtArr = bodyState(target, T);
      const lam = tgo > 0.5 * DAY ? solveLambert(s.r, tgtArr.r, tgo, SUN_GM, refNormal) : null;
      if (!lam) {
        phase = "terminal";
      } else {
        const vArrRel = norm(sub(tgtArr.v, lam.v2));
        const tBrake = aBrake > 0 ? (4.5 * vArrRel) / aBrake + DAY : Infinity;
        if (tgo <= tBrake) {
          phase = "terminal";
        } else {
          const vg = sub(lam.v1, s.v);
          const g = norm(vg);
          if (!departed && g <= COAST_THRESHOLD) departed = true;
          if (g > (departed ? CORRECTION_THRESHOLD : COAST_THRESHOLD)) {
            dt = BURN_STEP;
            want = [vg[0] / dt, vg[1] / dt, vg[2] / dt];
            label = departed ? "correction" : "departure";
          }
        }
      }
    }

    if (phase === "terminal") {
      label = "braking";
      // Remaining time: the planned arrival, but never less than what the current relative speed needs.
      const tgoMin = Math.max(0.25 * DAY, aBrake > 0 ? (2 * relSpeed) / aBrake : 0.25 * DAY);
      if (T - s.t < tgoMin) T = s.t + tgoMin;
      const tgo = T - s.t;
      const coastEnd = propagateKepler(s.r, s.v, tgo, SUN_GM);
      const tgtEnd = bodyState(target, T);
      const zem = sub(tgtEnd.r, coastEnd.r);
      const zev = sub(tgtEnd.v, coastEnd.v);
      want = [
        (6 * zem[0]) / (tgo * tgo) - (2 * zev[0]) / tgo,
        (6 * zem[1]) / (tgo * tgo) - (2 * zev[1]) / tgo,
        (6 * zem[2]) / (tgo * tgo) - (2 * zev[2]) / tgo,
      ];
      dt = Math.min(Math.max(tgo / 25, 900), BURN_STEP);
    }

    // Allocate the wanted acceleration to sail and ion drive.
    const wantMag = norm(want);
    const start = s.t;
    const end = Math.min(s.t + dt, tLimit);
    const mini: PlanSegment[] = [];
    let sailAcc: Vec3 = [0, 0, 0];
    if (wantMag > 1e-9 && mode === "ionSail") {
      const st = sailTowards(spec, want, s.r, s.v, s.mass);
      // Use the sail only where it helps substantially; it cannot be throttled except by feathering.
      if (st.along > 0 && st.along <= wantMag * 1.5) {
        sailAcc = st.accel;
        mini.push({ id: id++, kind: "sail", start, duration: end - start, sail: st.command });
      }
    }
    if (wantMag > 1e-9 && aIon > 0) {
      const rem = sub(want, sailAcc);
      const remMag = norm(rem);
      const throttle = Math.min(1, remMag / aIon);
      if (throttle > 0.02) {
        mini.push({
          id: id++,
          kind: "ion",
          start,
          duration: end - start,
          ion: ionTowards(rem, throttle, s.r, s.v),
        });
      }
    }
    if (mini.length === 0) label = phase === "terminal" ? "braking" : "coast";
    segments.push(...mini);
    pushPhase(label, start, end);

    s = propagateShip(spec, s, { segments: mini }, end, {
      onSample: (x, k) => {
        if (x.t <= tt[tt.length - 1]!) return;
        tt.push(x.t);
        pos.push(...x.r);
        vel.push(...x.v);
        mass.push(x.mass);
        kind.push(k);
        minSun = Math.min(minSun, norm(x.r));
      },
      onDepleted: (td) => (depletedAt ??= td),
    });
  }

  const tgtEnd = bodyState(target, s.t);
  miss = norm(sub(tgtEnd.r, s.r));
  relSpeed = norm(sub(tgtEnd.v, s.v));
  if (kind.length > 1) kind[0] = kind[1]!;
  return {
    plan: { segments: mergeSegments(segments) },
    phases,
    success,
    endTime: s.t,
    missDistance: miss,
    relativeSpeed: relSpeed,
    propellantUsed: req.start.mass - s.mass,
    minSunDistance: minSun,
    end: s,
    trajectory: {
      t: Float64Array.from(tt),
      pos: Float64Array.from(pos),
      vel: Float64Array.from(vel),
      mass: Float64Array.from(mass),
      kind: Uint8Array.from(kind),
      depletedAt,
      end: s,
    },
  };
}

/** Joins back-to-back segments with identical commands to keep plans compact. */
function mergeSegments(segs: PlanSegment[]): PlanSegment[] {
  const out: PlanSegment[] = [];
  const lastOf: Partial<Record<PlanSegment["kind"], PlanSegment>> = {};
  for (const s of segs) {
    const prev = lastOf[s.kind];
    if (prev && Math.abs(prev.start + prev.duration - s.start) < 1e-6 && sameCommand(prev, s)) {
      prev.duration += s.duration;
      continue;
    }
    const copy = { ...s } as PlanSegment;
    out.push(copy);
    lastOf[s.kind] = copy;
  }
  return out;
}

function sameCommand(a: PlanSegment, b: PlanSegment): boolean {
  return (
    JSON.stringify(a.kind === "ion" ? a.ion : a.sail) === JSON.stringify(b.kind === "ion" ? b.ion : b.sail)
  );
}
