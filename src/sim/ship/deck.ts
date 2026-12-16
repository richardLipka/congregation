/**
 * The deck plan (docs/ship-systems-design.md §2): a hull of decks on a 1 m tile grid. Rooms are the
 * interior fittings, each with a fixed footprint; corridors join them on a deck and shafts run through
 * every deck. Walls and doors follow from the rooms: two rooms that touch share a door, and a room that
 * touches a corridor opens onto it. The same tiles will take hits, hold crew at work and carry boarders.
 */
import { FITTING, FITTINGS, type Fittings } from "./parts";

/** Tiles of a deck. */
export const DECK_W = 48;
export const DECK_H = 24;
export const MAX_DECKS = 6;

/** Footprint of each interior fitting (w × h tiles = its tiles). */
export const FOOTPRINT: Record<string, [number, number]> = {
  bridge: [4, 4],
  bunkroom: [4, 3],
  cabin: [4, 2],
  galley: [5, 4],
  ring: [8, 5],
  airplant: [4, 2],
  recycler: [3, 2],
  hydroponics: [5, 4],
  stores: [3, 2],
  hold: [5, 4],
  pressHold: [5, 4],
  coldHold: [5, 4],
  vault: [4, 2],
  sink: [2, 2],
  reactor: [4, 4],
  pulse: [3, 2],
  magazine: [3, 2],
  armoury: [4, 2],
  infirmary: [4, 3],
  workshop: [7, 2],
  observatory: [5, 2],
  fieldLab: [4, 3],
  salvage: [6, 3],
  boneChamber: [3, 2],
};

export interface PlacedRoom {
  key: string;
  deck: number;
  x: number;
  y: number;
  /** Turned a quarter: width and height swap. */
  rot: boolean;
}

export interface DeckLayout {
  decks: number;
  rooms: PlacedRoom[];
  /** Corridor tiles, as tileId(deck, x, y). */
  corridors: number[];
  /** Shafts through every deck, as y·DECK_W + x. */
  shafts: number[];
}

export const tileId = (deck: number, x: number, y: number): number => (deck * DECK_H + y) * DECK_W + x;
export const tileOf = (id: number): [number, number, number] => {
  const x = id % DECK_W;
  const r = (id - x) / DECK_W;
  return [Math.floor(r / DECK_H), x, r % DECK_H];
};

export const isInterior = (key: string): boolean => (FITTING.get(key)?.tiles ?? 0) > 0;

export function size(r: { key: string; rot: boolean }): [number, number] {
  const [w, h] = FOOTPRINT[r.key] ?? [1, 1];
  return r.rot ? [h, w] : [w, h];
}

export function roomTiles(r: PlacedRoom): number[] {
  const [w, h] = size(r);
  const out: number[] = [];
  for (let y = r.y; y < r.y + h; y++) for (let x = r.x; x < r.x + w; x++) out.push(tileId(r.deck, x, y));
  return out;
}

/** What fills each tile: a room's index, -1 corridor, -2 shaft. */
export function occupancy(l: DeckLayout): Map<number, number> {
  const occ = new Map<number, number>();
  l.rooms.forEach((r, k) => {
    for (const t of roomTiles(r)) occ.set(t, k);
  });
  for (const s of l.shafts)
    for (let d = 0; d < l.decks; d++) {
      const t = d * DECK_H * DECK_W + s;
      if (!occ.has(t)) occ.set(t, -2);
    }
  for (const c of l.corridors) if (!occ.has(c)) occ.set(c, -1);
  return occ;
}

/** Whether a room fits at its place: inside the deck and on free tiles (ignoring room `skip`). */
export function fits(l: DeckLayout, r: PlacedRoom, skip = -1, occ = occupancy(l)): boolean {
  const [w, h] = size(r);
  if (r.deck < 0 || r.deck >= l.decks || r.x < 0 || r.y < 0 || r.x + w > DECK_W || r.y + h > DECK_H)
    return false;
  for (const t of roomTiles(r)) {
    const o = occ.get(t);
    if (o !== undefined && (o < 0 || o !== skip)) return false;
  }
  return true;
}

export interface Door {
  deck: number;
  /** The tile inside the room and the tile it opens onto. */
  x: number;
  y: number;
  nx: number;
  ny: number;
  room: number;
  /** Room index on the other side, or -1 for a corridor or shaft. */
  to: number;
}

const DIRS: [number, number][] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

/**
 * Doors: one from each room onto each neighbouring room and one onto the corridors, at the middle of
 * the run of wall they share.
 */
export function doors(l: DeckLayout, occ = occupancy(l)): Door[] {
  const out: Door[] = [];
  l.rooms.forEach((r, k) => {
    const [w, h] = size(r);
    const runs = new Map<number, Door[]>();
    for (let y = r.y; y < r.y + h; y++)
      for (let x = r.x; x < r.x + w; x++)
        for (const [dx, dy] of DIRS) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx >= r.x && nx < r.x + w && ny >= r.y && ny < r.y + h) continue;
          if (nx < 0 || ny < 0 || nx >= DECK_W || ny >= DECK_H) continue;
          const o = occ.get(tileId(r.deck, nx, ny));
          if (o === undefined) continue;
          const to = o < 0 ? -1 : o;
          if (to >= 0 && to < k) continue; // the other room already opened this door
          const list = runs.get(to) ?? [];
          list.push({ deck: r.deck, x, y, nx, ny, room: k, to });
          runs.set(to, list);
        }
    for (const list of runs.values()) out.push(list[Math.floor(list.length / 2)]!);
  });
  return out;
}

/**
 * Rooms reachable from the bridge (room indices): through doors, along corridors on a deck and up and
 * down the shafts.
 */
export function reachable(l: DeckLayout, occ = occupancy(l)): Set<number> {
  const start = l.rooms.findIndex((r) => r.key === "bridge");
  const seen = new Set<number>();
  if (start < 0) return seen;
  const ds = doors(l, occ);
  const byRoom = new Map<number, Door[]>();
  for (const d of ds) {
    for (const k of [d.room, d.to]) if (k >= 0) byRoom.set(k, [...(byRoom.get(k) ?? []), d]);
  }
  const tilesSeen = new Set<number>();
  const rooms: number[] = [start];
  seen.add(start);
  const walk = (t0: number) => {
    // Flood the open tiles (corridors and shafts) from t0, entering rooms through their doors.
    const stack = [t0];
    while (stack.length) {
      const t = stack.pop()!;
      if (tilesSeen.has(t)) continue;
      tilesSeen.add(t);
      const [d, x, y] = tileOf(t);
      for (const [dx, dy] of DIRS) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= DECK_W || ny >= DECK_H) continue;
        const n = tileId(d, nx, ny);
        const o = occ.get(n);
        if (o === -1 || o === -2) stack.push(n);
      }
      if (occ.get(t) === -2) for (let e = 0; e < l.decks; e++) if (e !== d) stack.push(tileId(e, x, y));
      for (const door of ds)
        if (door.to === -1 && door.deck === d && door.nx === x && door.ny === y && !seen.has(door.room)) {
          seen.add(door.room);
          rooms.push(door.room);
        }
    }
  };
  while (rooms.length) {
    const k = rooms.pop()!;
    for (const d of byRoom.get(k) ?? []) {
      if (d.to === -1) walk(tileId(d.deck, d.nx, d.ny));
      else {
        const other = d.room === k ? d.to : d.room;
        if (!seen.has(other)) {
          seen.add(other);
          rooms.push(other);
        }
      }
    }
  }
  return seen;
}

const vitalOf = (key: string): number => FITTING.get(key)?.vital ?? 0;
const tilesOf = (key: string): number => FITTING.get(key)?.tiles ?? 0;

/** Interior rooms a set of fittings asks for: the bridge, then the most vital and the largest first. */
export function roomsWanted(f: Fittings): string[] {
  const out: string[] = [];
  for (const k of FITTINGS) if (k.tiles > 0) for (let n = 0; n < (f[k.key] ?? 0); n++) out.push(k.key);
  const rank = (k: string) => (k === "bridge" ? 9 : vitalOf(k));
  return out.sort((p, q) => rank(q) - rank(p) || tilesOf(q) - tilesOf(p) || (p < q ? -1 : p > q ? 1 : 0));
}

/** The middle of a deck, where the halls cross and the shafts run. */
export const CX = DECK_W >> 1;
export const CY = DECK_H >> 1;
/** Room tiles a deck takes before a layout opens the next one (the rest is halls and margin). */
export const DECK_ROOMS = 480;

/** Whether a room at r touches a corridor or shaft, and how many tiles of other rooms, along its walls. */
function contacts(
  r: PlacedRoom,
  occ: Map<number, number>,
  rooms: PlacedRoom[] = [],
): { open: boolean; rooms: number; vital: number } {
  const [w, h] = size(r);
  let open = false;
  let touching = 0;
  let vital = 0;
  const look = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= DECK_W || y >= DECK_H) return;
    const o = occ.get(tileId(r.deck, x, y));
    if (o === undefined) return;
    if (o < 0) open = true;
    else {
      touching++;
      const k = rooms[o];
      if (k) vital += vitalOf(k.key);
    }
  };
  for (let x = r.x; x < r.x + w; x++) {
    look(x, r.y - 1);
    look(x, r.y + h);
  }
  for (let y = r.y; y < r.y + h; y++) {
    look(r.x - 1, y);
    look(r.x + w, y);
  }
  return { open, rooms: touching, vital };
}

/** Tiles of a deck in use (room, hall or shaft) and their bounding box. */
function deckBox(occ: Map<number, number>, deck: number): [number, number, number, number] | null {
  let x0 = DECK_W;
  let y0 = DECK_H;
  let x1 = -1;
  let y1 = -1;
  for (const t of occ.keys()) {
    const [d, x, y] = tileOf(t);
    if (d !== deck) continue;
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x);
    y1 = Math.max(y1, y);
  }
  return x1 < 0 ? null : [x0, y0, x1, y1];
}

/**
 * The best free place for a room on one deck: touching a hall (required when `hall`) or another room,
 * as near the middle as it can be (vital rooms are placed first, so they end up deepest), packed
 * against what is already there.
 */
function bestSpot(
  l: DeckLayout,
  occ: Map<number, number>,
  key: string,
  deck: number,
  hall: boolean,
): PlacedRoom | null {
  const box = deckBox(occ, deck) ?? [CX, CY, CX, CY];
  let best: PlacedRoom | null = null;
  let bestScore = Infinity;
  for (const rot of [false, true]) {
    const [w, h] = size({ key, rot });
    for (let y = Math.max(0, box[1] - h - 1); y <= Math.min(DECK_H - h, box[3] + 1); y++)
      for (let x = Math.max(0, box[0] - w - 1); x <= Math.min(DECK_W - w, box[2] + 1); x++) {
        const r = { key, deck, x, y, rot };
        const dx = x + w / 2 - (CX + 0.5);
        const dy = (y + h / 2 - (CY + 0.5)) * 1.6; // decks are long: grow along them
        const dist = Math.hypot(dx, dy);
        if (dist - 3 >= bestScore || !fits(l, r, -1, occ)) continue;
        const c = contacts(r, occ, l.rooms);
        if (!c.open && (hall || c.rooms === 0)) continue;
        // Expendable rooms are drawn to the walls of vital ones, to stand between them and the hull.
        const shield = vitalOf(key) < 2 ? 0.25 * c.vital : 0;
        const score = dist + (c.open ? 0 : 2) - 0.15 * Math.min(c.rooms, 12) - shield;
        if (score < bestScore) {
          best = r;
          bestScore = score;
        }
      }
  }
  return best;
}

/** Lays a hall from (x, y) one step at a time in (dx, dy) over free tiles, for at most n tiles. */
function hall(
  l: DeckLayout,
  occ: Map<number, number>,
  deck: number,
  x: number,
  y: number,
  dx: number,
  dy: number,
  n: number,
): void {
  for (let k = 0; k < n; k++, x += dx, y += dy) {
    if (x < 0 || y < 0 || x >= DECK_W || y >= DECK_H) return;
    const t = tileId(deck, x, y);
    const o = occ.get(t);
    if (o !== undefined && o >= 0) return;
    if (o === undefined) {
      l.corridors.push(t);
      occ.set(t, -1);
    }
  }
}

const ARMS: [number, number][] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

/** The halls a deck starts from: a short cross where the shafts run. */
function seedDeck(l: DeckLayout, occ: Map<number, number>, deck: number): void {
  for (const [dx, dy] of ARMS) hall(l, occ, deck, CX, CY, dx, dy, dx ? 4 : 3);
}

/** Lengthens the arms of a deck's cross by n tiles, from where each one ends. */
function growArms(l: DeckLayout, occ: Map<number, number>, deck: number, n: number): boolean {
  let grew = false;
  for (const [dx, dy] of ARMS) {
    let x = CX;
    let y = CY;
    while (occ.get(tileId(deck, x + dx, y + dy)) === -1) {
      x += dx;
      y += dy;
    }
    const before = l.corridors.length;
    hall(l, occ, deck, x + dx, y + dy, dx, dy, n);
    if (l.corridors.length > before) grew = true;
  }
  return grew;
}

/** A ring hall just outside everything on the deck so far, joined to the cross. */
function ringHall(l: DeckLayout, occ: Map<number, number>, deck: number): void {
  const box = deckBox(occ, deck);
  if (!box) return;
  const x0 = Math.max(0, box[0] - 1);
  const y0 = Math.max(0, box[1] - 1);
  const x1 = Math.min(DECK_W - 1, box[2] + 1);
  const y1 = Math.min(DECK_H - 1, box[3] + 1);
  hall(l, occ, deck, x0, y0, 1, 0, x1 - x0);
  hall(l, occ, deck, x1, y0, 0, 1, y1 - y0);
  hall(l, occ, deck, x1, y1, -1, 0, x1 - x0);
  hall(l, occ, deck, x0, y1, 0, -1, y1 - y0);
  growArms(l, occ, deck, DECK_W);
}

/**
 * Removes halls that lead nowhere: dead ends beside no room, one tile at a time back to a junction or a
 * door, as long as that lays no more vital wall open to space. Loops stay: they are a second way round.
 */
function prune(l: DeckLayout, occ: Map<number, number>): void {
  const shafts = new Set(l.shafts);
  const vitalOpen = (q: DeckLayout) => {
    const e = exposure(q, occ);
    return e.hull.reduce((n, m, k) => n + m * vitalOf(q.rooms[k]!.key), 0);
  };
  let open = vitalOpen(l);
  for (let changed = true; changed;) {
    changed = false;
    for (const t of [...l.corridors]) {
      const [d, x, y] = tileOf(t);
      if (shafts.has(y * DECK_W + x)) continue;
      let halls = 0;
      let room = false;
      for (const [dx, dy] of DIRS) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= DECK_W || ny >= DECK_H) continue;
        const o = occ.get(tileId(d, nx, ny));
        if (o === undefined) continue;
        if (o < 0) halls++;
        else room = true;
      }
      if (room || halls > 1) continue;
      const without = l.corridors.filter((c) => c !== t);
      occ.delete(t);
      const after = vitalOpen({ ...l, corridors: without });
      if (after <= open) {
        l.corridors = without;
        open = after;
        changed = true;
      } else occ.set(t, -1);
    }
  }
}

/** Places one room somewhere on the ship, opening a new deck if none has space. */
function placeAnywhere(l: DeckLayout, occ: Map<number, number>, key: string, prefer: number): boolean {
  const vital = vitalOf(key) >= 2;
  const order = [prefer, ...Array.from({ length: l.decks }, (_, k) => k).filter((k) => k !== prefer)];
  const used = (d: number) => l.rooms.filter((r) => r.deck === d).reduce((n, r) => n + tilesOf(r.key), 0);
  // The room budget of a deck gives way only when no new deck can be opened.
  for (const pass of l.decks >= MAX_DECKS ? [0, 1] : [0])
    for (const d of order) {
      if (pass === 0 && used(d) + tilesOf(key) > DECK_ROOMS) continue;
      let spot = bestSpot(l, occ, key, d, vital);
      for (let k = 0; !spot && vital && k < 6 && growArms(l, occ, d, 2); k++)
        spot = bestSpot(l, occ, key, d, true);
      spot ??= bestSpot(l, occ, key, d, false);
      if (spot) {
        l.rooms.push(spot);
        for (const t of roomTiles(spot)) occ.set(t, l.rooms.length - 1);
        return true;
      }
    }
  if (l.decks >= MAX_DECKS) return false;
  const d = l.decks;
  l.decks++;
  const shaft = CY * DECK_W + CX;
  if (!l.shafts.includes(shaft)) l.shafts.push(shaft);
  for (let e = 0; e < l.decks; e++) {
    const t = tileId(e, CX, CY);
    if (!occ.has(t) || occ.get(t)! < 0) occ.set(t, -2);
  }
  seedDeck(l, occ, d);
  return placeAnywhere(l, occ, key, d);
}

/**
 * Lays the rooms out like an onion, deck by deck: halls cross in the middle of each deck; the vital
 * and important rooms are placed first, as near the crossing as they fit, each on a hall; a ring hall
 * goes round them with spokes out through it; then the useful and expendable rooms (stores, holds,
 * sinks) are packed outside, onto the halls or against each other, so they stand between the hull and
 * what the ship cannot lose. Halls that lead nowhere are taken away again.
 */
export function autoLayout(f: Fittings): DeckLayout {
  const keys = roomsWanted(f);
  const total = keys.reduce((n, k) => n + tilesOf(k), 0);
  const decks = Math.min(MAX_DECKS, Math.max(1, Math.ceil(total / DECK_ROOMS)));
  const l: DeckLayout = { decks, rooms: [], corridors: [], shafts: decks > 1 ? [CY * DECK_W + CX] : [] };
  const occ = occupancy(l);
  for (let d = 0; d < decks; d++) seedDeck(l, occ, d);
  // Each deck gets its share of every kind, so each has a core and a shell; the bridge is on deck 1.
  const share: string[][] = Array.from({ length: decks }, () => []);
  const load = new Array<number>(decks).fill(0);
  for (const k of keys) {
    const d = k === "bridge" ? 0 : load.indexOf(Math.min(...load));
    share[d]!.push(k);
    load[d]! += tilesOf(k);
  }
  for (let d = 0; d < decks; d++) {
    const inner = share[d]!.filter((k) => vitalOf(k) >= 2);
    const outer = share[d]!.filter((k) => vitalOf(k) < 2);
    for (const k of inner) placeAnywhere(l, occ, k, d);
    ringHall(l, occ, d);
    // Spokes out through the ring, for the shell to open onto.
    growArms(l, occ, d, 6);
    for (const k of outer) placeAnywhere(l, occ, k, d);
  }
  prune(l, occ);
  return l;
}

/** A place for one more room, by the same rules as the layout (a new deck if the others are full). */
export function placeRoom(l: DeckLayout, key: string): DeckLayout {
  const out: DeckLayout = { ...l, rooms: [...l.rooms], corridors: [...l.corridors], shafts: [...l.shafts] };
  const occ = occupancy(out);
  placeAnywhere(out, occ, key, 0);
  return out;
}

/**
 * Brings a layout in line with the fittings: rooms of a kind beyond its count are taken out (the last
 * placed first) and new ones are placed where the layout would put them.
 */
export function syncLayout(l: DeckLayout, f: Fittings): DeckLayout {
  const want = new Map<string, number>();
  for (const k of roomsWanted(f)) want.set(k, (want.get(k) ?? 0) + 1);
  const have = new Map<string, number>();
  const keep = new Set<number>();
  l.rooms.forEach((r, k) => {
    const n = have.get(r.key) ?? 0;
    if (n < (want.get(r.key) ?? 0)) {
      have.set(r.key, n + 1);
      keep.add(k);
    }
  });
  let out: DeckLayout = { ...l, rooms: l.rooms.filter((_, k) => keep.has(k)) };
  for (const key of roomsWanted(f)) {
    const n = have.get(key) ?? 0;
    if (n >= (want.get(key) ?? 0)) continue;
    have.set(key, n + 1);
    out = placeRoom(out, key);
  }
  return out;
}

/** Empty tiles open to space: those joined to the edge of their deck through other empty tiles. */
export function exterior(l: DeckLayout, occ = occupancy(l)): Set<number> {
  const out = new Set<number>();
  const stack: number[] = [];
  for (let d = 0; d < l.decks; d++)
    for (let x = 0; x < DECK_W; x++)
      for (let y = 0; y < DECK_H; y++)
        if (x === 0 || y === 0 || x === DECK_W - 1 || y === DECK_H - 1) stack.push(tileId(d, x, y));
  while (stack.length) {
    const t = stack.pop()!;
    if (out.has(t) || occ.has(t)) continue;
    out.add(t);
    const [d, x, y] = tileOf(t);
    for (const [dx, dy] of DIRS) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx >= 0 && ny >= 0 && nx < DECK_W && ny < DECK_H) stack.push(tileId(d, nx, ny));
    }
  }
  return out;
}

export interface Exposure {
  /** Metres of each room's wall that are hull, open to space, and its whole wall. */
  hull: number[];
  wall: number[];
  /** Share of the vital-weighted wall of the rooms that is inside the ship (1: nothing on the hull). */
  protection: number;
  /** Vital rooms (3) with wall on the hull. */
  vitalOnHull: number[];
}

/**
 * Which rooms face space. Hits come in through the hull, so a ship wants its vital rooms deep inside,
 * behind holds, stores and halls.
 */
export function exposure(l: DeckLayout, occ = occupancy(l), out = exterior(l, occ)): Exposure {
  const hullM: number[] = [];
  const wall: number[] = [];
  let exposed = 0;
  let total = 0;
  const vitalOnHull: number[] = [];
  l.rooms.forEach((r, k) => {
    const [w, h] = size(r);
    let n = 0;
    const edge = (x: number, y: number) => {
      if (x < 0 || y < 0 || x >= DECK_W || y >= DECK_H || out.has(tileId(r.deck, x, y))) n++;
    };
    for (let x = r.x; x < r.x + w; x++) {
      edge(x, r.y - 1);
      edge(x, r.y + h);
    }
    for (let y = r.y; y < r.y + h; y++) {
      edge(r.x - 1, y);
      edge(r.x + w, y);
    }
    hullM.push(n);
    wall.push(2 * (w + h));
    const v = vitalOf(r.key);
    exposed += v * n;
    total += v * 2 * (w + h);
    if (v >= 3 && n > 0) vitalOnHull.push(k);
  });
  return { hull: hullM, wall, protection: total > 0 ? 1 - exposed / total : 1, vitalOnHull };
}

/** Corridor and shaft tiles (a shaft counts on every deck): they add to the frame but hold no room. */
export function openTiles(l: DeckLayout): number {
  let n = 0;
  for (const o of occupancy(l).values()) if (o < 0) n++;
  return n;
}

export interface DeckCheck {
  /** Interior fittings without a room on the plan, by key. */
  unplaced: Record<string, number>;
  /** Rooms the bridge cannot reach. */
  cutOff: number[];
  corridorTiles: number;
  /** Tiles of the frame: rooms, corridors and shafts on every deck. */
  frameTiles: number;
  exposure: Exposure;
}

export function checkLayout(l: DeckLayout, f: Fittings): DeckCheck {
  const occ = occupancy(l);
  const placed = new Map<string, number>();
  for (const r of l.rooms) placed.set(r.key, (placed.get(r.key) ?? 0) + 1);
  const unplaced: Record<string, number> = {};
  for (const k of roomsWanted(f)) {
    const n = placed.get(k) ?? 0;
    if (n > 0) placed.set(k, n - 1);
    else unplaced[k] = (unplaced[k] ?? 0) + 1;
  }
  const seen = reachable(l, occ);
  const cutOff = l.rooms.map((_, k) => k).filter((k) => !seen.has(k));
  let open = 0;
  let frame = 0;
  for (const o of occ.values()) {
    frame++;
    if (o < 0) open++;
  }
  return { unplaced, cutOff, corridorTiles: open, frameTiles: frame, exposure: exposure(l, occ) };
}
