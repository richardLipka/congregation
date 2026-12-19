import { describe, expect, it } from "vitest";
import { DAY, SUN_GM, YEAR } from "../src/sim/constants";
import { Ephemeris } from "../src/sim/ephemeris";
import { generateWorld } from "../src/sim/generator";
import { propagateKepler } from "../src/sim/ship/universal";
import { stateAt } from "../src/sim/kepler";
import { HIST } from "../src/hist/params";
import { RAIL_TOFS, railArc, voyageArc } from "../src/render/railPath";

describe("railgun container paths", () => {
  const world = generateWorld({ seed: 13, habitatCount: 1500 });
  const eph = new Ephemeris(
    world.habitats.map((h) => h.elements),
    SUN_GM,
  );
  const n = eph.count;
  // Orbit normals and circular speeds, as the history engine pairs railgun partners (engine.dvEstimate):
  // by the size and plane of the orbits, not where on them the two are.
  const normal: number[][] = [];
  for (let k = 0; k < n; k++) {
    const s = eph.stateAt(k, 0);
    const h = [s.y * s.vz - s.z * s.vy, s.z * s.vx - s.x * s.vz, s.x * s.vy - s.y * s.vx];
    const l = Math.hypot(h[0]!, h[1]!, h[2]!);
    normal.push(h.map((x) => x / l));
  }
  const a = world.habitats.map((h) => h.elements.a);
  const dvEstimate = (i: number, j: number) => {
    const c =
      normal[i]![0]! * normal[j]![0]! + normal[i]![1]! * normal[j]![1]! + normal[i]![2]! * normal[j]![2]!;
    const plane = Math.acos(Math.min(1, Math.max(-1, c)));
    const v = Math.sqrt(SUN_GM / Math.min(a[i]!, a[j]!));
    return v * (Math.abs(a[j]! - a[i]!) / (a[i]! + a[j]!) + plane);
  };
  const pairs: [number, number, number][] = [];
  for (let i = 0; pairs.length < 300 && i < n; i += 3)
    for (let j = 0; j < n; j += 7)
      if (j !== i && dvEstimate(i, j) < HIST.railDv) {
        pairs.push([i, j, (800 * YEAR + i * 13 * DAY) % (900 * YEAR)]);
        break;
      }

  it("fires within the railgun's Δv, on bound paths that stay between the two orbits and reach the target", () => {
    expect(pairs.length).toBeGreaterThan(200);
    let drawn = 0;
    for (const [i, j, t] of pairs) {
      const arc = railArc(eph, i, j, t);
      if (!arc) continue;
      drawn++;
      expect(arc.dv).toBeLessThanOrEqual(HIST.railDv);
      const r0 = Math.hypot(...arc.r0);
      // Bound to the sun: slower than escape.
      expect(Math.hypot(...arc.v0)).toBeLessThan(Math.sqrt((2 * SUN_GM) / r0));
      const tof = arc.arrive - t;
      expect(RAIL_TOFS.map((d) => d * DAY)).toContain(tof);
      const lo = Math.min(a[i]!, a[j]!) * (1 - 0.35);
      const hi = Math.max(a[i]!, a[j]!) * (1 + 0.35);
      for (let k = 0; k <= 24; k++) {
        const p = propagateKepler(arc.r0, arc.v0, (tof * k) / 24, SUN_GM).r;
        expect(p.every(Number.isFinite)).toBe(true);
        const r = Math.hypot(...p);
        expect(r).toBeGreaterThan(lo);
        expect(r).toBeLessThan(hi);
      }
      const end = propagateKepler(arc.r0, arc.v0, tof, SUN_GM).r;
      const s = eph.stateAt(j, arc.arrive);
      expect(Math.hypot(end[0] - s.x, end[1] - s.y, end[2] - s.z)).toBeLessThan(1e7);
    }
    // Many shipments have a path; those the railgun could not reach are not drawn.
    expect(drawn).toBeGreaterThan(pairs.length * 0.1);
  });

  it("merchants hopping to a neighbour on their own lane go the short way, never off to infinity", () => {
    let tried = 0;
    for (let i = 0; i + 1 < n && tried < 200; i++) {
      if (a[i + 1] !== a[i]) continue;
      tried++;
      for (const days of [20, 56, 150]) {
        const t0 = 800 * YEAR + i * DAY;
        const t1 = t0 + days * DAY;
        const v0 = voyageArc(eph, i, i + 1, t0, t1);
        if (!v0) continue;
        const s0 = eph.stateAt(i, t0);
        const r0: [number, number, number] = [s0.x, s0.y, s0.z];
        expect(Math.hypot(...v0)).toBeLessThan(Math.sqrt((2 * SUN_GM) / Math.hypot(...r0)));
        for (let k = 0; k <= 12; k++) {
          const p = propagateKepler(r0, v0, (days * DAY * k) / 12, SUN_GM).r;
          expect(Math.hypot(...p)).toBeLessThan(3 * a[i]!);
        }
      }
    }
    expect(tried).toBeGreaterThan(50);
  });
});

describe("coasting on a Kepler orbit", () => {
  it("matches the analytic orbit at any time: eccentric, near apoapsis, near a full period, backwards", () => {
    const AU = 1.496e11;
    for (const e of [0, 0.001, 0.3, 0.7, 0.95])
      for (const m0 of [0, 1, Math.PI - 0.01, Math.PI, 4, 2 * Math.PI - 0.01]) {
        const el = { a: 0.6 * AU, e, i: 0.2, raan: 1, argp: 2, m0 };
        const P = 2 * Math.PI * Math.sqrt(el.a ** 3 / SUN_GM);
        const s0 = stateAt(el, SUN_GM, 0);
        for (const f of [0.01, 0.25, 0.49, 0.5, 0.51, 0.9, 0.999, 1, 1.37, 7.8, -0.3, -0.999]) {
          const s = stateAt(el, SUN_GM, f * P);
          const p = propagateKepler([s0.x, s0.y, s0.z], [s0.vx, s0.vy, s0.vz], f * P, SUN_GM);
          expect(Math.hypot(p.r[0] - s.x, p.r[1] - s.y, p.r[2] - s.z)).toBeLessThan(1e-6 * AU);
          expect(Math.hypot(p.v[0] - s.vx, p.v[1] - s.vy, p.v[2] - s.vz)).toBeLessThan(1e-3);
        }
      }
  });
});
