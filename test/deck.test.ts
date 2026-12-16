import { describe, expect, it } from "vitest";
import {
  DECK_W,
  autoLayout,
  exposure,
  checkLayout,
  doors,
  fits,
  occupancy,
  roomsWanted,
  syncLayout,
  tileId,
  type DeckLayout,
} from "../src/sim/ship/deck";
import { SHIP_PRESETS } from "../src/sim/ship/spec";

describe("deck plans", () => {
  it("lays out every ready-made design with all rooms placed and reachable", () => {
    for (const p of SHIP_PRESETS) {
      const f = p.design.fittings!;
      const l = autoLayout(f);
      const c = checkLayout(l, f);
      expect(c.unplaced, p.label).toEqual({});
      expect(c.cutOff, p.label).toEqual([]);
      expect(l.rooms.length).toBe(roomsWanted(f).length);
      // No two rooms share a tile.
      const tiles = l.rooms.reduce((n, r) => n + (r.rot ? 1 : 1) * 0 + countTiles(l, r), 0);
      expect(new Set(l.rooms.flatMap((r) => tilesOf(l, r))).size).toBe(tiles);
    }
  });

  it("keeps the vital rooms off the hull, behind holds, stores and halls", () => {
    for (const p of SHIP_PRESETS) {
      const l = autoLayout(p.design.fittings!);
      const e = exposure(l);
      expect(e.vitalOnHull, p.label).toEqual([]);
      expect(e.protection, p.label).toBeGreaterThan(0.85);
      // The holds take the hull: the expendable rooms face space more than the vital ones.
      const share = (pred: (k: string) => boolean) => {
        const ks = l.rooms.map((r, k) => k).filter((k) => pred(l.rooms[k]!.key));
        const hull = ks.reduce((n, k) => n + e.hull[k]!, 0);
        const wall = ks.reduce((n, k) => n + e.wall[k]!, 0);
        return wall ? hull / wall : 0;
      };
      const holds = share((k) => k === "hold" || k === "coldHold" || k === "sink");
      if (holds > 0) expect(holds, p.label).toBeGreaterThan(share((k) => k === "bridge"));
    }
  });

  it("lays out halls that branch and loop, and rooms that open onto each other", () => {
    const cracker = SHIP_PRESETS.find((p) => p.label === "Bauble-cracker")!;
    const l = autoLayout(cracker.design.fittings!);
    const ds = doors(l);
    expect(ds.filter((d) => d.to >= 0).length).toBeGreaterThan(5);
    // Some hall tiles have three or four hall neighbours: crossings and branches.
    const open = new Set(l.corridors);
    const branching = l.corridors.filter(
      (t) => [1, -1, DECK_W, -DECK_W].filter((o) => open.has(t + o)).length >= 3,
    );
    expect(branching.length).toBeGreaterThan(0);
  });

  it("shows a vital room moved to the edge of the ship as exposed", () => {
    const f = SHIP_PRESETS[0]!.design.fittings!;
    const l = autoLayout(f);
    const b = l.rooms.findIndex((r) => r.key === "bridge");
    const moved = { ...l, rooms: l.rooms.map((r, k) => (k === b ? { ...r, x: 0, y: 0 } : r)) };
    const e = exposure(moved);
    expect(e.vitalOnHull).toContain(b);
    expect(e.protection).toBeLessThan(exposure(l).protection);
  });

  it("puts the bulk hauler's holds on several decks joined by a shaft", () => {
    const hauler = SHIP_PRESETS.find((p) => p.label === "Bulk hauler")!;
    const l = autoLayout(hauler.design.fittings!);
    expect(l.decks).toBeGreaterThan(1);
    expect(l.shafts.length).toBe(1);
  });

  it("opens doors between rooms that touch and onto corridors", () => {
    const l: DeckLayout = {
      decks: 1,
      rooms: [
        { key: "bridge", deck: 0, x: 0, y: 0, rot: false },
        { key: "cabin", deck: 0, x: 4, y: 0, rot: false },
        { key: "hold", deck: 0, x: 0, y: 5, rot: false },
      ],
      corridors: [0, 1, 2, 3].map((x) => tileId(0, x, 4)),
      shafts: [],
    };
    const ds = doors(l);
    expect(ds.filter((d) => d.room === 0 && d.to === 1)).toHaveLength(1);
    expect(ds.filter((d) => d.to === -1)).toHaveLength(2);
    expect(checkLayout(l, { bridge: 1, cabin: 1, hold: 1 }).cutOff).toEqual([]);
    // Take the corridor away and the hold is cut off.
    const cut = checkLayout({ ...l, corridors: [] }, { bridge: 1, cabin: 1, hold: 1 });
    expect(cut.cutOff).toEqual([2]);
  });

  it("refuses overlaps and places new rooms beside a corridor", () => {
    const f = SHIP_PRESETS[0]!.design.fittings!;
    const l = autoLayout(f);
    const r0 = l.rooms[0]!;
    expect(fits(l, { ...r0 }, 0)).toBe(true);
    expect(fits(l, { ...l.rooms[1]!, x: r0.x, y: r0.y }, 1)).toBe(false);
    expect(fits(l, { ...r0, x: DECK_W - 1 }, 0)).toBe(false);
    const more = { ...f, hold: (f.hold ?? 0) + 2, cabin: 0 };
    const s = syncLayout(l, more);
    const c = checkLayout(s, more);
    expect(c.unplaced).toEqual({});
    expect(c.cutOff).toEqual([]);
    expect(s.rooms.filter((r) => r.key === "cabin")).toHaveLength(0);
    expect(occupancy(s).size).toBeGreaterThan(occupancy(l).size);
  });

  it("opens a new deck, joined by a shaft, when the rooms no longer fit", () => {
    const f = SHIP_PRESETS[0]!.design.fittings!;
    const l = autoLayout(f);
    const more = { ...f, hold: (f.hold ?? 0) + 16 };
    const s = syncLayout(l, more);
    const c = checkLayout(s, more);
    expect(s.decks).toBe(2);
    expect(s.shafts).toHaveLength(1);
    expect(c.unplaced).toEqual({});
    expect(c.cutOff).toEqual([]);
  });
});

function tilesOf(l: DeckLayout, r: DeckLayout["rooms"][number]): number[] {
  const occ = occupancy({ ...l, rooms: [r], corridors: [], shafts: [] });
  return [...occ.keys()];
}
function countTiles(l: DeckLayout, r: DeckLayout["rooms"][number]): number {
  return tilesOf(l, r).length;
}
