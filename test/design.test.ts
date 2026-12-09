import { describe, expect, it } from "vitest";
import { AU, SUN_GM } from "../src/sim/constants";
import { Ephemeris } from "../src/sim/ephemeris";
import { generateWorld } from "../src/sim/generator";
import { solveLambert } from "../src/sim/nav/lambert";
import { sailBudget, splitSunward } from "../src/sim/nav/sailBudget";
import { ShipController } from "../src/sim/ship/controller";
import {
  SHIP_PRESETS,
  STARTER_DESIGN,
  STARTER_SHIP,
  characteristicAcceleration,
  massBreakdown,
  sailCurve,
  solarPressure,
  specOf,
} from "../src/sim/ship/spec";
import { sub, type Vec3 } from "../src/sim/ship/vec";

describe("ship designs", () => {
  it("builds the starter sunjammer from its parts", () => {
    expect(STARTER_SHIP.dryMass).toBeCloseTo(4e5, 3);
    const m = massBreakdown(STARTER_DESIGN);
    expect(m.sail).toBeCloseTo(1.2e5, 3);
    expect(m.power / 1000).toBeCloseTo(49, 0);
    expect(characteristicAcceleration(STARTER_SHIP, 6e5) * 1000).toBeCloseTo(1.54, 2);
  });

  it("weighs a bigger sail, so its push saturates at the film's limit", () => {
    const d = STARTER_DESIGN;
    const limit = (2 * d.sailEfficiency * solarPressure(AU)) / d.sailDensity;
    let prev = 0;
    for (const area of [1e7, 1e8, 3e8, 1e9, 1e10, 1e11]) {
      const a = sailCurve(d, area, d.propellantCapacity);
      expect(a).toBeGreaterThan(prev);
      expect(a).toBeLessThan(limit);
      prev = a;
    }
    expect(prev / limit).toBeGreaterThan(0.95);
    // Doubling the starter's sail gives much less than double the push.
    const gain =
      sailCurve(d, 2 * d.sailArea, d.propellantCapacity) / sailCurve(d, d.sailArea, d.propellantCapacity);
    expect(gain).toBeGreaterThan(1.4);
    expect(gain).toBeLessThan(1.8);
  });

  it("offers presets that differ in sail and drive", () => {
    const specs = SHIP_PRESETS.map((p) => specOf(p.design));
    const ac = specs.map((s) => characteristicAcceleration(s, s.dryMass + s.propellantCapacity));
    const ion = specs.map((s) => s.ion.thrust / (s.dryMass + s.propellantCapacity));
    expect(Math.max(...ac) / Math.min(...ac)).toBeGreaterThan(5);
    expect(Math.max(...ion) / Math.min(...ion)).toBeGreaterThan(3);
  });

  it("refits only in port, keeping what propellant fits", () => {
    const world = generateWorld({ seed: 13, habitatCount: 300 });
    const eph = new Ephemeris(
      world.habitats.map((h) => h.elements),
      SUN_GM,
    );
    const ship = new ShipController(STARTER_SHIP, eph, 0, 0);
    const gossamer = specOf(SHIP_PRESETS[1]!.design);
    expect(ship.refit(gossamer)).toBe(true);
    expect(ship.spec).toBe(gossamer);
    expect(ship.propellant).toBeCloseTo(gossamer.propellantCapacity, 0);
    expect(ship.state.mass).toBeCloseTo(gossamer.dryMass + gossamer.propellantCapacity, 0);
    ship.dockedAt = null;
    expect(ship.refit(STARTER_SHIP)).toBe(false);
  });
});

describe("which way the sail helps", () => {
  const circ = (a: number, th: number): [Vec3, Vec3] => {
    const v = Math.sqrt(SUN_GM / a);
    return [
      [a * Math.cos(th), a * Math.sin(th), 0],
      [-v * Math.sin(th), v * Math.cos(th), 0],
    ];
  };
  // The cheapest transfer for a flight time (a share of the Hohmann time), split at each end.
  const ends = (a1: number, a2: number, share: number) => {
    const hoh = Math.PI * Math.sqrt(((a1 + a2) / 2) ** 3 / SUN_GM);
    let best: {
      dep: ReturnType<typeof splitSunward>;
      arr: ReturnType<typeof splitSunward>;
      dv: number;
    } | null = null;
    for (let ph = 0; ph < 360; ph += 2) {
      const [r1, v1] = circ(a1, 0);
      const [r2, v2] = circ(a2, (ph * Math.PI) / 180);
      const l = solveLambert(r1, r2, share * hoh, SUN_GM, [0, 0, 1]);
      if (!l) continue;
      const dep = splitSunward(sub(l.v1, v1), r1);
      const arr = splitSunward(sub(v2, l.v2), r2);
      const dv = Math.hypot(dep.free, dep.sun) + Math.hypot(arr.free, arr.sun);
      if (!best || dv < best.dv) best = { dep, arr, dv };
    }
    return { ...best!, tof: share * hoh };
  };

  it("needs no sunward push near the Hohmann flight time", () => {
    for (const a2 of [0.7, 1.5]) {
      const e = ends(AU, a2 * AU, 1);
      expect((e.dep.sun + e.arr.sun) / e.dv).toBeLessThan(0.15);
    }
  });

  it("puts a fast trip's sunward push at departure inward and at arrival outward", () => {
    const inward = ends(AU, 0.7 * AU, 0.65);
    const outward = ends(AU, 1.5 * AU, 0.65);
    expect(inward.dep.sun).toBeGreaterThan(0.3 * inward.dv);
    expect(inward.arr.sun).toBeLessThan(0.05 * inward.dv);
    expect(outward.arr.sun).toBeGreaterThan(0.3 * outward.dv);
    expect(outward.dep.sun).toBeLessThan(0.05 * outward.dv);
    // So the sail-first budget leaves more to the ion drive on fast trips than near Hohmann.
    const mass = STARTER_SHIP.dryMass + STARTER_SHIP.propellantCapacity;
    const slow = ends(AU, 1.5 * AU, 1);
    const b = (e: typeof slow) => sailBudget(STARTER_SHIP, mass, e.dep, e.arr, e.tof);
    expect(b(outward).ionDv / outward.dv).toBeGreaterThan(b(slow).ionDv / slow.dv);
    expect(b(slow).sailDv).toBeGreaterThan(0.3 * slow.dv);
  });
});
