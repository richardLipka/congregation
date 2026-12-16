import { describe, expect, it } from "vitest";
import { augurReadings, crewLost, engineOpenings, enlist } from "../src/hist/crewing";
import { HistoryEngine } from "../src/hist/engine";
import { FAMILY, GIVEN } from "../src/hist/names";
import { SUN_GM } from "../src/sim/constants";
import { Ephemeris } from "../src/sim/ephemeris";
import { generateWorld } from "../src/sim/generator";
import { crewed } from "../src/sim/ship/controller";
import { ShipsCompany, candidates, crewing, firstCrew, type Hand } from "../src/sim/ship/crew";
import { fittingTotals, lifeSupport } from "../src/sim/ship/parts";
import { STARTER_SHIP, ionPower } from "../src/sim/ship/spec";

const totals = fittingTotals(STARTER_SHIP.design!.fittings!);
const sail = STARTER_SHIP.sail.area;
const plant = ionPower(STARTER_SHIP.ion);

function company(): ShipsCompany {
  const c = new ShipsCompany(1000, 6000);
  c.takeOn(firstCrew(7, 3, 1000, totals, sail, plant));
  c.stores = totals.stores;
  return c;
}

describe("the ship's company", () => {
  it("offers the same hands in a port in a month, augurs mostly by the baubles", () => {
    const a = candidates(1, 5, "rock", 400);
    expect(a.length).toBeGreaterThanOrEqual(5);
    expect(a.length).toBeLessThanOrEqual(9);
    expect(candidates(1, 5, "rock", 410)).toEqual(a);
    expect(candidates(1, 5, "rock", 440)).not.toEqual(a);
    const count = (kind: "rock" | "bauble") => {
      let n = 0;
      for (let m = 0; m < 300; m++)
        n += candidates(1, 9, kind, m * 30).filter((h) => h.role === "augur").length;
      return n;
    };
    expect(count("bauble")).toBeGreaterThan(4 * count("rock"));
    for (const h of a) {
      expect(h.name).toMatch(/^\S+ \S+/);
      expect(h.craft).toBeGreaterThanOrEqual(2);
      expect(h.craft).toBeLessThanOrEqual(20);
    }
  });

  it("a first crew works the starter ship fully; too few hands work the sail less well", () => {
    const c = company();
    const w = crewing(c.hands, totals, sail, plant);
    expect(w.short).toEqual([]);
    expect(w.sail).toBe(1);
    expect(w.ion).toBe(1);
    expect(c.aboard).toBeLessThanOrEqual(totals.berths);
    const fewer = c.hands.filter((h) => h.role !== "sailhand");
    const v = crewing(fewer, totals, sail, plant);
    expect(v.short).toContain("sailhand");
    expect(v.sail).toBeCloseTo(0.4, 6);
    const s = crewed(STARTER_SHIP, { sail: v.sail, ion: 1 });
    expect(s.sail.efficiency).toBeCloseTo(STARTER_SHIP.sail.efficiency * 0.4, 9);
    expect(s.ion.thrust).toBe(STARTER_SHIP.ion.thrust);
  });

  it("eats the stores at sea, not in port, and pays wages monthly", () => {
    const c = company();
    const daily = lifeSupport(totals, c.aboard).daily;
    const s0 = c.stores;
    const p0 = c.purse;
    c.advance(1010, { totals, docked: 3 });
    expect(c.stores).toBe(s0);
    c.advance(1040, { totals, docked: null });
    expect(c.stores).toBeCloseTo(s0 - 30 * daily, 3);
    expect(c.purse).toBe(p0 - c.wages());
    expect(c.arrears).toBe(0);
  });

  it("an empty purse leaves wages owed and morale falls; unhappy hands desert in port", () => {
    const c = company();
    c.advance(1060, { totals, docked: 3 });
    const happy = c.morale();
    c.purse = 0;
    c.advance(1250, { totals, docked: null });
    expect(c.arrears).toBeGreaterThan(0);
    expect(c.morale()).toBeLessThan(happy - 0.1);
    for (const h of c.hands) h.morale = 0.02;
    const n = c.hands.length;
    const gone = c.arrive(11, 7);
    expect(gone.length).toBeGreaterThan(0);
    expect(c.hands.length).toBe(n - gone.length);
    expect(c.takeLost().every((l) => l.cause === "deserted")).toBe(true);
  });

  it("without stores health fails and hands die", () => {
    const c = company();
    c.stores = 0;
    c.advance(1200, { totals, docked: null });
    const lost = c.takeLost();
    expect(lost.length).toBeGreaterThan(0);
    expect(lost[0]!.cause).toMatch(/^died aboard/);
    expect(c.log.some((e) => e.kind === "bad")).toBe(true);
  });

  it("hires into free berths only, paying half a month in advance", () => {
    const c = company();
    const offers = candidates(3, 4, "cylinder", 1000);
    const p0 = c.purse;
    const berths = c.aboard + 2;
    let hired = 0;
    for (const h of offers) if (c.hire(h, berths) === null) hired++;
    expect(hired).toBe(2);
    expect(c.purse).toBeLessThan(p0);
    if (hired) expect(c.hire(offers[0]!, 99)).toBe("already signed on");
    expect(c.hire({ ...offers[0]!, key: "x" } as Hand, c.aboard)).toBe("no free berth");
  });

  it("buys stores up to the purse", () => {
    const c = company();
    c.stores = 0;
    c.purse = 50;
    const cost = c.buyStores(totals.stores, 20);
    expect(cost).toBeLessThanOrEqual(50);
    expect(c.stores).toBeCloseTo((50 / 20) * 1000, 0);
  });
});

describe("the crew in the live world", () => {
  const world = generateWorld({ seed: 13, habitatCount: 600 });
  const eph = new Ephemeris(
    world.habitats.map((h) => h.elements),
    SUN_GM,
  );
  const e = new HistoryEngine(world, eph, { years: 60 });
  e.run();

  it("hands become people of the world; their losses enter the chronicle", () => {
    const home = world.habitats.findIndex((_, k) => e.owner[k]! >= 0);
    const cap = e.createCaptain(home);
    expect(cap).toBeGreaterThanOrEqual(0);
    const r = enlist(e, {
      key: "1",
      name: `${GIVEN[1]} ${FAMILY[2]}`,
      born: e.day - 30 * 365,
      home,
      traits: ["bold"],
      role: "sailhand",
    });
    expect(r.person).toBeGreaterThan(cap);
    expect(e.people.alive(r.person)).toBe(true);
    expect(e.people.plainName(r.person).startsWith(`${GIVEN[1]} `)).toBe(true);
    const before = e.events.length;
    crewLost(e, r.person, "died", home, `${r.name}, sail hand, died aboard`);
    expect(e.people.alive(r.person)).toBe(false);
    expect(e.events.length).toBe(before + 1);
    expect(e.events[e.events.length - 1]!.people).toContain(r.person);
  });

  it("the augur reads periods from the openings seen, more with craft", () => {
    const read = (craft: number) =>
      augurReadings(engineOpenings(e), e.baubles.hab, e.baubles.openSince, e.day, craft);
    const novice = read(2);
    const master = read(20);
    expect(master.length).toBe(e.baubles.count);
    const known = (rs: typeof master) => rs.filter((x) => x.period > 0).length;
    expect(known(master)).toBeGreaterThan(0);
    expect(known(master)).toBeGreaterThanOrEqual(known(novice));
    for (const x of master) if (x.next >= 0) expect(x.next).toBeGreaterThan(e.day - 1);
  });
});
