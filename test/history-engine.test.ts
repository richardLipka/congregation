import { describe, expect, it } from "vitest";
import { HISTORY_DAYS, dayOfT, formatHistoryDate, tOfDay, yearOfDay } from "../src/hist/calendar";
import { HistoryEngine } from "../src/hist/engine";
import { EventQueue } from "../src/hist/queue";
import { decodePop, encodePop, unpackArrays } from "../src/hist/record";
import { HistoryReplay } from "../src/hist/replay";
import { healthChecks } from "../src/hist/report";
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
  const engine = new HistoryEngine(world, eph, { years: 120 });
  engine.run();
  const { index, bytes } = engine.output();
  const arrays = unpackArrays(index.sections, bytes.slice().buffer);

  it("lands the cradles and settles habitats by real voyages", () => {
    expect(index.polities.length).toBeGreaterThanOrEqual(3);
    expect(index.events.filter((e) => e.kind === "cradle").length).toBe(
      index.polities.filter((p) => p.parent === null).length,
    );
    const last = index.stats[index.stats.length - 1]!;
    expect(last.year).toBe(120);
    expect(last.settled).toBeGreaterThan(index.polities.length * 3);
    expect(arrays.voyageDep.length).toBeGreaterThan(10);
    // Every settlement after the landing follows the arrival of a colony ship.
    const log = arrays.ownerLog;
    for (let p = 0; p < log.length; p += 3) {
      if (log[p] === 0) continue;
      const h = log[p + 1]!;
      let ok = false;
      for (let v = 0; v < arrays.voyageTo.length; v++)
        if (arrays.voyageTo[v] === h && arrays.voyageArr[v] === log[p]) ok = true;
      expect(ok).toBe(true);
    }
    expect(healthChecks(index).length).toBeGreaterThan(3);
  });

  it("is deterministic", () => {
    const again = new HistoryEngine(world, eph, { years: 120 });
    again.run();
    const o = again.output();
    expect(Buffer.from(o.bytes).equals(Buffer.from(bytes))).toBe(true);
    expect(o.index.events).toEqual(index.events);
  });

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
  });
});
