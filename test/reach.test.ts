import { describe, expect, it } from "vitest";
import { AU, DAY, SUN_GM, YEAR } from "../src/sim/constants";
import { Ephemeris } from "../src/sim/ephemeris";
import { generateWorld } from "../src/sim/generator";
import { computePorkchop, defaultWindow, suggestRoutes } from "../src/sim/nav/porkchop";
import {
  computeReach,
  hohmann,
  legBetween,
  legPropellant,
  orbitOfState,
  routeTo,
  windowWait,
} from "../src/sim/nav/reach";
import { ShipController } from "../src/sim/ship/controller";
import { STARTER_SHIP } from "../src/sim/ship/spec";

const world = generateWorld({ seed: 13, habitatCount: 2000 });
const els = world.habitats.map((h) => h.elements);
const near = (a: number, type: string) =>
  world.habitats
    .filter((h) => h.type === type && h.elements.i < 0.02)
    .sort((x, y) => Math.abs(x.elements.a - a) - Math.abs(y.elements.a - a))[0]!;
const home = near(AU, "cylinder");
const full = STARTER_SHIP.dryMass + STARTER_SHIP.propellantCapacity;

describe("leg estimate", () => {
  it("matches the porkchop's cheapest transfer on average", () => {
    let rng = 7;
    const rnd = () => (rng = (rng * 16807) % 2147483647) / 2147483647;
    const low = world.habitats.filter((h) => h.elements.i < 0.1);
    const err: number[] = [];
    for (let k = 0; k < 24; k++) {
      const a = low[Math.floor(rnd() * low.length)]!;
      const b = low[Math.floor(rnd() * low.length)]!;
      if (a === b) continue;
      const origin = { kind: "orbit" as const, elements: a.elements };
      const target = { kind: "orbit" as const, elements: b.elements };
      const pc = computePorkchop({
        spec: STARTER_SHIP,
        mass: full,
        origin,
        target,
        ...defaultWindow(origin, target, 0),
        nDep: 24,
        nTof: 24,
      });
      const min = Math.min(...pc.dv.filter(Number.isFinite));
      err.push(Math.log(legBetween(a.elements, b.elements).dv / min));
    }
    const mean = err.reduce((x, y) => x + y, 0) / err.length;
    expect(Math.abs(mean)).toBeLessThan(0.2);
    // Most legs within a factor of 1.6.
    expect(err.filter((e) => Math.abs(e) < Math.log(1.6)).length).toBeGreaterThan(0.75 * err.length);
  });

  it("reads a flying ship's orbit back", () => {
    const o = orbitOfState([AU, 0, 0], [0, Math.sqrt(SUN_GM / AU), 0]);
    expect(o.a / AU).toBeCloseTo(1, 6);
    expect(o.i).toBeCloseTo(0, 9);
  });
});

describe("reach and refuelling stops", () => {
  const ports = new Uint8Array(els.length).map((_, i) => (world.habitats[i]!.type === "bauble" ? 1 : 2));
  const reach = computeReach({ spec: STARTER_SHIP, elements: els, origin: home.id, propellant: 2e5, ports });

  it("reaches nearby orbits directly and the rest through stops that refuel", () => {
    const count = (k: number) => reach.stops.filter((s) => s === k).length;
    expect(count(0)).toBeGreaterThan(100);
    expect(count(1)).toBeGreaterThan(0);
    expect(reach.stops[home.id]).toBe(-1); // already there
    let checked = 0;
    for (let j = 0; j < els.length && checked < 50; j++) {
      if (reach.stops[j]! < 1) continue;
      const route = routeTo(reach, j);
      expect(route.length).toBe(reach.stops[j]! + 1);
      expect(route.at(-1)).toBe(j);
      // Every stop refuels, and every leg after the first fits a full tank.
      for (let k = 0; k < route.length - 1; k++) expect(ports[route[k]!]).toBe(2);
      for (let k = 1; k < route.length; k++) {
        const a = els[route[k - 1]!]!;
        const b = els[route[k]!]!;
        expect(legPropellant(STARTER_SHIP, full, legBetween(a, b), a.a, b.a)).toBeLessThanOrEqual(2e5);
      }
      expect(reach.time[j]).toBeGreaterThan(reach.time[route[0]!]!);
      checked++;
    }
    expect(checked).toBeGreaterThan(0);
  });

  it("needs more stops on a nearly empty tank", () => {
    const low = computeReach({ spec: STARTER_SHIP, elements: els, origin: home.id, propellant: 2e4, ports });
    const direct = (r: typeof reach) => r.stops.filter((s) => s === 0).length;
    expect(direct(low)).toBeLessThan(direct(reach));
    // A port that refuses the ship is never a stop or a destination.
    const shut = ports.slice();
    const banned = routeTo(
      reach,
      reach.stops.findIndex((s) => s === 1),
    ).at(0)!;
    shut[banned] = 0;
    const r2 = computeReach({
      spec: STARTER_SHIP,
      elements: els,
      origin: home.id,
      propellant: 2e5,
      ports: shut,
    });
    expect(r2.stops[banned]).toBe(-1);
    for (let j = 0; j < els.length; j++) if (r2.stops[j]! > 0) expect(routeTo(r2, j)).not.toContain(banned);
  });
});

describe("sail first", () => {
  it("needs far less propellant than ion + sail for nearby orbits", () => {
    for (const ta of [0.8, 1.15]) {
      const t = near(ta * AU, "swallower");
      const origin = { kind: "orbit" as const, elements: home.elements };
      const target = { kind: "orbit" as const, elements: t.elements };
      const pc = computePorkchop({
        spec: STARTER_SHIP,
        mass: full,
        origin,
        target,
        ...defaultWindow(origin, target, 0),
        nDep: 40,
        nTof: 40,
      });
      const sail = suggestRoutes(pc, "sail").find((r) => r.label.includes("Least propellant"))!;
      const ion = suggestRoutes(pc, "ionSail").find((r) => r.label.includes("Cheapest"))!;
      expect(sail.result.success).toBe(true);
      expect(sail.result.propellantUsed).toBeLessThan(0.7 * ion.result.propellantUsed);
      expect(sail.result.phases.some((p) => p.phase === "sailing")).toBe(true);
    }
  });
});

describe("voyage with refuelling stops", () => {
  it("refuels at each stop and targets the next", () => {
    const eph = new Ephemeris(els, SUN_GM);
    const ship = new ShipController(STARTER_SHIP, eph, home.id, 0);
    const [a, b] = [near(1.15 * AU, "swallower").id, near(1.6 * AU, "swallower").id];
    ship.setVoyage([a, b]);
    expect(ship.target).toBe(a);
    expect(ship.voyage).toEqual([b]);
    // Arrive at the first stop with a light tank.
    const h = eph.stateAt(a, 100 * 86400);
    ship.dockedAt = null;
    ship.state = {
      t: 100 * 86400,
      r: [h.x, h.y, h.z],
      v: [h.vx, h.vy, h.vz],
      mass: STARTER_SHIP.dryMass + 1e4,
    };
    expect(ship.dock(a).ok).toBe(true);
    expect(ship.target).toBe(b);
    expect(ship.voyage).toEqual([]);
    expect(ship.propellant).toBeCloseTo(STARTER_SHIP.propellantCapacity, 0);
    // Choosing another target abandons the voyage.
    ship.setVoyage([b, a]);
    ship.setTarget(home.id);
    expect(ship.voyage).toEqual([]);
  });
});

describe("reach windows from the orbits as they are now", () => {
  const ports = new Uint8Array(els.length).fill(2);

  it("waits until the target leads by what a Hohmann transfer needs", () => {
    const a1 = AU;
    const a2 = 1.5 * AU;
    const leg = hohmann(a1, a2, 0);
    const n1 = Math.sqrt(SUN_GM / a1 ** 3);
    const n2 = Math.sqrt(SUN_GM / a2 ** 3);
    for (const l2 of [0, 1, 2, 3, 4, 5, 6]) {
      const w = windowWait(a1, 0, a2, l2, leg);
      expect(w).toBeGreaterThanOrEqual(0);
      if (w >= 0.5 * YEAR - 1) continue; // a later window: traded for Δv
      const lead = l2 + n2 * w - n1 * w;
      const need = Math.PI - n2 * leg.tof;
      const off = Math.atan2(Math.sin(lead - need), Math.cos(lead - need));
      expect(Math.abs(off)).toBeLessThan(1e-6);
    }
  });

  it("changes with the day: the same port has a window now and none a month on", () => {
    const at = (t: number) =>
      computeReach({ spec: STARTER_SHIP, elements: els, origin: home.id, propellant: 2e5, ports, t });
    const a = at(0);
    const b = at(30 * DAY);
    let differ = 0;
    for (let j = 0; j < els.length; j++)
      if (a.stops[j] === 0 && b.stops[j] === 0 && Math.abs(a.time[j]! - b.time[j]!) > 5 * DAY) differ++;
    expect(differ).toBeGreaterThan(50);
    // Phase-aware times stay within the mean estimate's bounds (wait ≤ half a year).
    const mean = computeReach({ spec: STARTER_SHIP, elements: els, origin: home.id, propellant: 2e5, ports });
    for (let j = 0; j < els.length; j++)
      if (a.stops[j] === 0) expect(a.time[j]!).toBeLessThanOrEqual(mean.time[j]! + 0.5 * YEAR + 1);
  });
});
