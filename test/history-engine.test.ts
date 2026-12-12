import { describe, expect, it } from "vitest";
import { HISTORY_DAYS, dayOfT, formatHistoryDate, tOfDay, yearOfDay } from "../src/hist/calendar";
import { guess, predictNext, type PatternMap } from "../src/hist/baubles";
import { HistoryEngine } from "../src/hist/engine";
import { EventQueue } from "../src/hist/queue";
import { RAID_LOG, decodePop, encodePop, unpackArrays } from "../src/hist/record";
import { HistoryReplay } from "../src/hist/replay";
import { Lanes } from "../src/hist/lanes";
import { People, T, TRAITS } from "../src/hist/people";
import { healthChecks } from "../src/hist/report";
import { Rng } from "../src/sim/rng";
import { TransferService } from "../src/hist/transfer";
import { DAY, SUN_GM } from "../src/sim/constants";
import { Ephemeris } from "../src/sim/ephemeris";
import { generateWorld } from "../src/sim/generator";
import { STARTER_SHIP } from "../src/sim/ship/spec";
import { propagateKepler } from "../src/sim/ship/universal";
import { norm, sub } from "../src/sim/ship/vec";

const world = generateWorld({ seed: 13, habitatCount: 600 });
const eph = new Ephemeris(
  world.habitats.map((h) => h.elements),
  SUN_GM,
);

describe("history calendar and queue", () => {
  it("maps history days to game time, the present at t = 0", () => {
    expect(tOfDay(HISTORY_DAYS)).toBe(0);
    expect(dayOfT(tOfDay(1234.5))).toBeCloseTo(1234.5, 9);
    expect(yearOfDay(365)).toBe(0);
    expect(yearOfDay(366)).toBe(1);
    expect(formatHistoryDate(366)).toBe("Year 1, day 000");
  });

  it("pops events by day, then in the order they were scheduled", () => {
    const q = new EventQueue<string>();
    q.push(5, "b");
    q.push(2, "a");
    q.push(5, "c");
    q.push(9, "d");
    expect(q.popDue(1)).toBeUndefined();
    const out: string[] = [];
    for (let e = q.popDue(5); e; e = q.popDue(5)) out.push(e);
    expect(out).toEqual(["a", "b", "c"]);
    expect(q.peekDay()).toBe(9);
  });

  it("encodes populations compactly within 0.03 %", () => {
    for (const p of [10, 2500, 1e6, 3.7e7, 1.2e8])
      expect(Math.abs(decodePop(encodePop(p)) / p - 1)).toBeLessThan(3e-4);
    expect(decodePop(encodePop(0))).toBe(0);
  });
});

describe("transfer service", () => {
  it("plans a voyage that meets the target on its orbit", () => {
    const ts = new TransferService(eph, HISTORY_DAYS);
    const [i, j] = [10, 200];
    const mass = STARTER_SHIP.dryMass + STARTER_SHIP.propellantCapacity;
    const plan = ts.plan(
      {
        from: i,
        to: j,
        earliest: 100,
        spec: STARTER_SHIP,
        mass,
        propellant: STARTER_SHIP.propellantCapacity,
        timeWeight: 0.2,
      },
      world.habitats[i]!.elements.a,
      world.habitats[j]!.elements.a,
    )!;
    expect(plan).not.toBeNull();
    expect(plan.depDay).toBeGreaterThanOrEqual(100);
    expect(plan.propellant).toBeLessThanOrEqual(STARTER_SHIP.propellantCapacity);
    // The coast arc from departure reaches the target's position on the arrival day.
    const end = propagateKepler(plan.r1, plan.v1, (plan.arrDay - plan.depDay) * DAY, SUN_GM).r;
    const t = eph.stateAt(j, tOfDay(plan.arrDay));
    expect(norm(sub(end, [t.x, t.y, t.z]))).toBeLessThan(1e6);
  });
});

describe("history engine", () => {
  const YEARS = 320;
  const engine = new HistoryEngine(world, eph, { years: YEARS });
  engine.run();
  const { index, bytes } = engine.output();
  const arrays = unpackArrays(index.sections, bytes.slice().buffer);

  it("lands the cradles and settles habitats by real voyages", () => {
    expect(index.polities.length).toBeGreaterThanOrEqual(3);
    expect(index.events.filter((e) => e.kind === "cradle").length).toBe(
      index.polities.filter((p) => p.parent === null).length,
    );
    const last = index.stats[index.stats.length - 1]!;
    expect(last.year).toBe(YEARS);
    expect(last.everSettled).toBeGreaterThan(20);
    expect(arrays.voyageDep.length).toBeGreaterThan(10);
    // Every settlement (an empty habitat taken) after the landing follows the arrival of a colony ship,
    // except the bases pirate bands join into a confederacy.
    const pirate = new Set<string>();
    const raids = arrays.raidLog;
    for (let k = 0; k < raids.length; k += 5)
      if (RAID_LOG[raids[k + 2]!] === "joined a confederacy at") pirate.add(`${raids[k]}|${raids[k + 3]}`);
    const log = arrays.ownerLog;
    const owner = new Int32Array(index.count).fill(-1);
    let settlements = 0;
    for (let p = 0; p < log.length; p += 3) {
      const h = log[p + 1]!;
      const was = owner[h]!;
      owner[h] = log[p + 2]!;
      if (log[p] === 0 || was >= 0 || log[p + 2]! < 0 || pirate.has(`${log[p]}|${h}`)) continue;
      settlements++;
      let ok = false;
      for (let v = 0; v < arrays.voyageTo.length; v++)
        if (arrays.voyageKind[v] === 0 && arrays.voyageTo[v] === h && arrays.voyageArr[v] === log[p])
          ok = true;
      expect(ok).toBe(true);
    }
    expect(settlements).toBeGreaterThan(10);
    expect(healthChecks(index, arrays).length).toBeGreaterThan(5);
  });

  it("keeps knowledge stores of news no newer than today, about others", () => {
    let entries = 0;
    for (const p of engine.polities) {
      expect(p.intel.has(p.id)).toBe(false);
      for (const [q, intel] of p.intel) {
        entries++;
        expect(q).toBeGreaterThanOrEqual(0);
        expect(intel.asOf).toBeLessThanOrEqual(engine.day);
        expect(intel.navy).toBeGreaterThanOrEqual(0);
        if (intel.src >= 0) expect(intel.src).toBeLessThan(engine.polities.length);
      }
    }
    expect(entries).toBeGreaterThan(0);
    // Wars begun on a planted rumour name who planted it; others do not.
    for (const w of index.wars) expect(w.misledBy >= 0).toBe(w.misled === 2);
    // Transmitters are gained and lost in turn.
    const last = new Map<number, number>();
    for (let k = 0; k < arrays.radio.length; k += 3) {
      const [p, on] = [arrays.radio[k + 1]!, arrays.radio[k + 2]!];
      expect(on).toBe(last.get(p) === 1 ? 0 : 1);
      last.set(p, on);
    }
  });

  it("shows what a realm believed: its own habitats as they are, the rest as last heard", () => {
    const rp = new HistoryReplay({ index, arrays });
    rp.seek(rp.days - 1);
    const held = [...rp.holdings()].sort((a, b) => b[1] - a[1]);
    const focus = held[0]![0];
    const b = rp.belief(focus);
    for (let h = 0; h < index.count; h++) {
      expect(rp.ownerAt(h, Math.floor(rp.day))).toBe(rp.owners[h]);
      if (rp.owners[h] === focus) {
        expect(b.owners[h]).toBe(focus);
        expect(b.age[h]).toBe(0);
      }
      expect(b.owners[h]!).toBeGreaterThanOrEqual(-2);
      if (b.owners[h]! >= 0 && b.age[h] === 0) expect(b.owners[h]).toBe(rp.owners[h]);
    }
  });

  it("records bauble openings in order, and plagues that start where miners come home", () => {
    const o = arrays.baubleOpen;
    expect(o.length).toBeGreaterThan(0);
    const last = new Map<number, number>();
    for (let k = 0; k < o.length; k += 3) {
      const [b, start, end] = [o[k]!, o[k + 1]!, o[k + 2]!];
      expect(b).toBeLessThan(index.baubles.length);
      expect(end).toBeGreaterThan(start);
      expect(start).toBeGreaterThanOrEqual(last.get(b) ?? -Infinity);
      last.set(b, end);
    }
    // Every first strain of a plague broke out at a habitat that had sent an expedition.
    const sent = new Set<number>();
    for (let v = 0; v < arrays.voyageKind.length; v++)
      if (arrays.voyageKind[v] === 3) sent.add(arrays.voyageFrom[v]!);
    for (const s of index.strains) if (s.parent < 0) expect(sent.has(s.origin)).toBe(true);
    // Artifacts change hands only to real polities (or are lost).
    const a = arrays.artifact;
    for (let k = 0; k < a.length; k += 3) {
      expect(a[k + 1]!).toBeLessThan(index.artifacts.length);
      expect(a[k + 2]!).toBeLessThan(index.polities.length);
    }
  });

  it("records faiths, guilds, outlaws, academies and old minds consistently", () => {
    // Faith changes come in day order and name faiths that exist; cradles start with a faith.
    const f = arrays.faithLog;
    expect(f.length).toBeGreaterThan(0);
    for (let k = 0; k < f.length; k += 3) {
      if (k) expect(f[k]!).toBeGreaterThanOrEqual(f[k - 3]!);
      expect(f[k + 2]!).toBeLessThan(index.faiths.length);
    }
    for (const x of index.faiths) {
      expect(x.doctrine).toHaveLength(5);
      if (x.parent >= 0) expect(x.parent).toBeLessThan(x.id);
    }
    // Company states are syndicates founded the day their guild broke away.
    for (const g of index.guilds)
      if (g.company >= 0) {
        const c = index.polities[g.company]!;
        expect(c.gov).toBe("syndicate");
        expect(c.founded).toBeGreaterThanOrEqual(g.founded);
      }
    // Living outlaw bands never share a base; raids name real bands (or a realm's raiders, −1).
    const bases = new Map<number, number[]>();
    for (const b of index.bands) bases.set(b.base, [...(bases.get(b.base) ?? []), b.id]);
    for (const ids of bases.values())
      for (const i of ids)
        for (const j of ids) {
          if (i >= j) continue;
          const [x, y] = [index.bands[i]!, index.bands[j]!];
          const xEnd = x.ended < 0 ? Infinity : x.ended;
          const yEnd = y.ended < 0 ? Infinity : y.ended;
          expect(x.founded >= yEnd || y.founded >= xEnd).toBe(true);
        }
    const r = arrays.raidLog;
    for (let k = 0; k < r.length; k += 5) expect(r[k + 1]!).toBeLessThan(index.bands.length);
    // Academies end after they begin; old minds are few and wake after they are found.
    for (const a of index.academies) if (a.ended >= 0) expect(a.ended).toBeGreaterThanOrEqual(a.founded);
    expect(index.ais.length).toBeLessThanOrEqual(40);
    for (const a of index.ais) if (a.woke >= 0) expect(a.woke).toBeGreaterThanOrEqual(a.found);
  });

  it("records wars, battles and conquests consistently", () => {
    expect(index.wars.length).toBeGreaterThan(0);
    for (const w of index.wars) {
      expect(w.sideA).toContain(w.a);
      expect(w.sideD).toContain(w.d);
      if (w.end >= 0) expect(w.end).toBeGreaterThanOrEqual(w.start);
    }
    const b = arrays.battle;
    expect(b.length % 12).toBe(0);
    for (let k = 0; k < b.length; k += 12) {
      const w = index.wars[b[k + 2]!]!;
      expect(b[k]!).toBeGreaterThanOrEqual(w.start);
      // Losses never exceed the ships engaged.
      expect(b[k + 7]!).toBeLessThanOrEqual(b[k + 5]!);
      expect(b[k + 8]!).toBeLessThanOrEqual(b[k + 6]!);
    }
    // Fleets fly real transfers too.
    expect(arrays.voyageKind.some((k) => k === 2)).toBe(true);
  });

  it("records rulers whose reigns follow one another while they live", () => {
    const r = arrays.reign;
    expect(r.length / 5).toBeGreaterThanOrEqual(index.polities.length);
    const lastEnd = new Map<number, number>();
    for (let k = 0; k < r.length; k += 5) {
      const [pol, person, from, to] = [r[k]!, r[k + 1]!, r[k + 2]!, r[k + 3]!];
      expect(person).toBeLessThan(arrays.personBorn.length);
      expect(arrays.personBorn[person]!).toBeLessThanOrEqual(from);
      if (to >= 0) expect(to).toBeGreaterThanOrEqual(from);
      // A ruler cannot reign after death.
      const died = arrays.personDied[person]!;
      if (died >= 0) expect(to).toBeGreaterThanOrEqual(0);
      if (died >= 0) expect(to).toBeLessThanOrEqual(died);
      // Reigns of one polity do not overlap.
      expect(from).toBeGreaterThanOrEqual(lastEnd.get(pol) ?? 0);
      lastEnd.set(pol, to >= 0 ? to : Infinity);
    }
    // Convoys and colony ships are both recorded.
    expect(arrays.voyageKind.some((k) => k === 1)).toBe(true);
    expect(arrays.laneYear.length).toBe(arrays.laneA.length * index.stats.length);
  });

  it("is deterministic", () => {
    const again = new HistoryEngine(world, eph, { years: YEARS });
    again.run();
    const o = again.output();
    expect(Buffer.from(o.bytes).equals(Buffer.from(bytes))).toBe(true);
    expect(o.index.events).toEqual(index.events);
  }, 120_000);

  it("replays ownership, ships in flight and seeks backwards", () => {
    const rp = new HistoryReplay({ index, arrays });
    rp.seek(rp.days);
    const end = Array.from(rp.owners);
    expect(end.filter((o) => o >= 0).length).toBe(index.stats[index.stats.length - 1]!.settled);
    rp.seek(0);
    expect(Array.from(rp.owners).filter((o) => o >= 0).length).toBe(
      index.events.filter((e) => e.kind === "cradle").length,
    );
    rp.seek(rp.days);
    expect(Array.from(rp.owners)).toEqual(end);
    // A voyage is in flight mid-way, and its ship meets the target habitat on the arrival day.
    const v = Math.floor(arrays.voyageDep.length / 2);
    rp.seek((arrays.voyageDep[v]! + arrays.voyageArr[v]!) / 2);
    expect(rp.activeVoyages()).toContain(v);
    const arr = arrays.voyageArr[v]!;
    rp.seek(arr - 1e-4);
    const ship = rp.voyagePosition(v);
    const tgt = eph.stateAt(arrays.voyageTo[v]!, tOfDay(arr - 1e-4, index.historyDays));
    expect(norm(sub(ship, [tgt.x, tgt.y, tgt.z]))).toBeLessThan(2e7);
    expect(rp.epochs()[0]!.day).toBe(0);
    // Rulers on the last day: each living polity has one, with a name and an age.
    rp.seek(rp.days);
    for (const [p] of rp.holdings()) {
      const reigns = rp.reigns(p);
      expect(reigns.length).toBeGreaterThan(0);
      const now = reigns[reigns.length - 1]!;
      expect(now.to).toBe(-1);
      const who = rp.person(now.person);
      expect(who.alive).toBe(true);
      expect(who.age).toBeGreaterThanOrEqual(0);
      expect(who.name).toMatch(/^\S+ \S+/);
      expect(Array.isArray(rp.allies(p))).toBe(true);
    }
  });
});

describe("bauble maps", () => {
  it("find a regular bauble's period, and trust it more with the years watched", () => {
    const m: PatternMap = { since: 0, starts: [], meanLen: 5, period: 0, tol: 0, conf: 0, busyUntil: 0 };
    for (let d = 3; d < 2000; d += 100) m.starts.push(d);
    guess(m, 2000);
    expect(m.period).toBeCloseTo(100, 0);
    const early = m.conf;
    guess(m, 20 * 365);
    expect(m.conf).toBeGreaterThan(early);
    expect(predictNext(m, 2000)).toBeCloseTo(2003, 0);
  });

  it("are unsure of an irregular one", () => {
    const r = new Rng(5);
    const m: PatternMap = { since: 0, starts: [], meanLen: 5, period: 0, tol: 0, conf: 0, busyUntil: 0 };
    let d = 0;
    for (let k = 0; k < 20; k++) m.starts.push((d += Math.round(r.range(20, 400))));
    guess(m, 40 * 365);
    expect(m.conf).toBeLessThan(0.5);
  });
});

describe("people and lanes", () => {
  it("never gives a person both of an opposed pair of traits", () => {
    const P = new People(new Rng(5));
    for (let k = 0; k < 400; k++) {
      const x = P.create(0, 30, 0, 0, k > 0 && k % 3 === 0 ? k - 1 : -1);
      if (k % 7 === 0) P.addTrait(x, T.cruel);
      const t = P.traits[x]!;
      for (let pair = 0; pair < 9; pair++) expect(((t >>> (2 * pair)) & 3) === 3).toBe(false);
    }
    expect(TRAITS.length).toBeGreaterThan(20);
  });

  it("remembers wrongs: a grudge lowers an opinion and fades slowly", () => {
    const P = new People(new Rng(9));
    const a = P.create(0, 40, 0, 0);
    const b = P.create(0, 40, 0, 0);
    const before = P.opinion(a, b, 0);
    P.remember(a, b, "killedKin", 0);
    expect(P.opinion(a, b, 0)).toBeLessThan(before - 50);
    expect(P.opinion(a, b, 30 * 365.25)).toBeLessThan(before - 20);
    expect(P.grudges(a, 0)).toEqual([b]);
  });

  it("opens a lane's transfer window periodically", () => {
    const els = world.habitats.map((h) => h.elements);
    // Two habitats on clearly different orbits (some share an orbit lane).
    const j = els.findIndex((e) => Math.abs(e.a / els[0]!.a - 1) > 0.1);
    const L = new Lanes(els, [[0, j, 1000]]);
    const syn =
      (2 * Math.PI) / Math.abs(Math.sqrt(SUN_GM / els[0]!.a ** 3) - Math.sqrt(SUN_GM / els[j]!.a ** 3));
    let lo = 1;
    let hi = 0;
    for (let k = 0; k < 200; k++) {
      const w = L.window(0, (k / 200) * syn);
      expect(w).toBeGreaterThanOrEqual(0);
      expect(w).toBeLessThanOrEqual(1);
      lo = Math.min(lo, w);
      hi = Math.max(hi, w);
    }
    expect(hi).toBeGreaterThan(0.9);
    expect(lo).toBeLessThan(0.5);
  });
});
