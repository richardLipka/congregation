import { describe, expect, it } from "vitest";
import {
  PortLedger,
  ROUND_PRICE,
  errandOffer,
  portPeople,
  portSlots,
  tenureKey,
  type PortInfo,
} from "../src/sim/port/people";

const YEAR = 365.25;
const AU = 1.496e11;

function port(over: Partial<PortInfo> = {}): PortInfo {
  return {
    port: 42,
    owner: 3,
    ownerSince: 1000,
    population: 2e6,
    faith: 2,
    guilds: [{ id: 5, name: "the Silver Yards" }],
    faction: null,
    band: null,
    bauble: false,
    capital: false,
    ruler: -1,
    war: false,
    strikes: [],
    ...over,
  };
}

const none = () => null;
const DAY = 200 * YEAR;

describe("port slots", () => {
  it("follow what the port is", () => {
    const kinds = (p: PortInfo) => portSlots(p).map((s) => s.kind);
    expect(portSlots(port({ owner: -1 }))).toEqual([]);
    const k = kinds(port());
    expect(k.filter((x) => x === "harbourmaster")).toHaveLength(1);
    expect(k).toContain("factor");
    expect(k).toContain("priest");
    expect(k).not.toContain("fence");
    expect(k).not.toContain("officer");
    expect(k.filter((x) => x === "talker").length).toBeGreaterThanOrEqual(2);
    const busy = kinds(
      port({
        population: 3e7,
        faith: -1,
        faction: { id: 1, name: "the Free Spindle", leader: -1 },
        band: { id: 2, name: "the Red Hand", base: 7 },
        bauble: true,
        capital: true,
      }),
    );
    expect(busy).toEqual(expect.arrayContaining(["organiser", "fence", "reader", "officer"]));
    expect(busy).not.toContain("priest");
    expect(busy.filter((x) => x === "talker").length).toBeGreaterThan(k.filter((x) => x === "talker").length);
    expect(portSlots(port()).find((s) => s.kind === "factor")!.title).toBe("Factor of the Silver Yards");
  });
});

describe("tenure", () => {
  const p = port();
  const harbour = portSlots(p).find((s) => s.kind === "harbourmaster")!;
  const talker = portSlots(p).find((s) => s.kind === "talker")!;

  it("keeps the same people for years, and changes them in time", () => {
    const keys = new Set<string>();
    for (let d = DAY; d < DAY + 60 * YEAR; d += 30) keys.add(tenureKey(13, p, harbour, d));
    // About one harbourmaster in twelve years.
    expect(keys.size).toBeGreaterThanOrEqual(5);
    expect(keys.size).toBeLessThanOrEqual(7);
    expect(tenureKey(13, p, harbour, DAY)).toBe(tenureKey(13, p, harbour, DAY + 1));
  });

  it("changes with a new owner, and the fragile slots with plague or raid", () => {
    const k0 = tenureKey(13, p, harbour, DAY);
    expect(tenureKey(13, port({ owner: 4, ownerSince: DAY - 5 }), harbour, DAY)).not.toBe(k0);
    const struck = port({ strikes: [DAY - 3] });
    expect(tenureKey(13, struck, harbour, DAY)).toBe(k0);
    expect(tenureKey(13, struck, talker, DAY)).not.toBe(tenureKey(13, p, talker, DAY));
    // A strike after the day does not count yet.
    expect(tenureKey(13, port({ strikes: [DAY + 3] }), talker, DAY)).toBe(tenureKey(13, p, talker, DAY));
  });

  it("draws the same person for the same tenure; notables fill their own slots", () => {
    const a = portPeople(13, p, DAY, none);
    const b = portPeople(13, p, DAY + 1, none);
    expect(a.map((x) => x.name)).toEqual(b.map((x) => x.name));
    expect(new Set(a.map((x) => x.key)).size).toBe(a.length);
    for (const x of a) expect((DAY - x.born) / YEAR).toBeGreaterThanOrEqual(20);
    const cap = port({ capital: true, ruler: 77, faction: { id: 1, name: "the Free", leader: 78 } });
    const people = portPeople(13, cap, DAY, (x) => ({ name: `Notable ${x}`, born: 1000 }));
    expect(people.find((x) => x.slot.kind === "officer")).toMatchObject({ name: "Notable 77", person: 77 });
    expect(people.find((x) => x.slot.kind === "organiser")).toMatchObject({ name: "Notable 78", person: 78 });
    expect(people.find((x) => x.slot.kind === "harbourmaster")!.person).toBe(-1);
  });
});

describe("the captain's dealings", () => {
  const p = port({ band: { id: 2, name: "the Red Hand", base: 7 } });
  const people = portPeople(13, p, DAY, none);
  const harbour = people.find((x) => x.slot.kind === "harbourmaster")!;
  const fence = people.find((x) => x.slot.kind === "fence")!;
  const talkers = people.filter((x) => x.slot.kind === "talker");

  it("officials do not sell, fences ask more, trust tells for nothing", () => {
    const l = new PortLedger();
    expect(l.terms({ ...harbour, traits: [] }, 100, 0).price).toBeNull();
    expect(l.terms({ ...fence, traits: [] }, 100, 0).price).toBe(140);
    expect(l.terms({ ...fence, traits: [] }, 100, 0.7).free).toBe(true);
    expect(l.terms({ ...fence, traits: ["greedy"] }, 100, 0.9).free).toBe(false);
    // The realm's standing counts most with its officials.
    expect(l.trustOf(harbour, 0.8)).toBeGreaterThan(l.trustOf(fence, 0.8));
  });

  it("asks, buys a round once a visit, and keeps only those dealt with", () => {
    const l = new PortLedger();
    const purse = { purse: 500 };
    const f = { ...fence, traits: [] };
    expect(l.ask(f, 42, DAY, 0, { text: "x", price: 100 }, 0, purse)).toEqual({ paid: 140 });
    expect(purse.purse).toBe(360);
    expect(l.ask(f, 42, DAY, 0, { text: "x", price: 100 }, 0, purse)).toBe("already told");
    expect(l.known.size).toBe(1);
    l.visit = DAY;
    const t = talkers.map((x) => ({ ...x, traits: [] }));
    expect(l.round(t, 42, DAY, l.visit, purse)).toBe(ROUND_PRICE * t.length);
    expect(typeof l.round(t, 42, DAY, l.visit, purse)).toBe("string");
    expect(l.known.size).toBe(1 + t.length);
    expect(l.trustOf(t[0]!, 0)).toBeCloseTo(0.35);
  });

  it("errands: taken once, paid on delivery, late ones at half pay and cost trust", () => {
    const ports = [{ id: 9, name: "Far Wheel", a: 1.3 * AU }];
    const offers = people.map((x) => errandOffer(x, null, ports, AU, 42, none, () => "?"));
    const official = people.findIndex(
      (x, i) => x.slot.kind !== "talker" && x.slot.kind !== "fence" && offers[i],
    );
    expect(official).toBeGreaterThanOrEqual(0);
    const o = offers[official]!;
    expect(o).toMatchObject({ kind: "letter", target: 9, targetName: "Far Wheel" });
    expect(o.reward).toBeGreaterThan(60);
    // Talkers give no official letters.
    for (let i = 0; i < people.length; i++)
      if (people[i]!.slot.kind === "talker") expect(offers[i]).toBeNull();
    // Word to a shipmate, a letter to where their heart is.
    const giver = people[official]!;
    const word = errandOffer(
      giver,
      { kind: "shipmate", target: 3 },
      ports,
      AU,
      42,
      () => "Last Shilling",
      () => "?",
    );
    if (word) expect(word).toMatchObject({ kind: "word", target: 3, targetName: "Last Shilling" });

    const l = new PortLedger();
    const purse = { purse: 0 };
    const e = l.take(o, giver, 42, DAY);
    expect(typeof e).toBe("object");
    expect(l.take(o, giver, 42, DAY)).toBe("already carrying theirs");
    expect(l.deliver("letter", 8, DAY + 10, purse)).toHaveLength(0);
    expect(l.deliver("letter", 9, DAY + 10, purse)).toHaveLength(1);
    expect(purse.purse).toBe(o.reward);
    expect(l.trustOf(giver, 0)).toBeCloseTo(0.35);
    expect(l.take(o, giver, 42, DAY)).toBe("they have nothing more to send");

    const l2 = new PortLedger();
    l2.take(o, giver, 42, DAY);
    expect(l2.overdue(DAY + o.days + 1)).toHaveLength(1);
    expect(l2.overdue(DAY + o.days + 2)).toHaveLength(0);
    expect(l2.trustOf(giver, 0)).toBeCloseTo(-0.3);
    const p2 = { purse: 0 };
    l2.deliver("letter", 9, DAY + o.days + 5, p2);
    expect(p2.purse).toBe(Math.round(o.reward / 2));
  });
});
