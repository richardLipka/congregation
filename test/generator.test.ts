import { describe, expect, it } from "vitest";
import { G, G0, LIGHT_HOUR, SUN_GM } from "../src/sim/constants";
import { Ephemeris } from "../src/sim/ephemeris";
import { generateWorld } from "../src/sim/generator";
import { apoapsis, periapsis } from "../src/sim/kepler";

const world = generateWorld({ seed: 7, habitatCount: 5000 });

describe("generateWorld", () => {
  it("is deterministic for a seed", () => {
    const again = generateWorld({ seed: 7, habitatCount: 5000 });
    expect(again.habitats.map((h) => h.name)).toEqual(world.habitats.map((h) => h.name));
    expect(again.habitats[1234]!.elements).toEqual(world.habitats[1234]!.elements);
  });

  it("produces exactly the requested habitat count with unique names", () => {
    expect(world.habitats).toHaveLength(5000);
    expect(new Set(world.habitats.map((h) => h.name)).size).toBe(5000);
  });

  it("keeps every orbit within half a light hour of the sun (max separation ≤ 1 light hour)", () => {
    for (const h of world.habitats) {
      expect(apoapsis(h.elements)).toBeLessThanOrEqual(LIGHT_HOUR / 2);
      expect(periapsis(h.elements)).toBeGreaterThanOrEqual(world.config.inner * 0.999);
    }
  });

  it("nests lanes radially with at least the configured clearance", () => {
    const lanes = [...world.lanes].sort((a, b) => a.elements.a - b.elements.a);
    for (let k = 1; k < lanes.length; k++) {
      const clearance = periapsis(lanes[k]!.elements) - apoapsis(lanes[k - 1]!.elements);
      expect(clearance).toBeGreaterThanOrEqual(world.config.laneGap * 0.999);
    }
  });

  it("includes exotic lanes (inclined, retrograde)", () => {
    const classes = new Set(world.lanes.map((l) => l.cls));
    expect(classes.has("disc")).toBe(true);
    expect(classes.has("inclined")).toBe(true);
    expect(classes.has("retrograde")).toBe(true);
  });

  it("never brings two habitats closer than the lane gap (sampled over 10 years)", () => {
    const eph = new Ephemeris(
      world.habitats.map((h) => h.elements),
      SUN_GM,
    );
    const pos = new Float64Array(eph.count * 3);
    const cell = world.config.laneGap * 4;
    for (const t of [0, 3.1e7, 1.2e8, 3.3e8]) {
      eph.positionsAt(t, pos);
      // Spatial hash: only compare bodies in neighbouring cells.
      const grid = new Map<string, number[]>();
      const key = (x: number, y: number, z: number) => `${x},${y},${z}`;
      for (let k = 0; k < eph.count; k++) {
        const c = key(
          Math.floor(pos[k * 3]! / cell),
          Math.floor(pos[k * 3 + 1]! / cell),
          Math.floor(pos[k * 3 + 2]! / cell),
        );
        const list = grid.get(c);
        if (list) list.push(k);
        else grid.set(c, [k]);
      }
      let min = Infinity;
      for (let k = 0; k < eph.count; k++) {
        const cx = Math.floor(pos[k * 3]! / cell);
        const cy = Math.floor(pos[k * 3 + 1]! / cell);
        const cz = Math.floor(pos[k * 3 + 2]! / cell);
        for (let dx = -1; dx <= 1; dx++)
          for (let dy = -1; dy <= 1; dy++)
            for (let dz = -1; dz <= 1; dz++)
              for (const j of grid.get(key(cx + dx, cy + dy, cz + dz)) ?? []) {
                if (j <= k) continue;
                const d = Math.hypot(
                  pos[k * 3]! - pos[j * 3]!,
                  pos[k * 3 + 1]! - pos[j * 3 + 1]!,
                  pos[k * 3 + 2]! - pos[j * 3 + 2]!,
                );
                min = Math.min(min, d);
              }
      }
      expect(min).toBeGreaterThanOrEqual(world.config.laneGap);
    }
  });

  it("gives habitats physically consistent gravity", () => {
    for (const h of world.habitats) {
      const p = h.physics;
      if (h.type === "swallower") {
        const g = (G * p.holeMass!) / p.radius ** 2;
        expect(g / G0).toBeGreaterThanOrEqual(0.5 - 1e-9);
        expect(g / G0).toBeLessThanOrEqual(1 + 1e-9);
        expect(g).toBeCloseTo(p.surfaceGravity, 9);
      }
      if (h.type === "cylinder") {
        const omega = (2 * Math.PI) / p.spinPeriod!;
        expect((omega * omega * p.radius) / p.surfaceGravity).toBeCloseTo(1, 9);
      }
    }
  });

  it("scales to 20,000 habitats", () => {
    const big = generateWorld({ seed: 3, habitatCount: 20000 });
    expect(big.habitats).toHaveLength(20000);
    const lanes = [...big.lanes].sort((a, b) => a.elements.a - b.elements.a);
    expect(apoapsis(lanes[lanes.length - 1]!.elements)).toBeLessThanOrEqual(LIGHT_HOUR / 2);
  });
});
