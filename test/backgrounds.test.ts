import { existsSync, readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { beforeAll, describe, expect, it } from "vitest";
import { unpackArrays } from "../src/hist/record";
import type { HistoryIndex } from "../src/hist/record";
import { HistoryReplay } from "../src/hist/replay";
import { generateWorld } from "../src/sim/generator";
import { drawBackground, type Background, type PastWorld } from "../src/sim/ship/background";
import {
  ShipsCompany,
  candidates,
  firstCrew,
  termsOf,
  type Hand,
  type HabitatKind,
} from "../src/sim/ship/crew";
import { fittingTotals } from "../src/sim/ship/parts";
import { portPeople } from "../src/sim/port/people";
import { STARTER_SHIP, ionPower } from "../src/sim/ship/spec";

const DIR = "public/history/w13-10000";
const YEAR = 365.25;
let rp: HistoryReplay;
let world: ReturnType<typeof generateWorld>;
let past: PastWorld;

/**
 * The recorded history of the default world is not kept in git: CI makes it in its history job and
 * runs these tests in the e2e job (REQUIRE_HISTORY=1); without it they are skipped.
 */
const HAVE = existsSync(`${DIR}/index.json`);
if (process.env.REQUIRE_HISTORY && !HAVE) throw new Error(`no recorded history at ${DIR}`);

beforeAll(() => {
  if (!HAVE) return;
  const index = JSON.parse(readFileSync(`${DIR}/index.json`, "utf8")) as HistoryIndex;
  const bin = gunzipSync(readFileSync(`${DIR}/history.bin.gz`));
  const arrays = unpackArrays(
    index.sections,
    bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength),
  );
  rp = new HistoryReplay({ index, arrays });
  world = generateWorld({ seed: index.seed, habitatCount: index.count });
  // Merchants of today: a few per settled habitat's lanes (the live world's fleet is not in the record).
  const ships: PastWorld["ships"][number][] = [];
  for (let i = 0; i < world.habitats.length; i += 7)
    ships.push({
      id: ships.length,
      name: `Ship ${ships.length}`,
      home: i,
      polity: 0,
      at: -1,
      from: i,
      to: (i + 50) % world.habitats.length,
    });
  past = { habitats: world.habitats, ships, navy: (p) => (rp.index.polities[p]?.ended === -1 ? 40 : null) };
}, 120_000);

/** Hands offered over some years in settled ports of every kind. */
function offers(day: number, n = 300): Hand[] {
  const out: Hand[] = [];
  for (let i = 0; out.length < n && i < world.habitats.length; i += 37) {
    if (rp.ownerAt(i, day) < 0) continue;
    out.push(...candidates(13, i, world.habitats[i]!.type as HabitatKind, day));
  }
  return out.slice(0, n);
}

const bgOf = (h: Hand, day: number): Background =>
  drawBackground(
    rp,
    past,
    { key: h.key!, role: h.role, traits: h.traits, born: h.born, home: h.home, day },
    13,
  );

describe.skipIf(!HAVE)("crew backgrounds from the history", () => {
  it("are fixed for a hand, and never reach past the day they are met", () => {
    const day = Math.round(650 * YEAR);
    const hs = offers(day, 120);
    for (const h of hs) {
      const a = bgOf(h, day);
      expect(bgOf(h, day)).toEqual(a);
      for (const f of a.facts) expect(f.day).toBeLessThanOrEqual(day);
      for (const r of a.rumours) expect(r.day).toBeLessThanOrEqual(day);
      expect(a.life).toContain(world.habitats[h.home]!.name);
    }
  });

  it("give most hands a life worth telling, knacks, ties, goals and rumours", () => {
    const day = rp.days;
    const bgs = offers(day).map((h) => ({ h, bg: bgOf(h, day) }));
    const share = (p: (b: Background) => boolean) => bgs.filter(({ bg }) => p(bg)).length / bgs.length;
    expect(share((b) => b.facts.length >= 2)).toBeGreaterThan(0.4);
    expect(share((b) => b.knacks.length > 0)).toBeGreaterThan(0.3);
    expect(share((b) => b.ties.length > 0)).toBeGreaterThan(0.8);
    expect(share((b) => b.goal !== null)).toBeGreaterThan(0.5);
    expect(share((b) => b.rumours.length > 0)).toBeGreaterThan(0.1);
    const kinds = new Set(bgs.flatMap(({ bg }) => bg.facts.map((f) => f.kind)));
    for (const k of ["born", "served", "battle", "raided", "plague"]) expect(kinds).toContain(k);
    // Some rumours are false (planted, misheard or stale).
    const rumours = bgs.flatMap(({ bg }) => bg.rumours);
    expect(rumours.some((r) => !r.truth)).toBe(true);
    expect(rumours.some((r) => r.truth)).toBe(true);
  });

  it("tie battles to their realm's battles near home, fought once they were grown", () => {
    const day = rp.days;
    const b = rp.arrays.battle;
    let n = 0;
    for (const h of offers(day)) {
      const bg = bgOf(h, day);
      for (const f of bg.facts) {
        if (f.kind !== "battle") continue;
        n++;
        let found = false;
        for (let k = 0; k < b.length; k += 12)
          if (b[k] === f.day && b[k + 1] === f.habitat && (b[k + 3] === f.side || b[k + 4] === f.side))
            found = true;
        expect(found).toBe(true);
        expect(f.day - h.born).toBeGreaterThanOrEqual(16 * YEAR - 1);
        expect(bg.ties.find((t) => t.kind === "realm" && t.id === f.enemy)!.w).toBeLessThan(0);
      }
    }
    expect(n).toBeGreaterThan(0);
  });
});

const totals = fittingTotals(STARTER_SHIP.design!.fittings!);
const sail = STARTER_SHIP.sail.area;
const plant = ionPower(STARTER_SHIP.ion);

function bg(partial: Partial<Background>): Background {
  return { facts: [], life: "", knacks: [], ties: [], goal: null, rumours: [], ...partial };
}

describe("the hands' goals, ties and rumours aboard", () => {
  const ctx = { totals, docked: null };
  function crew(): ShipsCompany {
    const c = new ShipsCompany(1000, 6000);
    c.takeOn(firstCrew(7, 3, 1000, totals, sail, plant));
    c.stores = totals.stores;
    return c;
  }

  it("ask once settled; a pilgrimage is met in port, a neglected one makes them leave", () => {
    const c = crew();
    const [a, b] = c.hands;
    const goal = {
      kind: "pilgrimage" as const,
      target: 42,
      aux: 0,
      text: "to see the field",
      ask: "asks to go",
      captain: true,
    };
    a!.bg = bg({ goal });
    b!.bg = bg({ goal: { ...goal, target: 43 } });
    c.advance(1030, ctx);
    expect(a!.quest).toBeUndefined();
    c.advance(1160, ctx);
    expect(a!.quest?.state).toBe("open");
    expect(c.log.some((e) => e.text.includes("asks to go"))).toBe(true);
    c.arrive(42, 7);
    expect(a!.quest?.state).toBe("done");
    expect(a!.loyalty).toBeGreaterThan(0.6);
    // The other waited past their patience: they leave at the next port.
    c.advance(b!.quest!.due + 1, { totals, docked: 9 });
    c.arrive(10, 7);
    expect(c.hands).not.toContain(b);
    expect(c.takeLost().some((l) => l.hand === b && l.cause === "deserted")).toBe(true);
  });

  it("meet a shipmate alongside, rise to navigator, save a fortune; the world settles a revenge", () => {
    const c = crew();
    const [a, b, d, e] = c.hands;
    a!.bg = bg({
      goal: { kind: "shipmate", target: 5, aux: -1, text: "to meet", ask: "asks", captain: true },
    });
    b!.bg = bg({ goal: { kind: "rise", target: 1, aux: -1, text: "to rise", ask: "asks", captain: true } });
    d!.bg = bg({
      goal: { kind: "fortune", target: 0, aux: -1, text: "to save", ask: "asks", captain: true },
    });
    e!.bg = bg({
      goal: { kind: "revenge", target: 3, aux: -1, text: "to see them broken", ask: "asks", captain: false },
    });
    c.advance(1160, ctx);
    expect(e!.quest?.due).toBe(-1);
    c.met(5);
    expect(a!.quest?.state).toBe("done");
    b!.craft = 11;
    expect(c.promote(b!.id)).toContain("12");
    b!.craft = 13;
    expect(c.promote(b!.id)).toBeNull();
    expect(b!.role).toBe("navigator");
    c.purse = 1e6;
    // In port (the stores would not last two years at sea).
    c.advance(1160 + 30 * 25, { totals, docked: 9 });
    expect(d!.quest?.state).toBe("done");
    c.checkGoals({ bandBroken: (x) => x === 3, ownerOf: () => -1, trusted: () => false });
    expect(e!.quest?.state).toBe("done");
  });

  it("tell rumours for nothing once they trust the captain, else for a price; the content will not sell", () => {
    const c = crew();
    const [a, b] = c.hands;
    const rumour = {
      kind: "base" as const,
      text: "The X keep their base at Y.",
      ref: 1,
      places: [2],
      day: 900,
      how: "saw" as const,
      truth: true,
      price: 300,
    };
    a!.bg = bg({ rumours: [rumour] });
    a!.traits = [];
    a!.loyalty = 0.3;
    expect(termsOf(a!, 0)).toEqual({ free: false, price: 300 });
    const purse = c.purse;
    const r = c.ask(a!.id, 0);
    expect(typeof r).not.toBe("string");
    expect(c.purse).toBe(purse - 300);
    expect(c.ask(a!.id, 0)).toBe("already told");
    b!.bg = bg({ rumours: [rumour] });
    b!.traits = ["content"];
    b!.loyalty = 0.3;
    expect(typeof c.ask(b!.id, 0)).toBe("string");
    b!.loyalty = 0.7;
    expect(c.ask(b!.id, 0)).toEqual({ rumour, paid: 0 });
    expect(c.told).toHaveLength(2);
  });

  it("are cheered by a port of their realm and soured by an enemy's; hard times make stores last", () => {
    const run = (w: number) => {
      const c = crew();
      for (const h of c.hands) h.bg = bg({ ties: [{ kind: "realm", id: 4, name: "R", w, why: "" }] });
      c.advance(1100, { totals, docked: 9, port: { polity: 4, faith: -1 } });
      return c.morale();
    };
    expect(run(80)).toBeGreaterThan(run(0) + 0.05);
    expect(run(-80)).toBeLessThan(run(0) - 0.05);
    const eat = (lean: boolean) => {
      const c = crew();
      if (lean) for (const h of c.hands) h.bg = bg({ knacks: [{ id: "hardTimes", ref: 0, text: "" }] });
      const s = c.stores;
      c.advance(1030, ctx);
      return s - c.stores;
    };
    expect(eat(true)).toBeLessThan(0.9 * eat(false));
  });

  it.skipIf(!HAVE)("port people: pasts drawn for the slots of real ports, nothing after today", () => {
    const day = Math.round(780 * YEAR);
    let n = 0;
    for (let h = 0; h < world.habitats.length && n < 40; h += 97) {
      const owner = rp.ownerAt(h, day);
      if (owner < 0) continue;
      n++;
      const info = {
        port: h,
        owner,
        ownerSince: 0,
        population: 1e6,
        faith: 1,
        guilds: [],
        faction: null,
        band: null,
        bauble: false,
        capital: false,
        ruler: -1,
        war: false,
        strikes: [],
      };
      for (const p of portPeople(13, info, day, () => null)) {
        const bg = drawBackground(
          rp,
          past,
          { key: p.key, role: p.past, traits: p.traits, born: p.born, home: h, day },
          13,
        );
        expect(bg.life.length).toBeGreaterThan(20);
        for (const fct of bg.facts) expect(fct.day).toBeLessThanOrEqual(day);
      }
    }
    expect(n).toBe(40);
  });
});
