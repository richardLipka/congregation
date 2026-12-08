import { describe, expect, it } from "vitest";
import { AU, DAY, DEG, SUN_GM } from "../src/sim/constants";
import { generateWorld } from "../src/sim/generator";
import { stateAt } from "../src/sim/kepler";
import { ARRIVE_DISTANCE, ARRIVE_SPEED, simulateAutopilot } from "../src/sim/nav/autopilot";
import { solveLambert } from "../src/sim/nav/lambert";
import { computePorkchop, defaultWindow, suggestRoutes } from "../src/sim/nav/porkchop";
import { sailTowards } from "../src/sim/nav/steering";
import { sailForce } from "../src/sim/ship/dynamics";
import { propagateShip } from "../src/sim/ship/propagate";
import { STARTER_SHIP } from "../src/sim/ship/spec";
import { ShipController } from "../src/sim/ship/controller";
import { Ephemeris } from "../src/sim/ephemeris";
import { propagateKepler } from "../src/sim/ship/universal";
import { cross, dot, norm, sub, unit, type Vec3 } from "../src/sim/ship/vec";

const EARTH_MU = 398600.4418e9;

describe("Lambert solver", () => {
  it("reproduces Curtis example 5.2 (geocentric, 1 hour)", () => {
    const r1: Vec3 = [5000e3, 10000e3, 2100e3];
    const r2: Vec3 = [-14600e3, 2500e3, 7000e3];
    const sol = solveLambert(r1, r2, 3600, EARTH_MU, [0, 0, 1])!;
    expect(sol.v1[0] / 1e3).toBeCloseTo(-5.9925, 3);
    expect(sol.v1[1] / 1e3).toBeCloseTo(1.9254, 3);
    expect(sol.v1[2] / 1e3).toBeCloseTo(3.2456, 3);
    expect(sol.v2[0] / 1e3).toBeCloseTo(-3.3125, 3);
    expect(sol.v2[1] / 1e3).toBeCloseTo(-4.1966, 3);
    expect(sol.v2[2] / 1e3).toBeCloseTo(-0.38529, 3);
  });

  it("arrives at r2 after dt when propagated, for short, long, prograde and retrograde transfers", () => {
    const r1: Vec3 = [AU, 0, 0];
    for (const angle of [30, 100, 170, 200, 300]) {
      const r2: Vec3 = [1.4 * AU * Math.cos(angle * DEG), 1.4 * AU * Math.sin(angle * DEG), 0.05 * AU];
      for (const tof of [60 * DAY, 200 * DAY, 500 * DAY]) {
        for (const normal of [[0, 0, 1] as Vec3, [0, 0, -1] as Vec3]) {
          const sol = solveLambert(r1, r2, tof, SUN_GM, normal);
          expect(sol).not.toBeNull();
          const { r } = propagateKepler(r1, sol!.v1, tof, SUN_GM);
          expect(norm(sub(r, r2)) / AU).toBeLessThan(1e-7);
          // Transfer direction follows the reference normal.
          expect(Math.sign(dot(cross(r1, sol!.v1), normal))).toBe(1);
        }
      }
    }
  });
});

describe("locally optimal sail steering", () => {
  it("beats any other sail attitude along the requested direction", () => {
    const r: Vec3 = [1.2 * AU, 0.3 * AU, 0];
    const v: Vec3 = [-5000, 27000, 300];
    const m = 6e5;
    for (const d of [
      [0, 1, 0],
      [-1, 0.2, 0],
      [0.3, -1, 0.5],
      [1, 0, 0],
    ] as Vec3[]) {
      const best = sailTowards(STARTER_SHIP, d, r, v, m).along;
      const dh = unit(d);
      for (let cone = 0; cone < Math.PI / 2; cone += 0.05) {
        for (let clock = -Math.PI; clock < Math.PI; clock += 0.1) {
          const along = dot(sailForce(STARTER_SHIP, { cone, clock }, r, v), dh) / m;
          expect(along).toBeLessThanOrEqual(best + 1e-12);
        }
      }
    }
  });
});

describe("autopilot", () => {
  const world = generateWorld({ seed: 13, habitatCount: 2000 });
  const near = (a: number, type: string) =>
    world.habitats
      .filter((h) => h.type === type)
      .sort((x, y) => Math.abs(x.elements.a - a) - Math.abs(y.elements.a - a))[0]!;
  const home = near(AU, "cylinder");
  const mass = STARTER_SHIP.dryMass + STARTER_SHIP.propellantCapacity;

  for (const ta of [0.8, 1.15, 1.6]) {
    it(`finds and flies a rendezvous from 1 AU to ${ta} AU (ion and ion + sail)`, () => {
      const target = near(ta * AU, "swallower");
      const origin = { kind: "orbit" as const, elements: home.elements };
      const tgt = { kind: "orbit" as const, elements: target.elements };
      const pc = computePorkchop({
        spec: STARTER_SHIP,
        mass,
        origin,
        target: tgt,
        ...defaultWindow(origin, tgt, 0),
        nDep: 30,
        nTof: 30,
      });
      expect(pc.feasible.some((f) => f === 1)).toBe(true);

      const routes = suggestRoutes(pc, "ionSail");
      expect(routes.length).toBeGreaterThan(0);
      const cheapest = routes.find((r) => r.label.includes("Cheapest"))!;
      expect(cheapest.result.success).toBe(true);
      expect(cheapest.result.missDistance).toBeLessThan(ARRIVE_DISTANCE);
      expect(cheapest.result.relativeSpeed).toBeLessThan(ARRIVE_SPEED);

      // Pure ion uses more propellant than ion + sail on the same route.
      const ionOnly = simulateAutopilot({
        spec: STARTER_SHIP,
        start: { t: cheapest.departure, ...stateOf(origin.elements, cheapest.departure), mass },
        target: tgt,
        arrival: cheapest.departure + cheapest.tof,
        mode: "ion",
      });
      expect(ionOnly.success).toBe(true);
      expect(ionOnly.propellantUsed).toBeGreaterThan(cheapest.result.propellantUsed);
    });
  }

  it("emits a plan that, executed open loop, flies the same trajectory", () => {
    const target = near(1.15 * AU, "swallower");
    const dep = 90 * DAY;
    const s0 = stateOf(home.elements, dep);
    const res = simulateAutopilot({
      spec: STARTER_SHIP,
      start: { t: dep, ...s0, mass },
      target: { kind: "orbit", elements: target.elements },
      arrival: dep + 230 * DAY,
      mode: "ionSail",
    });
    expect(res.success).toBe(true);
    const replay = propagateShip(STARTER_SHIP, { t: dep, ...s0, mass }, res.plan, res.endTime);
    expect(norm(sub(replay.r, res.end.r))).toBeLessThan(1000e3); // < 1,000 km after ~230 days
    expect(Math.abs(replay.mass - res.end.mass)).toBeLessThan(10);
  });
});

describe("ShipController autopilot", () => {
  it("engages a suggested route, departs, flies it live and docks at the target", () => {
    const world = generateWorld({ seed: 13, habitatCount: 2000 });
    const eph = new Ephemeris(
      world.habitats.map((h) => h.elements),
      SUN_GM,
    );
    const near = (a: number, type: string) =>
      world.habitats
        .filter((h) => h.type === type)
        .sort((x, y) => Math.abs(x.elements.a - a) - Math.abs(y.elements.a - a))[0]!;
    const home = near(AU, "cylinder");
    const target = near(1.15 * AU, "swallower");
    const ship = new ShipController(STARTER_SHIP, eph, home.id, 0);
    const origin = { kind: "orbit" as const, elements: home.elements };
    const tgt = { kind: "orbit" as const, elements: target.elements };
    const pc = computePorkchop({
      spec: STARTER_SHIP,
      mass: ship.state.mass,
      origin,
      target: tgt,
      ...defaultWindow(origin, tgt, 0),
      nDep: 24,
      nTof: 24,
    });
    const routes = suggestRoutes(pc, "ionSail");
    const route = routes.find((r) => r.result.success)!;
    ship.engage(route, target.id);
    expect(ship.autopilot).not.toBeNull();
    // Fly in uneven chunks like the render loop does at high warp.
    for (let t = 0; t < route.result.endTime + 10 * DAY; t += 0.37 * DAY + (t % 3) * 1000) {
      ship.advance(t);
      const dev = ship.deviation();
      if (dev !== null) expect(dev).toBeLessThan(2000e3);
    }
    expect(ship.dockedAt).toBe(target.id);
    expect(ship.autopilot).toBeNull();
    expect(ship.events.some((e) => e.kind === "arrival" && e.habitat === target.id)).toBe(true);
  });
});

function stateOf(el: Parameters<typeof stateAt>[0], t: number): { r: Vec3; v: Vec3 } {
  const s = stateAt(el, SUN_GM, t);
  return { r: [s.x, s.y, s.z], v: [s.vx, s.vy, s.vz] };
}
