import { describe, expect, it } from "vitest";
import { FITTINGS, MAX_CREW, fittingTotals, lifeSupport, radiatorFlux } from "../src/sim/ship/parts";
import { rate } from "../src/sim/ship/ratings";
import { SHIP_PRESETS, STARTER_DESIGN, massBreakdown, type ShipDesign } from "../src/sim/ship/spec";

const withFit = (d: ShipDesign, change: Record<string, number>): ShipDesign => {
  const fittings = { ...d.fittings };
  for (const [k, n] of Object.entries(change)) fittings[k] = (fittings[k] ?? 0) + n;
  return { ...d, fittings };
};

describe("ship fittings and ratings", () => {
  it("lets every ready-made design sail with a crew of at most twenty", () => {
    for (const p of SHIP_PRESETS) {
      const r = rate(p.design);
      expect(r.faults, p.label).toEqual([]);
      expect(r.crew.total).toBeLessThanOrEqual(MAX_CREW);
      expect(r.crew.total).toBeGreaterThanOrEqual(6);
      expect(r.mass.hull).toBeGreaterThanOrEqual(0);
      expect(r.heat.cruiseMargin, p.label).toBeGreaterThan(0);
    }
  });

  it("keeps the starter at 400 t dry, its fittings inside that mass", () => {
    const m = massBreakdown(STARTER_DESIGN);
    expect(m.dry).toBeCloseTo(4e5, 3);
    expect(m.frame + m.fittings).toBeGreaterThan(1e5);
  });

  it("sheds about 6 kW/m² from a radiator at 500 K", () => {
    expect(radiatorFlux(500) / 1000).toBeCloseTo(6.0, 1);
    expect(radiatorFlux(700) / radiatorFlux(500)).toBeCloseTo(3.84, 1);
  });

  it("makes heat the limit of a starter with more guns, and sinks set how long it can fire", () => {
    const one = rate(STARTER_DESIGN);
    expect(one.guns.limit).toBe("cadence");
    const four = rate(withFit(STARTER_DESIGN, { gun: 3, cabin: 1 }));
    expect(four.guns.limit).toBe("heat");
    expect(four.guns.sustained).toBeLessThan(four.guns.cadence);
    expect(four.guns.burst).toBeGreaterThan(60);
    const sinks = rate(withFit(STARTER_DESIGN, { gun: 3, cabin: 1, sink: 4 }));
    expect(sinks.guns.burst).toBeGreaterThan(2 * four.guns.burst);
    const cooled = rate(withFit(STARTER_DESIGN, { gun: 3, cabin: 1, hotRadiator: 2 }));
    expect(cooled.guns.weight).toBeGreaterThan(four.guns.weight);
    // Guns and radiators weigh: the sail pushes less.
    expect(cooled.flight.sail).toBeLessThan(one.flight.sail);
  });

  it("needs a gunner, and a berth for them", () => {
    const r = rate(withFit(STARTER_DESIGN, { gun: 3 }));
    expect(r.crew.needed.gunner).toBe(2);
    expect(r.faults.join()).toMatch(/berths/);
  });

  it("stretches the stores by closing the loops", () => {
    const t = fittingTotals(STARTER_DESIGN.fittings!);
    const closed = lifeSupport(t, 9);
    const open = lifeSupport(fittingTotals({ ...STARTER_DESIGN.fittings, airplant: 0, recycler: 0 }), 9);
    expect(closed.airClosed && closed.waterClosed).toBe(true);
    expect(closed.days).toBeGreaterThan(5 * open.days);
  });

  it("raises comfort with cabins, a galley and a spun ring", () => {
    const base = rate(STARTER_DESIGN).comfort.comfort;
    expect(rate(withFit(STARTER_DESIGN, { ring: 1 })).comfort.comfort).toBeGreaterThan(base + 0.1);
    expect(rate(withFit(STARTER_DESIGN, { galley: -1 })).comfort.comfort).toBeLessThan(base);
  });

  it("sails slower laden, and big holds cost sail", () => {
    const r = rate(STARTER_DESIGN);
    expect(r.flight.sailLaden).toBeLessThan(r.flight.sail);
    const hauler = rate(withFit(STARTER_DESIGN, { hold: 6 }));
    expect(hauler.cargo.volume).toBe(r.cargo.volume + 300);
    expect(hauler.flight.sailLaden).toBeLessThan(r.flight.sailLaden);
  });

  it("carries one augur and one bone reader on the bauble-cracker", () => {
    const cracker = SHIP_PRESETS.find((p) => p.label === "Bauble-cracker")!;
    const r = rate(cracker.design);
    expect(r.crew.needed.augur).toBe(1);
    expect(r.crew.needed.boneReader).toBe(1);
    expect(r.comfort.comfort).toBeGreaterThan(rate(STARTER_DESIGN).comfort.comfort);
  });

  it("has unique fitting keys", () => {
    expect(new Set(FITTINGS.map((f) => f.key)).size).toBe(FITTINGS.length);
  });
});
