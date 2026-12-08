import { describe, expect, it } from "vitest";
import { SUN_GM } from "../src/sim/constants";
import { Ephemeris } from "../src/sim/ephemeris";
import { generateWorld } from "../src/sim/generator";
import { stateAt } from "../src/sim/kepler";

describe("Ephemeris", () => {
  const world = generateWorld({ seed: 11, habitatCount: 500 });
  const eph = new Ephemeris(
    world.habitats.map((h) => h.elements),
    SUN_GM,
  );

  it("matches the scalar Kepler solution for every body", () => {
    const t = 4.2e7;
    const out = new Float64Array(eph.count * 3);
    eph.positionsAt(t, out);
    world.habitats.forEach((h, k) => {
      const s = stateAt(h.elements, SUN_GM, t);
      expect(Math.abs(out[k * 3]! - s.x)).toBeLessThan(1e-3);
      expect(Math.abs(out[k * 3 + 1]! - s.y)).toBeLessThan(1e-3);
      expect(Math.abs(out[k * 3 + 2]! - s.z)).toBeLessThan(1e-3);
      const st = eph.stateAt(k, t);
      expect(Math.abs(st.vx - s.vx)).toBeLessThan(1e-9);
    });
  });

  it("propagates 10,000 bodies fast enough for every frame", () => {
    const big = generateWorld({ seed: 2, habitatCount: 10000 });
    const e = new Ephemeris(
      big.habitats.map((h) => h.elements),
      SUN_GM,
    );
    const out = new Float64Array(e.count * 3);
    for (let i = 0; i < 20; i++) e.positionsAt(i * 1e6, out); // warm-up
    const t0 = performance.now();
    for (let i = 0; i < 100; i++) e.positionsAt(i * 1e6, out);
    const perFrame = (performance.now() - t0) / 100;
    expect(perFrame).toBeLessThan(8); // ms; typically ~1 ms
  });
});
