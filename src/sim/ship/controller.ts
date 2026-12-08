import { DAY } from "../constants";
import type { Ephemeris } from "../ephemeris";
import { planEnd, prunePlan, type FlightPlan } from "./plan";
import { closestApproach, predict, type Approach, type Prediction } from "./predict";
import { propagateShip, type ShipState } from "./propagate";
import { propellantFor, type ShipSpec } from "./spec";

/** Within this distance of a habitat the ship may dock by matching velocity (paid in propellant). */
export const DOCK_RANGE = 1e8;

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
  /** Increments on every change the UI should re-render for. */
  version = 0;
  private nextSegmentId = 1;

  constructor(
    readonly spec: ShipSpec,
    private readonly eph: Ephemeris,
    dockedAt: number,
    t: number,
  ) {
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
    const before = this.propellant;
    this.state = propagateShip(this.spec, this.state, this.plan, t);
    if (before > 0 && this.propellant <= 1e-6) {
      this.depleted = true;
      this.version++;
    }
  }

  setPlan(plan: FlightPlan): void {
    this.plan = prunePlan(plan, this.state.t);
    this.repredict();
  }

  setTarget(id: number | null): void {
    this.target = id;
    this.updateApproach();
    this.version++;
  }

  /** Recompute the predicted trajectory from the current state. */
  repredict(): void {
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
    return { ok: true, distance, deltaV, propellant };
  }

  /** Match velocity with a habitat in range and dock; clears the plan. */
  dock(id: number): DockCheck {
    const check = this.checkDock(id);
    if (!check.ok) return check;
    this.dockedAt = id;
    this.state = this.habitatState(id, this.state.t, this.state.mass - check.propellant);
    this.plan = { segments: [] };
    if (this.target === id) this.target = null;
    this.repredict();
    return check;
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
