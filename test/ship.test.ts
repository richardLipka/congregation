import { describe, expect, it } from "vitest";
import { AU, DAY, DEG, SUN_GM } from "../src/sim/constants";
import { Ephemeris } from "../src/sim/ephemeris";
import { generateWorld } from "../src/sim/generator";
import { stateAt, type OrbitalElements } from "../src/sim/kepler";
import { ShipController, DOCK_RANGE } from "../src/sim/ship/controller";
import { sailForce } from "../src/sim/ship/dynamics";
import { SAIL_OPTIMAL_CONE, type FlightPlan } from "../src/sim/ship/plan";
import { closestApproach, predict, predictedStateAt } from "../src/sim/ship/predict";
import { propagateShip, type ShipState } from "../src/sim/ship/propagate";
import {
  STARTER_SHIP,
  characteristicAcceleration,
  deltaVRemaining,
  exhaustVelocity,
  massFlow,
} from "../src/sim/ship/spec";
import { propagateKepler } from "../src/sim/ship/universal";
import { dot, norm, type Vec3 } from "../src/sim/ship/vec";

const spec = STARTER_SHIP;
const fullMass = spec.dryMass + spec.propellantCapacity;

function circularState(a: number, t = 0): ShipState {
  const v = Math.sqrt(SUN_GM / a);
  return { t, r: [a, 0, 0], v: [0, v, 0], mass: fullMass };
}

const semiMajor = (s: ShipState) => {
  const r = norm(s.r);
  const v2 = dot(s.v, s.v);
  return 1 / (2 / r - v2 / SUN_GM);
};

describe("universal-variable Kepler propagation", () => {
  const el: OrbitalElements = { a: 2.1 * AU, e: 0.4, i: 20 * DEG, raan: 0.3, argp: 1.2, m0: 0.7 };
  it("matches the element-based solution for elliptic orbits, including many periods", () => {
    const s0 = stateAt(el, SUN_GM, 0);
    for (const dt of [1e5, 3e6, 7.7e7, 1.3e9]) {
      const { r } = propagateKepler([s0.x, s0.y, s0.z], [s0.vx, s0.vy, s0.vz], dt, SUN_GM);
      const ref = stateAt(el, SUN_GM, dt);
      expect(Math.hypot(r[0] - ref.x, r[1] - ref.y, r[2] - ref.z)).toBeLessThan(50); // metres
    }
  });

  it("conserves energy on a hyperbolic escape", () => {
    const r0: Vec3 = [AU, 0, 0];
    const v0: Vec3 = [0, 50_000, 3_000];
    const e0 = dot(v0, v0) / 2 - SUN_GM / norm(r0);
    const { r, v } = propagateKepler(r0, v0, 400 * DAY, SUN_GM);
    const e1 = dot(v, v) / 2 - SUN_GM / norm(r);
    expect(e1 / e0).toBeCloseTo(1, 9);
  });
});

describe("ship propagation", () => {
  it("coasting matches exact Kepler propagation", () => {
    const s0 = circularState(1.3 * AU);
    s0.v = [1000, s0.v[1] + 2000, 500];
    const s1 = propagateShip(spec, s0, { segments: [] }, 500 * DAY);
    const ref = propagateKepler(s0.r, s0.v, 500 * DAY, SUN_GM);
    expect(norm([s1.r[0] - ref.r[0], s1.r[1] - ref.r[1], s1.r[2] - ref.r[2]])).toBeLessThan(1e-3);
    expect(s1.mass).toBe(fullMass);
  });

  it("a prograde ion burn obeys Tsiolkovsky: propellant used and Δv", () => {
    const s0 = circularState(AU);
    const burn = 5 * DAY;
    const plan: FlightPlan = {
      segments: [
        {
          id: 1,
          kind: "ion",
          start: 0,
          duration: burn,
          ion: { throttle: 1, direction: { kind: "prograde" } },
        },
      ],
    };
    const s1 = propagateShip(spec, s0, plan, burn);
    expect(fullMass - s1.mass).toBeCloseTo(massFlow(spec.ion) * burn, 3);
    // Energy gained ≈ that of an ideal prograde Δv: compare vis-viva specific energy change with ∫v·a dt bounds.
    const dv = exhaustVelocity(spec.ion) * Math.log(fullMass / s1.mass);
    expect(semiMajor(s1)).toBeGreaterThan(AU);
    const vCirc = Math.sqrt(SUN_GM / AU);
    const dE = dot(s1.v, s1.v) / 2 - SUN_GM / norm(s1.r) - (vCirc ** 2 / 2 - SUN_GM / AU);
    expect(dE).toBeGreaterThan(0.9 * vCirc * dv * 0.9);
    expect(dE).toBeLessThan(1.1 * vCirc * dv * 1.1);
  });

  it("splits the burn at propellant depletion and then coasts", () => {
    const s0 = { ...circularState(AU), mass: spec.dryMass + 1000 };
    const tBurnOut = 1000 / massFlow(spec.ion);
    const plan: FlightPlan = {
      segments: [
        {
          id: 1,
          kind: "ion",
          start: 0,
          duration: 30 * DAY,
          ion: { throttle: 1, direction: { kind: "prograde" } },
        },
      ],
    };
    let depletedAt = -1;
    const s1 = propagateShip(spec, s0, plan, 30 * DAY, { onDepleted: (t) => (depletedAt = t) });
    expect(depletedAt).toBeCloseTo(tBurnOut, 3);
    expect(s1.mass).toBe(spec.dryMass);
    expect(deltaVRemaining(spec, s1.mass)).toBe(0);
  });

  it("raises the orbit with the sail at the optimal cone angle and lowers it with clock angle π", () => {
    const s0 = circularState(AU);
    const mk = (clock: number): FlightPlan => ({
      segments: [
        { id: 1, kind: "sail", start: 0, duration: 60 * DAY, sail: { cone: SAIL_OPTIMAL_CONE, clock } },
      ],
    });
    const up = propagateShip(spec, s0, mk(0), 60 * DAY);
    const down = propagateShip(spec, s0, mk(Math.PI), 60 * DAY);
    expect(semiMajor(up)).toBeGreaterThan(1.01 * AU);
    expect(semiMajor(down)).toBeLessThan(0.99 * AU);
    expect(up.mass).toBe(fullMass); // sails need no propellant
  });
});

describe("solar sail force", () => {
  const r: Vec3 = [AU, 0, 0];
  const v: Vec3 = [0, 29_780, 0];
  it("face-on at 1 AU gives the characteristic acceleration; 1/r² beyond", () => {
    const f1 = norm(sailForce(spec, { cone: 0, clock: 0 }, r, v)) / fullMass;
    expect(f1).toBeCloseTo(characteristicAcceleration(spec, fullMass), 12);
    const f2 = norm(sailForce(spec, { cone: 0, clock: 0 }, [2 * AU, 0, 0], v)) / fullMass;
    expect(f2 / f1).toBeCloseTo(0.25, 12);
  });

  it("never pulls towards the sun and scales with cos²α", () => {
    for (let cone = 0; cone < Math.PI / 2; cone += 0.1) {
      for (let clock = -Math.PI; clock < Math.PI; clock += 0.4) {
        const f = sailForce(spec, { cone, clock }, r, v);
        expect(dot(f, r)).toBeGreaterThanOrEqual(0);
        const face = norm(sailForce(spec, { cone: 0, clock: 0 }, r, v));
        expect(norm(f) / face).toBeCloseTo(Math.cos(cone) ** 2, 10);
      }
    }
  });
});

describe("prediction and closest approach", () => {
  it("interpolated prediction matches direct propagation", () => {
    const s0 = circularState(1.5 * AU);
    const plan: FlightPlan = {
      segments: [
        { id: 1, kind: "sail", start: 10 * DAY, duration: 100 * DAY, sail: { cone: 0.6, clock: 0.3 } },
      ],
    };
    const p = predict(spec, s0, plan, 300 * DAY);
    for (const t of [5 * DAY, 47.3 * DAY, 150.1 * DAY, 299 * DAY]) {
      const direct = propagateShip(spec, s0, plan, t);
      const interp = predictedStateAt(p, t);
      const err = norm([interp.r[0] - direct.r[0], interp.r[1] - direct.r[1], interp.r[2] - direct.r[2]]);
      expect(err).toBeLessThan(2_000); // metres, at 1.5 AU
    }
  });

  it("finds the closest approach to a co-orbiting target", () => {
    // Target on the same circular orbit, 0.5° ahead; ship slightly lower so it catches up.
    const a = AU;
    const target: OrbitalElements = { a, e: 0, i: 0, raan: 0, argp: 0, m0: 0.5 * DEG };
    const s0 = circularState(a);
    s0.v = [0, s0.v[1] - 15, 0];
    const p = predict(spec, s0, { segments: [] }, 400 * DAY);
    const ap = closestApproach(p, (t) => stateAt(target, SUN_GM, t), 0)!;
    expect(ap).not.toBeNull();
    // Brute-force check on a fine grid.
    let best = Infinity;
    for (let t = 0; t <= 400 * DAY; t += 600) {
      const s = predictedStateAt(p, t);
      const o = stateAt(target, SUN_GM, t);
      best = Math.min(best, Math.hypot(s.r[0] - o.x, s.r[1] - o.y, s.r[2] - o.z));
    }
    expect(ap.distance).toBeLessThanOrEqual(best + 1);
  });
});

describe("ShipController", () => {
  const world = generateWorld({ seed: 5, habitatCount: 300 });
  const eph = new Ephemeris(
    world.habitats.map((h) => h.elements),
    SUN_GM,
  );

  it("rides along with its habitat while docked and departs when the plan starts", () => {
    const ship = new ShipController(spec, eph, 10, 0);
    ship.advance(5 * DAY);
    const h = eph.stateAt(10, 5 * DAY);
    expect(norm([ship.state.r[0] - h.x, ship.state.r[1] - h.y, ship.state.r[2] - h.z])).toBeLessThan(1e-6);
    ship.setPlan({
      segments: [
        {
          id: 1,
          kind: "ion",
          start: 6 * DAY,
          duration: 2 * DAY,
          ion: { throttle: 1, direction: { kind: "prograde" } },
        },
      ],
    });
    ship.advance(10 * DAY);
    expect(ship.dockedAt).toBeNull();
    expect(ship.propellant).toBeLessThan(spec.propellantCapacity);
  });

  it("docks in range by paying the velocity match in propellant", () => {
    const ship = new ShipController(spec, eph, 10, 0);
    ship.setPlan({
      segments: [
        {
          id: 1,
          kind: "ion",
          start: 0,
          duration: 0.2 * DAY,
          ion: { throttle: 1, direction: { kind: "radialOut" } },
        },
      ],
    });
    ship.advance(0.5 * DAY);
    const check = ship.checkDock(10);
    expect(check.distance).toBeLessThan(DOCK_RANGE);
    expect(check.ok).toBe(true);
    const before = ship.propellant;
    ship.dock(10);
    expect(ship.dockedAt).toBe(10);
    expect(before - ship.propellant).toBeCloseTo(check.propellant, 6);
  });
});
