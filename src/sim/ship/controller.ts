import { DAY } from "../constants";
import type { Ephemeris } from "../ephemeris";
import { planEnd, prunePlan, type FlightPlan } from "./plan";
import { closestApproach, predict, type Approach, type Prediction } from "./predict";
import { propagateShip, type ShipState } from "./propagate";
import { DOCK_RANGE, propellantFor, type ShipSpec } from "./spec";
import type { PhaseSpan, PropulsionMode } from "../nav/autopilot";
import { bodyState, type Body } from "../nav/bodies";
import type { RouteOption } from "../nav/porkchop";
import { predictedStateAt } from "./predict";

export { DOCK_RANGE };

const fmtKm = (m: number) => `${Math.round(m / 1000).toLocaleString("en")} km`;

/** What the ship does with another sunjammer: come alongside, pass it close, or follow at a distance. */
export type ContactGoal = "rendezvous" | "flyby" | "shadow";

/** Another sunjammer as a target: its voyage (a Body) and where it is bound. */
export interface ContactTarget {
  /** Contact key (merchant id and departure day) and merchant id. */
  key: string;
  id: number;
  name: string;
  body: Body;
  /** Destination habitat and arrival time there. */
  to: number;
  arrive: number;
}

/** Distance kept when alongside, and the default distance when shadowing (m). */
export const ALONGSIDE = 2e3;
export const SHADOW_DISTANCE = 3e7;

/** Keeping station with another ship. */
export interface Formation {
  contact: ContactTarget;
  goal: "rendezvous" | "shadow";
  distance: number;
  since: number;
}

/** An engaged autopilot route. */
export interface AutopilotState {
  /** Habitat to dock at (−1: the route is an intercept of `contact`). */
  target: number;
  contact?: ContactTarget;
  goal?: ContactGoal;
  mode: PropulsionMode;
  departure: number;
  arrival: number;
  phases: PhaseSpan[];
  expected: { success: boolean; missDistance: number; relativeSpeed: number; propellantUsed: number };
}

export interface ShipEvent {
  t: number;
  text: string;
  kind: "info" | "arrival" | "warning";
  /** Habitat the event refers to (the UI shows its name). */
  habitat?: number;
}
export interface DockCheck {
  ok: boolean;
  distance: number;
  deltaV: number;
  propellant: number;
  reason?: string;
}

/**
 * The player's ship: live state, flight plan, docking and the predicted trajectory.
 * Pure simulation (no rendering); the UI calls advance() each frame and reads prediction/approach.
 */
export class ShipController {
  state: ShipState;
  plan: FlightPlan = { segments: [] };
  dockedAt: number | null;
  target: number | null = null;
  prediction: Prediction | null = null;
  approach: Approach | null = null;
  /** Extra coasting time predicted after the last plan segment. */
  coastHorizon = 365 * DAY;
  depleted = false;
  autopilot: AutopilotState | null = null;
  /**
   * A voyage with refuelling stops: the habitats still to reach after the current target, in order.
   * On docking at the target the ship refuels and the next stop becomes the target.
   */
  voyage: number[] = [];
  events: ShipEvent[] = [];
  /** Total events ever logged (the list itself keeps only the latest 50). */
  eventCount = 0;
  /** Increments on every change the UI should re-render for. */
  version = 0;
  private nextSegmentId = 1;
  /**
   * Optional port authority: returns a reason when the habitat refuses the ship (reputation), and is
   * told about every docking. Set by the game once the society exists.
   */
  dockGuard: ((id: number, t: number) => string | null) | null = null;
  /** Another sunjammer chosen as the target (exclusive with `target`). */
  contact: ContactTarget | null = null;
  /** Station kept with another ship after a rendezvous or while shadowing it. */
  formation: Formation | null = null;
  /** Told when an intercept is made: alongside, shadowing, or passed (closest distance). */
  onIntercept: ((c: ContactTarget, goal: ContactGoal, distance: number) => void) | null = null;
  onDocked: ((id: number, t: number) => void) | null = null;

  /**
   * The ship as built. `spec` is the ship as its crew works it: too few or unskilled sail hands trim the
   * sail less well (lower efficiency) and too few engineers hold the drive below full thrust.
   */
  built: ShipSpec;
  /** How well the crew works the sail and the drive (shares of the built figures). */
  crewing = { sail: 1, ion: 1 };

  constructor(
    public spec: ShipSpec,
    private readonly eph: Ephemeris,
    dockedAt: number,
    t: number,
  ) {
    this.built = spec;
    this.dockedAt = dockedAt;
    this.state = this.habitatState(dockedAt, t, spec.dryMass + spec.propellantCapacity);
    this.repredict();
  }

  get propellant(): number {
    return this.state.mass - this.spec.dryMass;
  }

  newSegmentId(): number {
    return this.nextSegmentId++;
  }

  /** Advance the live ship to time t (never backwards). */
  advance(t: number): void {
    if (t <= this.state.t) return;
    if (this.dockedAt !== null) {
      const departure = this.departureTime();
      if (departure === null || departure > t) {
        this.state = this.habitatState(this.dockedAt, t, this.state.mass);
        return;
      }
      // Undock automatically when the first segment starts.
      this.state = this.habitatState(this.dockedAt, departure, this.state.mass);
      this.dockedAt = null;
      this.version++;
    }
    if (this.formation) {
      const f = this.formation;
      if (t < f.contact.arrive) {
        this.state = this.formationState(f, t);
        return;
      }
      // The other ship reaches port: come in with it, or (shadowing) drift on.
      this.state = this.formationState(f, f.contact.arrive);
      this.formation = null;
      if (f.goal === "rendezvous" && this.checkDock(f.contact.to).ok) {
        this.log(`Came into port with the ${f.contact.name} at`, "arrival", f.contact.to);
        this.dock(f.contact.to);
        this.state = this.habitatState(f.contact.to, t, this.state.mass);
        return;
      }
      this.log(`The ${f.contact.name} has made port; station kept no longer near`, "info", f.contact.to);
      this.repredict();
    }
    const before = this.propellant;
    // The autopilot ends with docking at the end of its plan.
    const ap = this.autopilot;
    const apEnd = ap ? planEnd(this.plan) : Infinity;
    if (ap && t >= apEnd) {
      this.state = propagateShip(this.spec, this.state, this.plan, Math.max(apEnd, this.state.t));
      this.finishAutopilot(ap);
      if (this.dockedAt !== null) {
        this.state = this.habitatState(this.dockedAt, t, this.state.mass);
        return;
      }
      // Alongside or shadowing from the end of the route: keep station for the rest of this step.
      if (this.formation) {
        this.advance(t);
        return;
      }
    }
    this.state = propagateShip(this.spec, this.state, this.plan, t);
    if (before > 0 && this.propellant <= 1e-6) {
      this.depleted = true;
      this.log("Propellant exhausted", "warning");
    }
  }

  private finishAutopilot(ap: AutopilotState): void {
    this.autopilot = null;
    if (ap.contact) {
      this.finishIntercept(ap.contact, ap.goal ?? "rendezvous");
      return;
    }
    const check = this.checkDock(ap.target);
    if (check.ok) {
      this.log("Arrived and docked at", "arrival", ap.target);
      this.dock(ap.target);
    } else {
      this.log(
        `Autopilot finished ${(check.distance / 1e3).toFixed(0)} km (${check.reason ?? ""}) from`,
        "warning",
        ap.target,
      );
      this.version++;
    }
  }

  /** An intercept's plan has run out: alongside, shadowing, or the pass is over. */
  private finishIntercept(c: ContactTarget, goal: ContactGoal): void {
    // The route is flown: its segments are spent.
    this.plan = { segments: [] };
    const o = bodyState(c.body, this.state.t);
    const s = this.state;
    const distance = Math.hypot(s.r[0] - o.r[0], s.r[1] - o.r[1], s.r[2] - o.r[2]);
    const speed = Math.hypot(s.v[0] - o.v[0], s.v[1] - o.v[1], s.v[2] - o.v[2]);
    if (goal === "flyby") {
      const pass = this.lastPass ?? { distance, speed };
      this.log(
        `Passed the ${c.name} at ${fmtKm(pass.distance)}, ${(pass.speed / 1000).toFixed(1)} km/s`,
        "arrival",
      );
      this.onIntercept?.(c, goal, pass.distance);
      this.repredict();
      return;
    }
    if (distance < 2 * DOCK_RANGE && speed < 500 && this.state.t < c.arrive) {
      const kept = goal === "shadow" ? Math.max(distance, this.shadowDistance) : ALONGSIDE;
      this.formation = { contact: c, goal, distance: kept, since: this.state.t };
      this.prediction = null;
      this.approach = null;
      this.log(
        goal === "shadow" ? `Shadowing the ${c.name} at ${fmtKm(kept)}` : `Alongside the ${c.name}`,
        "arrival",
      );
      this.onIntercept?.(c, goal, kept);
      this.version++;
      return;
    }
    this.log(`Missed the ${c.name}: ${fmtKm(distance)} away at ${speed.toFixed(0)} m/s`, "warning");
    this.repredict();
  }

  /** A line in the ship's log (for what the game around the ship learns). */
  note(text: string, kind: ShipEvent["kind"] = "info"): void {
    this.log(text, kind);
  }

  /** Distance kept when shadowing (m). */
  shadowDistance = SHADOW_DISTANCE;
  /** The closest approach of the last flyby route engaged. */
  private lastPass: { distance: number; speed: number } | null = null;

  /** Where the ship is while keeping station: behind the other ship along its track. */
  private formationState(f: Formation, t: number): ShipState {
    const o = bodyState(f.contact.body, t);
    const vn = Math.hypot(o.v[0], o.v[1], o.v[2]) || 1;
    const k = f.distance / vn;
    return {
      t,
      r: [o.r[0] - o.v[0] * k, o.r[1] - o.v[1] * k, o.r[2] - o.v[2] * k],
      v: [...o.v],
      mass: this.state.mass,
    };
  }

  /** Stop keeping station: the ship coasts on from where it is. */
  breakOff(): void {
    const f = this.formation;
    if (!f) return;
    this.formation = null;
    this.log(`Broke off from the ${f.contact.name}`, "info");
    this.repredict();
  }

  /** Choose another sunjammer as the target (null: none). */
  setContact(c: ContactTarget | null): void {
    if (this.autopilot && this.autopilot.contact?.key !== c?.key) this.disengage();
    this.contact = c;
    if (c) {
      this.target = null;
      this.voyage = [];
    }
    this.updateApproach();
    this.version++;
  }

  private log(text: string, kind: ShipEvent["kind"], habitat?: number): void {
    this.events.push({ t: this.state.t, text, kind, habitat });
    this.eventCount++;
    if (this.events.length > 50) this.events.shift();
    this.version++;
  }

  /** Manual plan edits take the ship off autopilot. */
  setPlan(plan: FlightPlan): void {
    this.autopilot = null;
    this.formation = null;
    this.plan = prunePlan(plan, this.state.t);
    this.repredict();
  }

  setTarget(id: number | null): void {
    if (this.autopilot && id !== this.autopilot.target) this.disengage();
    // Picking another target abandons a voyage.
    if (id !== this.target) this.voyage = [];
    this.target = id;
    if (id !== null) this.contact = null;
    this.updateApproach();
    this.version++;
  }

  /** Fly a route computed by the navigation computer. Replaces the current plan. */
  engage(route: RouteOption, target: number): void {
    this.engageRoute(route, target, null, undefined);
  }

  /** Fly an intercept of another sunjammer computed by the navigation computer. */
  engageIntercept(route: RouteOption, contact: ContactTarget, goal: ContactGoal): void {
    this.engageRoute(route, -1, contact, goal);
  }

  private engageRoute(
    route: RouteOption,
    target: number,
    contact: ContactTarget | null,
    goal: ContactGoal | undefined,
  ): void {
    const r = route.result;
    this.formation = null;
    this.plan = { segments: r.plan.segments.map((s) => ({ ...s, id: this.newSegmentId() })) };
    if (contact) {
      this.contact = contact;
      this.target = null;
      this.lastPass = r.closest ? { distance: r.closest.distance, speed: r.closest.speed } : null;
    } else this.target = target;
    this.autopilot = {
      target,
      ...(contact ? { contact, goal } : {}),
      mode: route.mode,
      departure: route.departure,
      arrival: r.endTime,
      phases: r.phases,
      expected: {
        success: r.success,
        missDistance: r.missDistance,
        relativeSpeed: r.relativeSpeed,
        propellantUsed: r.propellantUsed,
      },
    };
    // The simulated flight is the prediction: same equations, same commands.
    this.prediction = r.trajectory;
    this.updateApproach();
    this.log(
      `Autopilot engaged: departure in ${((route.departure - this.state.t) / DAY).toFixed(1)} d`,
      "info",
    );
  }

  disengage(): void {
    if (!this.autopilot) return;
    this.autopilot = null;
    this.plan = { segments: [] };
    this.log("Autopilot disengaged", "info");
    this.repredict();
  }

  /** Distance between the live ship and where the prediction says it should be (m). */
  deviation(): number | null {
    const p = this.prediction;
    if (!p || this.dockedAt !== null || this.state.t < p.t[0]! || this.state.t > p.t[p.t.length - 1]!)
      return null;
    const s = predictedStateAt(p, this.state.t);
    const r = this.state.r;
    return Math.hypot(r[0] - s.r[0], r[1] - s.r[1], r[2] - s.r[2]);
  }

  /** Recompute the predicted trajectory from the current state. */
  repredict(): void {
    // Keeping station: the ship goes where the other ship goes, no prediction of its own.
    if (this.formation) {
      this.prediction = null;
      this.approach = null;
      this.version++;
      return;
    }
    if (this.autopilot) {
      this.updateApproach();
      this.version++;
      return;
    }
    const start =
      this.dockedAt !== null
        ? this.habitatState(this.dockedAt, this.departureTime() ?? this.state.t, this.state.mass)
        : this.state;
    const end = Math.max(planEnd(this.plan), start.t) + this.coastHorizon;
    this.prediction = predict(this.spec, start, this.plan, end);
    this.updateApproach();
    this.version++;
  }

  checkDock(id: number): DockCheck {
    const h = this.eph.stateAt(id, this.state.t);
    const s = this.state;
    const distance = Math.hypot(s.r[0] - h.x, s.r[1] - h.y, s.r[2] - h.z);
    const deltaV = Math.hypot(s.v[0] - h.vx, s.v[1] - h.vy, s.v[2] - h.vz);
    const propellant = propellantFor(this.spec, s.mass, deltaV);
    if (this.dockedAt !== null) return { ok: false, distance, deltaV, propellant, reason: "already docked" };
    if (distance > DOCK_RANGE) return { ok: false, distance, deltaV, propellant, reason: "out of range" };
    if (propellant > this.propellant)
      return { ok: false, distance, deltaV, propellant, reason: "not enough propellant" };
    const refused = this.dockGuard?.(id, s.t) ?? null;
    if (refused) return { ok: false, distance, deltaV, propellant, reason: refused };
    return { ok: true, distance, deltaV, propellant };
  }

  /** Match velocity with a habitat in range and dock; clears the plan. */
  dock(id: number): DockCheck {
    const check = this.checkDock(id);
    if (!check.ok) return check;
    this.dockedAt = id;
    this.state = this.habitatState(id, this.state.t, this.state.mass - check.propellant);
    this.plan = { segments: [] };
    this.autopilot = null;
    if (this.target === id) this.target = null;
    this.repredict();
    this.onDocked?.(id, this.state.t);
    this.continueVoyage();
    return check;
  }

  /** Plan a voyage through refuelling stops: the first stop becomes the target. */
  setVoyage(stops: number[]): void {
    if (stops.length === 0) return;
    this.setTarget(stops[0]!);
    this.voyage = stops.slice(1);
    this.version++;
  }

  private continueVoyage(): void {
    if (this.voyage.length === 0) return;
    this.refuel();
    const next = this.voyage.shift()!;
    this.target = next;
    this.updateApproach();
    this.log(`Refuelled for the next leg of the voyage (${this.voyage.length + 1} to go):`, "arrival", next);
  }

  /**
   * Rebuild the ship to another design while docked (free until the economy exists). Propellant on
   * board is kept up to the new tanks' capacity; any plan or autopilot is dropped.
   */
  refit(spec: ShipSpec): boolean {
    if (this.dockedAt === null) return false;
    const propellant = Math.min(this.propellant, spec.propellantCapacity);
    this.built = spec;
    this.spec = crewed(spec, this.crewing);
    this.plan = { segments: [] };
    this.autopilot = null;
    this.state = { ...this.state, mass: spec.dryMass + propellant };
    this.depleted = propellant <= 0;
    this.log(`Refitted as the ${spec.name} at`, "info", this.dockedAt);
    this.repredict();
    return true;
  }

  /** The crew changed: the ship sails and drives as well as its hands can work it. */
  setCrewing(sail: number, ion: number): void {
    if (Math.abs(sail - this.crewing.sail) < 1e-9 && Math.abs(ion - this.crewing.ion) < 1e-9) return;
    this.crewing = { sail, ion };
    this.spec = crewed(this.built, this.crewing);
    this.version++;
    this.repredict();
  }

  /** Placeholder until the economy exists (Phase 4): refuel for free while docked. */
  refuel(): void {
    if (this.dockedAt === null) return;
    this.state = { ...this.state, mass: this.spec.dryMass + this.spec.propellantCapacity };
    this.depleted = false;
    this.repredict();
  }

  private departureTime(): number | null {
    if (this.plan.segments.length === 0) return null;
    return Math.max(Math.min(...this.plan.segments.map((s) => s.start)), this.state.t);
  }

  private updateApproach(): void {
    const c = this.contact;
    if (c && this.prediction) {
      this.approach = closestApproach(
        this.prediction,
        (t) => {
          const o = bodyState(c.body, t);
          return { x: o.r[0], y: o.r[1], z: o.r[2], vx: o.v[0], vy: o.v[1], vz: o.v[2] };
        },
        this.state.t,
      );
      return;
    }
    if (this.target === null || !this.prediction) {
      this.approach = null;
      return;
    }
    const id = this.target;
    this.approach = closestApproach(this.prediction, (t) => this.eph.stateAt(id, t), this.state.t);
  }

  /** Recompute the closest approach for the part of the prediction still ahead (cheap). */
  refreshApproach(): void {
    this.updateApproach();
  }

  private habitatState(id: number, t: number, mass: number): ShipState {
    const h = this.eph.stateAt(id, t);
    return { t, r: [h.x, h.y, h.z], v: [h.vx, h.vy, h.vz], mass };
  }
}

/** A spec as a crew works it: sail efficiency and ion thrust scaled (the exhaust speed stays). */
export function crewed(spec: ShipSpec, c: { sail: number; ion: number }): ShipSpec {
  if (c.sail === 1 && c.ion === 1) return spec;
  return {
    ...spec,
    sail: { ...spec.sail, efficiency: spec.sail.efficiency * c.sail },
    ion: { ...spec.ion, thrust: spec.ion.thrust * c.ion },
  };
}
