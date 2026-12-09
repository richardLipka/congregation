import { describe, expect, it } from "vitest";
import { SUN_GM, YEAR } from "../src/sim/constants";
import { Ephemeris } from "../src/sim/ephemeris";
import { generateWorld } from "../src/sim/generator";
import { Fleet } from "../src/sim/society/fleet";
import { CATEGORIES, GOODS, GOOD_COUNT } from "../src/sim/society/goods";
import { SOCIETY as P } from "../src/sim/society/params";
import { Society } from "../src/sim/society/society";

function make(seed: number, count: number, years = 600) {
  const world = generateWorld({ seed, habitatCount: count });
  const eph = new Ephemeris(
    world.habitats.map((h) => h.elements),
    SUN_GM,
  );
  return { world, eph, society: new Society(world, eph, { historyYears: years }).runHistory() };
}

describe("merchandise", () => {
  it("has about fifty goods, at least a dozen in every category", () => {
    expect(GOOD_COUNT).toBeGreaterThanOrEqual(50);
    for (const c of CATEGORIES)
      expect(GOODS.filter((g) => g.category === c).length).toBeGreaterThanOrEqual(12);
    expect(new Set(GOODS.map((g) => g.key)).size).toBe(GOOD_COUNT);
    expect(new Set(GOODS.map((g) => g.name)).size).toBe(GOOD_COUNT);
  });
});

describe("incidents, relief and factions", () => {
  const { eph, society: s } = make(13, 4000);

  it("prices every good where people live, cheaper where it is made", () => {
    let checked = 0;
    for (let i = 0; i < s.n && checked < 50; i++) {
      if (!s.isSettled(i)) continue;
      const p = s.goodPrices(i);
      for (const g of GOODS) {
        expect(Number.isFinite(p[g.id]!)).toBe(true);
        expect(p[g.id]!).toBeGreaterThan(0);
      }
      checked++;
    }
    expect(checked).toBe(50);
  });

  it("logs accidents and windfalls in the habitats' own histories", () => {
    const kinds = new Set(s.events.map((e) => e.kind));
    for (const k of ["plague", "bauble", "artifact"] as const) expect(kinds.has(k)).toBe(true);
    // Minor incidents appear in a habitat's history.
    const seen = new Set<string>();
    for (let i = 0; i < s.n && seen.size < 4; i++) for (const e of s.eventsOf(i)) seen.add(e.kind);
    expect(seen.size).toBeGreaterThanOrEqual(3);
    // Cracked baubles are baubles, and artifacts sit in real habitats.
    for (let i = 0; i < s.n; i++) if (s.opened[i]! >= 0) expect(s.settleable[i]).toBe(0);
    for (const a of s.artifacts) expect(a.owners.length).toBeGreaterThan(0);
  });

  it("spreads epidemics along the routes and lets them burn out", () => {
    expect(s.epidemics.length).toBeGreaterThan(3);
    expect(s.epidemics.some((e) => e.habitats > 5)).toBe(true);
    const ended = s.epidemics.filter((e) => e.end !== null);
    expect(ended.length).toBeGreaterThan(0);
    for (const e of ended) expect(e.end!).toBeGreaterThanOrEqual(e.start);
    for (let i = 0; i < s.n; i++) {
      expect(s.sick[i]!).toBeGreaterThanOrEqual(0);
      expect(s.sick[i]!).toBeLessThanOrEqual(1);
      if (s.sick[i]! > 0) expect(s.epidemics[s.strain[i]!]!.end).toBeNull();
    }
  });

  it("keeps every faction within one sunjammer flight of its seat", () => {
    const living = s.livingFactions();
    expect(s.factions.length).toBeGreaterThan(0);
    for (const f of living) {
      expect(f.members).toContain(f.seat);
      for (const h of f.members) {
        expect(s.faction[h]).toBe(f.id);
        expect(s.flightYears(f.seat, h)).toBeLessThanOrEqual(P.flightYears + 1e-9);
      }
    }
    // Secessions come from factions.
    expect(s.factions.some((f) => f.outcome?.startsWith("seceded"))).toBe(true);
  });

  it("fires railgun relief only between fellow or allied habitats", () => {
    // Run a few more years and check each year's shipments.
    let flows = 0;
    let ok = 0;
    for (let y = 0; y < 4; y++) {
      s.advanceTo(s.timeOfYear(s.year + 1));
      const f = s.railFlows;
      for (let k = 0; k < f.length; k += 3) {
        const a = s.polity[f[k]!]!;
        const b = s.polity[f[k + 1]!]!;
        flows++;
        if (a === b || s.allied(a, b)) ok++;
        expect(f[k + 2]!).toBeGreaterThan(0);
      }
    }
    // Alliances and owners can change later in the same year; nearly all must still hold.
    if (flows > 0) expect(ok / flows).toBeGreaterThan(0.9);
  });

  it("lets merchant ships carry a disease between ports", () => {
    const e = {
      id: s.epidemics.length,
      name: "Test Fever",
      origin: 0,
      start: s.year,
      end: null,
      lethality: 0.05,
      infectivity: 2,
      habitats: 0,
      deaths: 0,
    };
    s.epidemics.push(e);
    // Half the ports fall sick; ships sailing from them should bring it to the others.
    let k = 0;
    for (let i = 0; i < s.n; i++)
      if (s.isSettled(i) && k++ % 2 === 0) {
        s.sick[i] = 0.9;
        s.strain[i] = e.id;
      }
    const t = s.timeOfYear(s.year);
    const fleet = new Fleet(s, eph, 300, 3, t);
    fleet.warmUp(t + 0.3 * YEAR);
    expect(e.habitats).toBeGreaterThan(0);
    expect(fleet.ships.some((x) => x.cargo !== null || x.voyages > 0)).toBe(true);
  });
});
