import { describe, expect, it } from "vitest";
import { SUN_GM, YEAR } from "../src/sim/constants";
import { Ephemeris } from "../src/sim/ephemeris";
import { generateWorld } from "../src/sim/generator";
import { Society } from "../src/sim/society/society";

function make(seed: number, count: number, years?: number) {
  const world = generateWorld({ seed, habitatCount: count });
  const eph = new Ephemeris(
    world.habitats.map((h) => h.elements),
    SUN_GM,
  );
  return { world, society: new Society(world, eph, years ? { historyYears: years } : {}) };
}

describe("society history", () => {
  it("is deterministic for a seed", () => {
    const a = make(5, 1500, 250).society.runHistory();
    const b = make(5, 1500, 250).society.runHistory();
    expect(Array.from(a.pop)).toEqual(Array.from(b.pop));
    expect(a.events.map((e) => e.text)).toEqual(b.events.map((e) => e.text));
  });

  for (const seed of [13, 21]) {
    it(`spreads humans from the cradles and makes plausible politics (seed ${seed})`, () => {
      const { world, society: s } = make(seed, 3000);
      s.runHistory();
      const hs = world.habitats;

      // Settlement.
      let settled = 0;
      let settleable = 0;
      for (let i = 0; i < s.n; i++) {
        if (s.settleable[i]) settleable++;
        if (s.isSettled(i)) settled++;
        if (hs[i]!.type === "bauble") expect(s.isSettled(i)).toBe(false);
        expect(Number.isFinite(s.pop[i]!)).toBe(true);
        expect(s.pop[i]!).toBeGreaterThanOrEqual(0);
        expect(s.pop[i]!).toBeLessThanOrEqual(s.capacity[i]! * 1.01);
        const x = s.indices(i);
        for (const v of Object.values(x)) expect(v).toBeGreaterThanOrEqual(-1e-9);
      }
      expect(settled / settleable).toBeGreaterThan(0.6);

      // Every settled habitat traces its founders back to a cradle.
      const cradles = new Set(s.events.filter((e) => e.kind === "cradle").map((e) => e.habitats[0]!));
      expect(cradles.size).toBeGreaterThanOrEqual(3);
      for (let i = 0; i < s.n; i++) {
        if (s.settled[i]! < 0) continue;
        let h = i;
        for (let hop = 0; hop < s.n && s.founder[h]! >= 0; hop++) h = s.founder[h]!;
        expect(cradles.has(h)).toBe(true);
      }

      // Politics: several polities, alliances, wars that end in peace.
      const living = s.livingPolities();
      expect(living.length).toBeGreaterThanOrEqual(3);
      const members = new Map<number, number>();
      for (let i = 0; i < s.n; i++)
        if (s.isSettled(i)) members.set(s.polity[i]!, (members.get(s.polity[i]!) ?? 0) + 1);
      for (const p of living) expect(members.get(p.id)).toBe(p.members);
      expect(s.events.some((e) => e.kind === "alliance")).toBe(true);
      expect(s.wars.length).toBeGreaterThan(0);
      expect(s.wars.length).toBeLessThan(s.n / 2);
      const ended = s.wars.filter((w) => w.end !== null);
      expect(ended.length).toBeGreaterThan(0);
      for (const w of ended) expect(w.end!).toBeGreaterThanOrEqual(w.start);
      expect(s.events.filter((e) => e.kind === "peace").length).toBe(ended.length);

      // Colony and war voyages around the start of play are well formed.
      for (const v of s.traffic) {
        expect(v.arrive).toBeGreaterThan(v.depart);
        expect(v.arrive).toBeGreaterThan(0);
        expect(v.depart).toBeLessThan(2 * YEAR);
      }

      // Reputation between polities stays in range; the ownership log reproduces the present.
      const ps = living.slice(0, 20);
      for (const a of ps)
        for (const b of ps) {
          if (a === b) continue;
          for (const v of [s.trustOf(a.id, b.id), s.suspicionOf(a.id, b.id)]) {
            expect(v).toBeGreaterThanOrEqual(0);
            expect(v).toBeLessThanOrEqual(1);
          }
          expect(Math.abs(s.relation(a.id, b.id))).toBeLessThanOrEqual(1);
        }
      const now = s.ownersAt(s.year + 1);
      for (let i = 0; i < s.n; i++) expect(now[i]).toBe(s.isSettled(i) ? s.polity[i] : -1);
      expect(s.stats.length).toBe(s.config.historyYears);
      expect(s.stats.at(-1)!.polities).toBe(living.length);
    }, 30_000);
  }

  it("restores from a snapshot and continues identically", () => {
    const a = make(9, 1200, 200).society.runHistory();
    const { world, society: fresh } = make(9, 1200, 200);
    void fresh;
    const json = JSON.stringify(a.toSnapshot());
    const eph = new Ephemeris(
      world.habitats.map((h) => h.elements),
      SUN_GM,
    );
    const b = Society.restore(world, eph, JSON.parse(json));
    expect(JSON.stringify(b.toSnapshot())).toBe(json);
    expect(b.ownersAt(150)).toEqual(a.ownersAt(150));
    a.advanceTo(3.5 * YEAR);
    b.advanceTo(3.5 * YEAR);
    expect(Array.from(b.pop)).toEqual(Array.from(a.pop));
    expect(b.events.length).toBe(a.events.length);
    // A history from another world is rejected.
    const other = generateWorld({ seed: 10, habitatCount: 1200 });
    expect(() => Society.restore(other, eph, JSON.parse(json))).toThrow();
  });

  it("keeps running with the game clock", () => {
    const s = make(3, 800, 120).society.runHistory();
    expect(s.year).toBe(120);
    expect(s.advanceTo(0.5 * YEAR)).toBe(false);
    expect(s.advanceTo(2.2 * YEAR)).toBe(true);
    expect(s.year).toBe(122);
    expect(s.yearAt(0)).toBe(120);
  });
});
