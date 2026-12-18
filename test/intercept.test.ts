import { describe, expect, it } from "vitest";
import { Contacts, IDENTIFY_RANGE, sailOf, seenWithin, uncertainty } from "../src/contacts";
import type { Game } from "../src/game";
import { tOfDay } from "../src/hist/calendar";
import { AU, DAY, SUN_GM } from "../src/sim/constants";
import { Ephemeris } from "../src/sim/ephemeris";
import { stateAt, type OrbitalElements } from "../src/sim/kepler";
import { FLYBY_RANGE } from "../src/sim/nav/autopilot";
import { bodyState, voyageBody, type Body } from "../src/sim/nav/bodies";
import { computePorkchop, defaultWindow, suggestRoutes, type PorkchopRequest } from "../src/sim/nav/porkchop";
import { ShipController, type ContactTarget } from "../src/sim/ship/controller";
import { STARTER_SHIP } from "../src/sim/ship/spec";

const circ = (a: number, m0: number): OrbitalElements => ({ a, e: 0, i: 0, raan: 0, argp: 0, m0 });
const home = circ(1.0 * AU, 0);
const portA = circ(1.05 * AU, 0.25);
const portB = circ(1.35 * AU, 1.2);
const dep = 20 * DAY;
const arr = 260 * DAY;
const merchant = voyageBody(portA, portB, dep, arr);

const dist = (a: number[], b: number[]) => Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!);
const orbitR = (e: OrbitalElements, t: number) => {
  const s = stateAt(e, SUN_GM, t);
  return [s.x, s.y, s.z];
};

function plan(goal: "rendezvous" | "flyby") {
  const origin: Body = { kind: "orbit", elements: home };
  const w = defaultWindow(origin, merchant, 0);
  const end = arr - DAY;
  const req: PorkchopRequest = {
    spec: STARTER_SHIP,
    mass: STARTER_SHIP.dryMass + STARTER_SHIP.propellantCapacity,
    origin,
    target: merchant,
    depStart: 0,
    depEnd: 120 * DAY,
    tofMin: 30 * DAY,
    tofMax: Math.min(w.tofMax, end - 120 * DAY),
    nDep: 24,
    nTof: 24,
    ...(goal === "flyby" ? { goal } : {}),
  };
  return suggestRoutes(computePorkchop(req), "ion");
}

describe("another sunjammer as a target", () => {
  it("a voyage body rides its port, flies the arc and ends in its destination's orbit", () => {
    expect(dist(bodyState(merchant, 5 * DAY).r, orbitR(portA, 5 * DAY))).toBeLessThan(1);
    expect(dist(bodyState(merchant, dep).r, orbitR(portA, dep))).toBeLessThan(1e3);
    expect(dist(bodyState(merchant, arr - 1).r, orbitR(portB, arr))).toBeLessThan(1e5);
    expect(dist(bodyState(merchant, arr + 9 * DAY).r, orbitR(portB, arr + 9 * DAY))).toBeLessThan(1);
    // Continuous along the arc.
    const a = bodyState(merchant, 100 * DAY);
    const b = bodyState(merchant, 100 * DAY + 3600);
    expect(dist(a.r, b.r)).toBeCloseTo(Math.hypot(...a.v) * 3600, -4);
  });

  it("plans a rendezvous with it and a cheaper flyby past it", () => {
    const meet = plan("rendezvous").filter((r) => r.result.success);
    const pass = plan("flyby").filter((r) => r.result.success);
    expect(meet.length).toBeGreaterThan(0);
    expect(pass.length).toBeGreaterThan(0);
    for (const r of meet) {
      const o = bodyState(merchant, r.result.endTime);
      expect(dist(r.result.end.r, o.r)).toBeLessThan(1e8);
      expect(r.result.endTime).toBeLessThan(arr);
    }
    const p = pass[0]!.result;
    expect(p.closest!.distance).toBeLessThanOrEqual(FLYBY_RANGE);
    expect(p.closest!.speed).toBeGreaterThan(200);
    const cheapest = (rs: typeof meet) => Math.min(...rs.map((r) => r.result.propellantUsed));
    expect(cheapest(pass)).toBeLessThan(cheapest(meet));
  }, 60_000);

  it("keeps station after the rendezvous and comes into port with it", () => {
    const route = plan("rendezvous").find((r) => r.result.success)!;
    const eph = new Ephemeris([home, portA, portB], SUN_GM);
    const ship = new ShipController(STARTER_SHIP, eph, 0, 0);
    const c: ContactTarget = { key: "7:1", id: 7, name: "Gull", body: merchant, to: 2, arrive: arr };
    const met: string[] = [];
    ship.onIntercept = (_, goal) => met.push(goal);
    ship.setContact(c);
    ship.engageIntercept(route, c, "rendezvous");
    // One step far past the end of the route (high warp): station is kept from the end on.
    ship.advance(route.result.endTime + 5 * DAY);
    expect(met).toEqual(["rendezvous"]);
    expect(ship.formation?.goal).toBe("rendezvous");
    expect(ship.plan.segments).toEqual([]);
    expect(dist(ship.state.r, bodyState(merchant, route.result.endTime + 5 * DAY).r)).toBeLessThan(1e4);
    const t = route.result.endTime + 10 * DAY;
    ship.advance(t);
    expect(dist(ship.state.r, bodyState(merchant, t).r)).toBeLessThan(1e4);
    ship.advance(arr + DAY);
    expect(ship.formation).toBeNull();
    expect(ship.dockedAt).toBe(2);
  }, 60_000);

  it("breaks off and coasts on", () => {
    const route = plan("rendezvous").find((r) => r.result.success)!;
    const eph = new Ephemeris([home, portA, portB], SUN_GM);
    const ship = new ShipController(STARTER_SHIP, eph, 0, 0);
    const c: ContactTarget = { key: "7:1", id: 7, name: "Gull", body: merchant, to: 2, arrive: arr };
    ship.engageIntercept(route, c, "shadow");
    ship.advance(route.result.endTime + DAY);
    expect(ship.formation?.goal).toBe("shadow");
    const t = route.result.endTime + 2 * DAY;
    ship.advance(t);
    const gap = dist(ship.state.r, bodyState(merchant, t).r);
    expect(gap).toBeGreaterThan(1e6);
    ship.breakOff();
    expect(ship.formation).toBeNull();
    ship.advance(t + 30 * DAY);
    expect(ship.dockedAt).toBeNull();
  }, 60_000);
});

describe("contacts", () => {
  it("bigger sails in more sunlight are seen farther", () => {
    expect(seenWithin(AU, 4.8e8, AU)).toBeCloseTo(2 * AU, 0);
    expect(seenWithin(AU, 1.2e8, 0.5 * AU)).toBeCloseTo(2 * AU, 0);
    expect(sailOf(600)).toBeCloseTo(1.2e8, -3);
    expect(sailOf(4000)).toBeGreaterThan(sailOf(200));
  });

  // A tiny world: the ship at home, one merchant under way from port A to port B.
  function world(at: number | null) {
    const day0 = 0;
    const habitats = [home, portA, portB].map((elements, k) => ({ elements, name: `H${k}` }));
    const eph = new Ephemeris([home, portA, portB], SUN_GM);
    const ship = new ShipController(STARTER_SHIP, eph, at ?? 0, tOfDay(day0));
    if (at === null) ship.dockedAt = null;
    const m = { id: 7, name: "Gull", polity: 0, home: 1, at: -1, from: 1, to: 2, dep: 0, arr: 0, hold: 600 };
    const game = {
      clock: { t: 0 },
      ship,
      world: { habitats },
      company: { hands: [{ role: "navigator", craft: 10 }] },
      live: { state: { ships: [m] } },
    } as unknown as Game;
    return { game, m };
  }

  it("tracks a ship on the instruments, its error growing out of sight; the harbour names ships", () => {
    const { game, m } = world(null);
    const d0 = 290_000; // a history day near the game's present
    m.dep = d0;
    m.arr = d0 + 240;
    const t0 = tOfDay(d0 + 10);
    const voyage = voyageBody(portA, portB, tOfDay(m.dep), tOfDay(m.arr));
    // Put our ship 0.1 AU from the merchant.
    const p = bodyState(voyage, t0).r;
    game.ship.state = { ...game.ship.state, t: t0, r: [p[0] + 0.1 * AU, p[1], p[2]] };
    game.clock.t = t0;
    const cs = new Contacts();
    cs.update(game);
    const c = cs.list()[0]!;
    expect(c.inRange).toBe(true);
    expect(c.named).toBe(false);
    expect(c.distance).toBeCloseTo(0.1 * AU, -6);
    // Tracked for days: a small error that grows once it is out of range.
    for (let k = 1; k <= 48; k++) {
      game.clock.t = t0 + k * 3600;
      game.ship.state = { ...game.ship.state, t: game.clock.t, r: [...bodyState(voyage, game.clock.t).r] };
      game.ship.state.r[0] += 0.1 * AU;
      cs.update(game);
    }
    expect(c.tracked).toBeGreaterThan(1.9 * DAY);
    const now = game.clock.t;
    expect(uncertainty(c, now)).toBeLessThan(5e5);
    expect(uncertainty(c, now + 30 * DAY)).toBeGreaterThan(uncertainty(c, now));
    // Close enough to see the hull.
    game.clock.t = now + 3600;
    const q = bodyState(voyage, game.clock.t).r;
    game.ship.state = { ...game.ship.state, t: game.clock.t, r: [q[0] + 0.5 * IDENTIFY_RANGE, q[1], q[2]] };
    cs.update(game);
    expect(c.identified).toBe(true);
    expect(c.named).toBe(true);
  });

  it("in port the harbour reports a ship that left it, by name", () => {
    const { game, m } = world(1);
    m.dep = 290_000;
    m.arr = 290_240;
    game.clock.t = tOfDay(m.dep + 5);
    game.ship.state = { ...game.ship.state, t: game.clock.t, r: [50 * AU, 0, 0] };
    const cs = new Contacts();
    cs.update(game);
    const c = cs.list()[0]!;
    expect(c.source).toBe("report");
    expect(c.named).toBe(true);
    expect(c.inRange).toBe(false);
    expect(uncertainty(c, game.clock.t)).toBeGreaterThan(1e9);
  });
});
