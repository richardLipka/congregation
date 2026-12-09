import { describe, expect, it } from "vitest";
import { SUN_GM, YEAR } from "../src/sim/constants";
import { Ephemeris } from "../src/sim/ephemeris";
import { generateWorld } from "../src/sim/generator";
import { Fleet } from "../src/sim/society/fleet";
import { generateHistory, launchFleet, restoreHistory } from "../src/sim/society/history";
import { Reputation } from "../src/sim/society/reputation";
import { Society } from "../src/sim/society/society";

function society(seed: number, count: number) {
  const world = generateWorld({ seed, habitatCount: count });
  const eph = new Ephemeris(
    world.habitats.map((h) => h.elements),
    SUN_GM,
  );
  return { world, eph, society: new Society(world, eph, { historyYears: 300 }).runHistory() };
}

describe("merchant fleet", () => {
  const { world, eph, society: s } = society(4, 2500);

  it("trades between welcoming ports within easy reach, deterministically", () => {
    const a = launchFleet(s, eph, 4, 300);
    const b = launchFleet(new Society(world, eph, { historyYears: 300 }).runHistory(), eph, 4, 300);
    expect(JSON.stringify(b.toSnapshot())).toBe(JSON.stringify(a.toSnapshot()));
    expect(a.ships).toHaveLength(300);
    const sailing = a.voyages();
    expect(sailing.length).toBeGreaterThan(100);
    expect(a.ships.reduce((n, x) => n + x.voyages, 0)).toBeGreaterThan(50);
    for (const v of sailing) {
      expect(v.arrive).toBeGreaterThan(v.depart);
      expect(v.arrive - v.depart).toBeLessThan(0.5 * YEAR);
      expect(s.isSettled(v.to)).toBe(true);
      expect(v.ship).toBeGreaterThanOrEqual(0);
    }
    for (const x of a.ships) if (x.at >= 0) expect(x.voyage).toBeNull();
    // Buying and selling moved prices somewhere.
    expect(s.marketShift!.some((v) => v !== 0)).toBe(true);
  });

  it("keeps sailing with the game clock and survives a snapshot", () => {
    const s2 = Society.restore(world, eph, JSON.parse(JSON.stringify(s.toSnapshot())));
    const f = launchFleet(s, eph, 7, 200);
    const g = Fleet.restore(s2, eph, JSON.parse(JSON.stringify(f.toSnapshot())));
    f.advanceTo(0.2 * YEAR);
    g.advanceTo(0.2 * YEAR);
    expect(g.ships.map((x) => x.at)).toEqual(f.ships.map((x) => x.at));
    expect(f.ships.some((x) => x.voyages > 1)).toBe(true);
  });
});

describe("stored world history", () => {
  it("round-trips society and fleet and refuses other worlds", () => {
    const world = generateWorld({ seed: 6, habitatCount: 800 });
    const eph = new Ephemeris(
      world.habitats.map((h) => h.elements),
      SUN_GM,
    );
    const h = JSON.parse(JSON.stringify(generateHistory(world, eph)));
    const { society, fleet } = restoreHistory(world, eph, h);
    expect(society.year).toBe(society.config.historyYears);
    expect(fleet.ships.length).toBe(1500);
    const other = generateWorld({ seed: 6, habitatCount: 801 });
    expect(() => restoreHistory(other, eph, h)).toThrow();
  }, 60_000);
});

describe("player reputation", () => {
  const { society: s } = society(4, 2500);
  const home = s.livingPolities().sort((a, b) => b.members - a.members)[0]!.capital;
  const rep = new Reputation(home);
  const flag = rep.flag(s);

  it("trusts its own and refuses enemies", () => {
    expect(rep.standing(s, flag, 0).label).toBe("Honoured");
    for (const w of s.warsOf(flag)) {
      const enemy = w.attackers.includes(flag) ? w.defenders[0]! : w.attackers[0]!;
      if (s.polities[enemy]!.extinct !== null) continue;
      expect(rep.standing(s, enemy, 0).welcome).toBe(false);
      expect(rep.canDock(s, s.polities[enemy]!.capital, 0)).toBe(false);
    }
  });

  it("docking earns the host's trust, which fades", () => {
    const other = s.livingPolities().find((p) => p.id !== flag && !s.atWar(p.id, flag))!;
    const before = rep.standing(s, other.id, 0).trust;
    rep.onDock(s, other.capital, 0);
    const after = rep.standing(s, other.id, 0).trust;
    expect(after).toBeGreaterThan(before);
    const later = rep.standing(s, other.id, 20 * YEAR).trust;
    expect(later).toBeLessThan(after);
    expect(later).toBeCloseTo(before, 2);
  });
});
