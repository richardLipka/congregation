import { SUN_GM } from "../constants";
import { shipDerivative } from "./dynamics";
import { integrate } from "./integrator";
import { boundariesBetween, controlAt, type Control, type FlightPlan } from "./plan";
import { exhaustVelocity, type ShipSpec } from "./spec";
import { propagateKepler } from "./universal";
import type { Vec3 } from "./vec";

export interface ShipState {
  t: number;
  r: Vec3;
  v: Vec3;
  /** Total mass (dry + propellant), kg. */
  mass: number;
}

/** Thrust mode of an arc, used for colouring the trajectory. */
export const ArcKind = { Coast: 0, Sail: 1, Ion: 2, IonSail: 3 } as const;
export type ArcKind = (typeof ArcKind)[keyof typeof ArcKind];

export const arcKind = (c: Control): ArcKind =>
  c.ion && c.sail ? ArcKind.IonSail : c.ion ? ArcKind.Ion : c.sail ? ArcKind.Sail : ArcKind.Coast;

export interface PropagateOptions {
  /** Called with intermediate states (for drawing / analysis). Sample spacing is about `sampleFraction` of an orbit. */
  onSample?: (s: ShipState, kind: ArcKind) => void;
  /** Fraction of the local orbital period between samples (default 1/240). */
  sampleFraction?: number;
  /** Called when the propellant runs out. */
  onDepleted?: (t: number) => void;
}

const ATOL = [10, 10, 10, 1e-6, 1e-6, 1e-6, 1e-3];
const RTOL = 1e-10;

const localPeriod = (r: Vec3): number => {
  const rn = Math.hypot(r[0], r[1], r[2]);
  return 2 * Math.PI * Math.sqrt((rn * rn * rn) / SUN_GM);
};

/**
 * Propagates a ship from `state` to time t1 following the flight plan.
 * Arcs are split at every plan boundary and at propellant depletion; coasting arcs use exact
 * universal-variable Kepler propagation, powered arcs use adaptive Dormand–Prince integration.
 */
export function propagateShip(
  spec: ShipSpec,
  state: ShipState,
  plan: FlightPlan,
  t1: number,
  opts: PropagateOptions = {},
): ShipState {
  let s: ShipState = { t: state.t, r: [...state.r], v: [...state.v], mass: state.mass };
  if (t1 <= s.t) return s;
  const frac = opts.sampleFraction ?? 1 / 240;
  const edges = [...boundariesBetween(plan, s.t, t1), t1];
  let a = s.t;
  for (const b of edges) {
    while (a < b) {
      let control = controlAt(plan, a);
      const propellant = s.mass - spec.dryMass;
      if (control.ion && propellant <= 1e-6) control = { ...control, ion: null };
      let arcEnd = b;
      let depletes = false;
      if (control.ion) {
        const mdot = (spec.ion.thrust * control.ion.throttle) / exhaustVelocity(spec.ion);
        const tDeplete = a + propellant / mdot;
        if (tDeplete < arcEnd) {
          arcEnd = tDeplete;
          depletes = true;
        }
      }
      const kind = arcKind(control);
      s =
        kind === ArcKind.Coast
          ? coast(s, arcEnd, frac, opts)
          : powered(spec, control, s, arcEnd, frac, kind, opts);
      if (depletes) {
        s.mass = spec.dryMass;
        opts.onDepleted?.(arcEnd);
      }
      a = arcEnd;
    }
  }
  return s;
}

function coast(s: ShipState, t1: number, frac: number, opts: PropagateOptions): ShipState {
  const total = t1 - s.t;
  if (opts.onSample) {
    const step = Math.max(localPeriod(s.r) * frac, 60);
    const n = Math.min(Math.ceil(total / step), 20_000);
    for (let i = 1; i < n; i++) {
      const dt = (total * i) / n;
      const { r, v } = propagateKepler(s.r, s.v, dt, SUN_GM);
      opts.onSample({ t: s.t + dt, r, v, mass: s.mass }, ArcKind.Coast);
    }
  }
  const { r, v } = propagateKepler(s.r, s.v, total, SUN_GM);
  const out = { t: t1, r, v, mass: s.mass };
  opts.onSample?.(out, ArcKind.Coast);
  return out;
}

function powered(
  spec: ShipSpec,
  control: Control,
  s: ShipState,
  t1: number,
  frac: number,
  kind: ArcKind,
  opts: PropagateOptions,
): ShipState {
  const hMax = Math.max(localPeriod(s.r) * frac, 60);
  const y0 = [...s.r, ...s.v, s.mass];
  const res = integrate(shipDerivative(spec, control), s.t, y0, t1, {
    rtol: RTOL,
    atol: ATOL,
    h0: Math.min(3600, hMax),
    hMax,
    onStep: opts.onSample
      ? (t, y) => opts.onSample!({ t, r: [y[0]!, y[1]!, y[2]!], v: [y[3]!, y[4]!, y[5]!], mass: y[6]! }, kind)
      : undefined,
  });
  const y = res.y;
  return { t: t1, r: [y[0]!, y[1]!, y[2]!], v: [y[3]!, y[4]!, y[5]!], mass: y[6]! };
}
