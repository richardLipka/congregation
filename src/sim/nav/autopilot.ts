import { DAY, SUN_GM } from "../constants";
import type { FlightPlan, PlanSegment } from "../ship/plan";
import { propagateShip, type ShipState } from "../ship/propagate";
import type { Prediction } from "../ship/predict";
import { DOCK_RANGE, propellantFor, type ShipSpec } from "../ship/spec";
import { propagateKepler } from "../ship/universal";
import { cross, norm, sub, unit, type Vec3 } from "../ship/vec";
import { bodyState, type Body } from "./bodies";
import { solveLambert } from "./lambert";
import { ionTowards, matchSail, sailTowards } from "./steering";

/**
 * Propulsion used by the autopilot.
 * - sail: sail first. Rendezvous guidance runs the whole flight, so the wanted acceleration is gentle
 *   and spread out. The sail gives as much of it as it can (attitude and duty cycle chosen to come
 *   closest; a sail is throttled by turning it edge-on) and the ion drive only the rest, mostly what
 *   points sunward, where a sail cannot push. Slower routes, a fraction of the propellant.
 * - ionSail: impulsive-style transfer guidance with ion burns; the sail adds its push during them.
 * - ion: the ion drive alone.
 */
export type PropulsionMode = "sail" | "ionSail" | "ion";

export const MODE_LABEL: Record<PropulsionMode, string> = {
  sail: "Sail first",
  ionSail: "Ion + sail",
  ion: "Ion",
};

/** Arrival = inside half the docking range with a relative speed the docking clamps can absorb. */
export const ARRIVE_DISTANCE = DOCK_RANGE / 2;
export const ARRIVE_SPEED = 100;

/** What an intercept aims for: to come alongside (matching velocity) or to pass close at speed. */
export type InterceptGoal = "rendezvous" | "flyby";
/** A flyby counts as made if the closest approach is within this distance (m). */
export const FLYBY_RANGE = 2e7;

export type AutopilotPhase = "departure" | "sailing" | "coast" | "correction" | "braking";

export const PHASE_LABEL: Record<AutopilotPhase, string> = {
  departure: "Departure burn",
  sailing: "Sailing",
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
  /** Rendezvous (default) or flyby. */
  goal?: InterceptGoal;
  /** Flyby: the closest approach that counts as made (m). */
  flybyRange?: number;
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
  /** Velocity change delivered by the sail and by the ion drive over the flight (m/s, ∫|a|dt). */
  sailDv: number;
  ionDv: number;
  minSunDistance: number;
  end: ShipState;
  /** Flyby: the closest approach (time, distance, relative speed). */
  closest?: { t: number; distance: number; speed: number };
  /** Sampled trajectory of the simulated flight (usable as the ship's prediction). */
  trajectory: Prediction;
}

const COAST_STEP = 1 * DAY;
const BURN_STEP = 0.25 * DAY;
const COAST_THRESHOLD = 5; // m/s of velocity-to-be-gained tolerated while coasting
const CORRECTION_THRESHOLD = 25; // m/s that triggers a correction burn
/** Sail first: guidance step (s) and the ion shortfall (share of full thrust) worth firing for. */
const SAIL_STEP = 0.5 * DAY;
const SAIL_ION_MIN = 0.05;
/** Sail first: in the first part of the rendezvous the ion drive only fires for large shortfalls. */
const ION_LATE = 0.35;
const ION_LAZY = 0.4;
/** Sail first: the velocity to be gained is spread over this share of the remaining time (clamped). */
const SAIL_HORIZON = 0.3;
const SAIL_HORIZON_MAX = 60 * DAY;
const SAIL_DEADBAND = 2; // m/s left alone
/** Sail first: the rendezvous takes at least this share of the flight. */
const SAIL_BRAKE_SHARE = 0.5;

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
  let sailDv = 0;
  let brakeStart = t0;
  let ionDv = 0;
  let success = false;
  let departed = false;
  let miss: number;
  let relSpeed: number;
  const flyby = req.goal === "flyby";
  const flybyRange = req.flybyRange ?? FLYBY_RANGE;
  const closest = { t: s.t, distance: Infinity, speed: 0 };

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
    if (flyby) {
      if (miss < closest.distance) Object.assign(closest, { t: s.t, distance: miss, speed: relSpeed });
      // Past the planned time and drawing away: the pass is over.
      if (s.t > T && (miss > 1.5 * closest.distance || s.t > T + 3 * DAY)) {
        success = closest.distance <= flybyRange;
        break;
      }
    } else if (miss < ARRIVE_DISTANCE && relSpeed < ARRIVE_SPEED) {
      // Docking absorbs the last relative velocity with propellant; an empty tank cannot dock.
      success = s.mass - spec.dryMass >= propellantFor(spec, s.mass, relSpeed);
      break;
    }

    const propellant = s.mass - spec.dryMass;
    const aIon = propellant > 1e-6 ? spec.ion.thrust / s.mass : 0;
    const sailFace = mode !== "ion" ? sailTowards(spec, s.r, s.r, s.v, s.mass).along : 0;
    const aBrake = aIon + 0.5 * sailFace;

    let want: Vec3 = [0, 0, 0];
    let dt = COAST_STEP;
    let label: AutopilotPhase = "coast";

    if (phase === "transfer") {
      const tgo = T - s.t;
      const tgtArr = bodyState(target, T);
      const lam = tgo > 0.5 * DAY ? solveLambert(s.r, tgtArr.r, tgo, SUN_GM, refNormal) : null;
      if (flyby && !lam) {
        // The last hours: coast through the pass, sampled finely enough to find the closest approach.
        label = "coast";
        dt = Math.max(300, Math.min(COAST_STEP, Math.abs(tgo) / 8));
      } else if (!lam) {
        phase = "terminal";
        brakeStart = s.t;
      } else {
        const vArrRel = norm(sub(tgtArr.v, lam.v2));
        // Sail first brakes earlier and more gently, so that the sail can take much of the braking.
        const tBrake = flyby
          ? -Infinity
          : aBrake > 0
            ? mode === "sail"
              ? Math.max((4.5 * vArrRel) / aBrake + DAY, SAIL_BRAKE_SHARE * tof)
              : (4.5 * vArrRel) / aBrake + DAY
            : Infinity;
        if (tgo <= tBrake) {
          phase = "terminal";
          brakeStart = s.t;
        } else if (mode === "sail") {
          // Sail first: trim towards the Lambert velocity all the way, the change spread over a horizon
          // so that the sail can give most of it; the ion drive tops up only a real shortfall.
          const vg = sub(lam.v1, s.v);
          const g = norm(vg);
          departed = true;
          label = "sailing";
          if (g > SAIL_DEADBAND) {
            const H = Math.min(Math.max(SAIL_HORIZON * tgo, 2 * DAY), SAIL_HORIZON_MAX);
            want = [vg[0] / H, vg[1] / H, vg[2] / H];
            dt = Math.min(SAIL_STEP, Math.max(0.1 * H, 900));
          }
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
    if (wantMag > 1e-9 && mode === "sail") {
      // Sail first: full sail for the share of the step that gives the wanted push along `want`, then
      // feathered (a sail is throttled by turning it edge-on).
      const m = matchSail(spec, want, s.r, s.v, s.mass);
      if (m.duty > 0.01) {
        sailAcc = [m.duty * m.accel[0], m.duty * m.accel[1], m.duty * m.accel[2]];
        sailDv += norm(sailAcc) * (end - start);
        mini.push({ id: id++, kind: "sail", start, duration: m.duty * (end - start), sail: m.command });
      }
    }
    if (wantMag > 1e-9 && mode === "ionSail") {
      const st = sailTowards(spec, want, s.r, s.v, s.mass);
      // Use the sail only where it helps substantially; it cannot be throttled except by feathering.
      if (st.along > 0 && st.along <= wantMag * 1.5) {
        sailAcc = st.accel;
        sailDv += norm(sailAcc) * (end - start);
        mini.push({ id: id++, kind: "sail", start, duration: end - start, sail: st.command });
      }
    }
    if (wantMag > 1e-9 && aIon > 0) {
      const rem = sub(want, sailAcc);
      const remMag = norm(rem);
      const throttle = Math.min(1, remMag / aIon);
      // Sail first, early in the rendezvous: the ion drive waits unless the shortfall is large, since
      // the direction the sail cannot push (sunward) turns as the ship moves and the sail may give it later.
      const lazy =
        mode === "sail" && phase === "terminal" && T - s.t > ION_LATE * Math.max(T - brakeStart, DAY);
      const minThrottle = mode === "sail" ? (lazy ? ION_LAZY : SAIL_ION_MIN) : 0.02;
      if (throttle > minThrottle) {
        mini.push({
          id: id++,
          kind: "ion",
          start,
          duration: end - start,
          ion: ionTowards(rem, throttle, s.r, s.v),
        });
        ionDv += throttle * aIon * (end - start);
      }
    }
    if (mini.length === 0) label = label === "braking" ? "braking" : "coast";
    else if (label === "sailing" && mini.some((m) => m.kind === "ion")) label = "correction";
    segments.push(...mini);
    pushPhase(label, start, end);
    s = advance(s, mini, end);
  }

  function advance(from: ShipState, mini: PlanSegment[], end: number): ShipState {
    return propagateShip(spec, from, { segments: mini }, end, {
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
  if (flyby) {
    miss = closest.distance;
    relSpeed = closest.speed;
  }
  if (kind.length > 1) kind[0] = kind[1]!;
  return {
    plan: { segments: mergeSegments(segments) },
    phases,
    success,
    endTime: s.t,
    missDistance: miss,
    relativeSpeed: relSpeed,
    propellantUsed: req.start.mass - s.mass,
    sailDv,
    ionDv,
    minSunDistance: minSun,
    ...(flyby ? { closest: { ...closest } } : {}),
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
