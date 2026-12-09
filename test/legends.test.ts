import { describe, expect, it } from "vitest";
import { SUN_GM } from "../src/sim/constants";
import { Ephemeris } from "../src/sim/ephemeris";
import { generateWorld } from "../src/sim/generator";
import { graftName, popCode, popOf } from "../src/sim/society/chronicle";
import { GOODS } from "../src/sim/society/goods";
import { Society, TALLY } from "../src/sim/society/society";

function make(seed: number, count: number) {
  const world = generateWorld({ seed, habitatCount: count });
  const eph = new Ephemeris(
    world.habitats.map((h) => h.elements),
    SUN_GM,
  );
  return { world, society: new Society(world, eph).runHistory() };
}

describe("ship parts and bones", () => {
  it("sells a dozen ship parts and a dozen bones, graded by reach", () => {
    const parts = GOODS.filter((g) => g.category === "parts");
    const bones = GOODS.filter((g) => g.category === "bones");
    expect(parts.length).toBeGreaterThanOrEqual(12);
    expect(bones.length).toBeGreaterThanOrEqual(12);
    for (const b of bones) expect(b.reach).toBeGreaterThan(0);
    // Dearer bones hear farther.
    const byValue = [...bones].sort((a, b) => a.value - b.value);
    for (let k = 1; k < byValue.length; k++)
      expect(byValue[k]!.reach!).toBeGreaterThanOrEqual(byValue[k - 1]!.reach!);
  });

  it("codes population on a log scale within a step", () => {
    for (const p of [0, 1, 37, 5000, 2.4e6, 9e8]) {
      const back = popOf(popCode(p));
      if (p === 0) expect(back).toBe(0);
      else expect(Math.abs(Math.log(back / p))).toBeLessThan(0.05);
    }
    expect(graftName("Wenlidell Wheel", "Dunmar")).toBe("Dunlidell Wheel");
  });
});

describe("legends of the Occupation", () => {
  const { society: s } = make(13, 4000);

  it("keeps a decadal record of every settled habitat", () => {
    let checked = 0;
    for (let i = 0; i < s.n && checked < 40; i++) {
      if (!s.isSettled(i) || s.settled[i]! > 500 || s.pop[i]! < 100) continue;
      const r = s.recordOf(i);
      expect(r.length).toBeGreaterThan(5);
      for (let k = 1; k < r.length; k++) expect(r[k]!.year).toBeGreaterThan(r[k - 1]!.year);
      // The last decade's record is the habitat as it was at year 600.
      const last = r.find((x) => x.year === 600)!;
      expect(Math.abs(Math.log(last.pop / s.pop[i]!))).toBeLessThan(0.06);
      checked++;
    }
    expect(checked).toBe(40);
  });

  it("gives every living polity a head of state, with a line of succession", () => {
    for (const p of s.livingPolities()) {
      expect(p.head).toBeGreaterThanOrEqual(0);
      const h = s.figures[p.head]!;
      expect(h.died).toBeNull();
      expect(h.office![0]).toBe(p.id);
      expect(p.rulers.at(-1)).toBe(p.head);
      // Rulers follow one another in time.
      for (let k = 1; k < p.rulers.length; k++)
        expect(s.figures[p.rulers[k]!]!.office![1]).toBeGreaterThanOrEqual(
          s.figures[p.rulers[k - 1]!]!.office![1],
        );
    }
    expect(s.figures.length).toBeGreaterThan(500);
    expect(s.figures.length).toBeLessThan(20_000);
    const roles = new Set(s.figures.map((f) => f.role));
    for (const r of ["head", "captain", "breaker", "restorer"] as const) expect(roles.has(r)).toBe(true);
    expect(s.events.some((e) => e.kind === "succession")).toBe(true);
    // The dead died of age at their span, or earlier by violence.
    for (const f of s.figures) if (f.died !== null) expect(f.died).toBeLessThanOrEqual(f.span);
  });

  it("contests some successions, and claimants raise factions", () => {
    const claims = s.figures.filter(
      (f) => f.role === "claimant" || f.deeds.some((d) => d[1].startsWith("claimed")),
    );
    expect(claims.length).toBeGreaterThan(0);
    expect(s.events.some((e) => e.kind === "succession" && e.text.includes("claims the office"))).toBe(true);
  });

  it("groups famines into collections and tells who fed the hungry", () => {
    const famines = s.episodes.filter((e) => e.kind === "famine");
    expect(famines.length).toBeGreaterThan(20);
    for (const e of famines) {
      expect(e.habitats).toBeGreaterThan(0);
      if (e.end !== null) expect(e.open).toEqual([]);
    }
    expect(famines.some((e) => e.helpers.length > 0)).toBe(true);
    // Habitats remember them in their own history.
    let lines = 0;
    for (let i = 0; i < s.n && lines < 5; i++)
      for (const e of s.eventsOf(i)) if (e.kind === "famine" && e.text.startsWith("Famine:")) lines++;
    expect(lines).toBeGreaterThan(0);
    expect(s.episodes.some((e) => e.kind === "flare")).toBe(true);
  });

  it("gives wars a cause, and remembered wrongs start some of them", () => {
    for (const w of s.wars) expect(w.cause.length).toBeGreaterThan(5);
    expect(s.wars.some((w) => w.cause.startsWith("to avenge"))).toBe(true);
    const held = s.livingPolities().filter((p) => s.grudgesOf(p.id).length > 0);
    expect(held.length).toBeGreaterThan(0);
    for (const p of held) for (const g of s.grudgesOf(p.id)) expect(s.grudgeText(g)).toMatch(/\w/);
    expect(s.livingPolities().some((p) => p.tally[TALLY.taken]! > 0)).toBe(true);
  });

  it("renames some conquered habitats and keeps their old names", () => {
    expect(s.renames.length).toBeGreaterThan(0);
    const [h, year, name] = s.renames[0]!;
    expect(s.nameAt(h, year)).toBe(name);
    expect(s.nameAt(h, year - 1)).not.toBe(name);
    expect(s.formerNames(h).length).toBeGreaterThan(0);
    expect(s.eventsOf(h).some((e) => e.kind === "rename")).toBe(true);
  });

  it("earns habitats epithets and picks out their notable events", () => {
    let named = 0;
    for (let i = 0; i < s.n; i++) if (s.epithetOf(i)) named++;
    expect(named).toBeGreaterThan(20);
    let notable = 0;
    for (let i = 0; i < s.n && notable < 10; i++) if (s.notableOf(i).length) notable++;
    expect(notable).toBe(10);
  });
});
