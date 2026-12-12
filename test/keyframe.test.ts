import { describe, expect, it } from "vitest";
import { HistoryEngine } from "../src/hist/engine";
import { readKeyframe, writeKeyframe } from "../src/hist/keyframe";
import { mergeHistory, unpackArrays, type HistoryData } from "../src/hist/record";
import { HistoryReplay } from "../src/hist/replay";
import { packSnapshot, restore, snapshot, unpackSnapshot } from "../src/hist/snapshot";
import { SUN_GM } from "../src/sim/constants";
import { Ephemeris } from "../src/sim/ephemeris";
import { generateWorld } from "../src/sim/generator";

const world = generateWorld({ seed: 13, habitatCount: 600 });
const eph = new Ephemeris(
  world.habitats.map((h) => h.elements),
  SUN_GM,
);
const data = (e: HistoryEngine): HistoryData => {
  const o = e.output();
  return { index: o.index, arrays: unpackArrays(o.index.sections, o.bytes.slice().buffer) };
};

describe("snapshots", () => {
  class P {
    x = 1;
    get twice() {
      return this.x * 2;
    }
  }
  it("round-trips classes, shared references, typed and special values", () => {
    const shared = { k: 3 };
    const p = new P();
    p.x = 21;
    const root = {
      p,
      a: shared,
      b: shared,
      t: new Float32Array([1.5, -2]),
      long: Array.from({ length: 300 }, (_, k) => k / 3),
      m: new Map([[1, "one"]]),
      s: new Set(["x"]),
      n: [Infinity, -0, NaN, undefined],
      ext: world,
    };
    const back = restore(unpackSnapshot(packSnapshot(snapshot(root, [P], { world }))), [P], {
      world,
    }) as typeof root;
    expect(back.p).toBeInstanceOf(P);
    expect(back.p.twice).toBe(42);
    expect(back.a).toBe(back.b);
    expect([...back.t]).toEqual([1.5, -2]);
    expect(back.long).toEqual(root.long);
    expect(back.m.get(1)).toBe("one");
    expect(back.s.has("x")).toBe(true);
    expect(back.n[0]).toBe(Infinity);
    expect(Object.is(back.n[1], -0)).toBe(true);
    expect(back.n[2]).toBeNaN();
    expect(back.n[3]).toBeUndefined();
    expect(back.ext).toBe(world);
  });
});

describe("snapshots of repeated values", () => {
  it("restore repeated lists and records as independent copies", () => {
    const rec = () => ({ conf: 0.5, starts: [1, 2, 3] });
    const root = {
      a: rec(),
      b: rec(),
      l: [
        [4, 5],
        [4, 5],
      ],
    };
    const back = restore(unpackSnapshot(packSnapshot(snapshot(root, []))), []) as typeof root;
    expect(back.b).toEqual(root.b);
    back.a.starts.push(9);
    back.l[0]!.push(6);
    expect(back.b.starts).toEqual([1, 2, 3]);
    expect(back.l[1]).toEqual([4, 5]);
  });
});

describe("keyframes", () => {
  it("continue a history exactly, and merge with the record before them", () => {
    const years = 40;
    const a = new HistoryEngine(world, eph, { years });
    a.run(Math.round(25 * 365.25));
    const b = readKeyframe(writeKeyframe(a), world, eph);
    a.run();
    b.run();
    const A = data(a);
    const B = data(b);
    // The restored engine's output holds only what it lived through (the logs were trimmed).
    expect(B.index.base).toBeDefined();
    expect(B.index.events.length).toBeLessThan(A.index.events.length);
    const M = mergeHistory(A, B);
    for (const k of Object.keys(A.arrays) as (keyof HistoryData["arrays"])[])
      expect([...M.arrays[k]], k).toEqual([...A.arrays[k]]);
    expect(M.index.events).toEqual(A.index.events);
    expect(M.index.stats).toEqual(A.index.stats);
  });

  it("a live engine ends its history today, and the replay shows nothing after it", () => {
    const e = new HistoryEngine(world, eph, { years: 30 });
    e.run(Math.round(12 * 365.25));
    const today = e.day;
    const rp = new HistoryReplay(data(e));
    expect(rp.days).toBe(today);
    expect(rp.anchor).toBe(e.days);
    rp.seek(1e9);
    expect(rp.day).toBe(today);
    expect(rp.index.events.every((ev) => ev.day <= today)).toBe(true);
    // A captain joins the history at a settled habitat.
    const home = rp.owners.findIndex((o) => o >= 0);
    const x = e.createCaptain(home);
    const live = new HistoryReplay(data(e));
    expect(live.index.captain).toBe(x);
    expect(live.known(x)).toBe(true);
    expect(live.person(x).alive).toBe(true);
  });
});
