import { dayOfT } from "./hist/calendar";
import type { HistoryEvent } from "./hist/record";
import { AU, SUN_GM } from "./sim/constants";
import { GOODS } from "./hist/goods";
import type { Game } from "./game";
import { crewing, roleName, type Hand } from "./sim/ship/crew";
import { fittingTotals, type FittingTotals } from "./sim/ship/parts";
import { ionPower, type ShipSpec } from "./sim/ship/spec";

/**
 * The ship's company lives with the game clock (ship-systems-design.md §3–4): a day at a time, eating
 * the stores at sea, paid monthly, its morale drifting with the ship's life. The hands become people of
 * the live world as soon as it is running, and their losses enter its chronicle.
 */

/** What the company needs to know of the ship as built. */
export function shipNeeds(spec: ShipSpec): { totals: FittingTotals; sailArea: number; plant: number } {
  return {
    totals: fittingTotals(spec.design?.fittings ?? {}),
    sailArea: spec.sail.area,
    plant: ionPower(spec.ion),
  };
}

/** Price of a tonne of stores at a port: food and volatiles at the port's prices (or a fair average). */
export function storesPrice(game: Game, habitat: number): number {
  const d = game.live?.detail;
  if (!d || d.habitat !== habitat || !d.settled) return 18;
  let food = 0;
  let nf = 0;
  let vol = 0;
  let nv = 0;
  GOODS.forEach((g, k) => {
    const p = d.prices[k]!;
    if (!(p > 0)) return;
    if (g.category === "food" && g.value <= 1.2) {
      food += p;
      nf++;
    } else if (g.category === "volatiles" && g.value <= 1.2) {
      vol += p;
      nv++;
    }
  });
  if (!nf || !nv) return 18;
  return 0.6 * (food / nf) + 0.4 * (vol / nv);
}

/** One beat of the company (call often; it lives whole days). */
export function crewTick(game: Game): void {
  const c = game.company;
  const ship = game.ship;
  const need = shipNeeds(ship.built);
  const day = Math.floor(dayOfT(game.clock.t));
  if (day > c.day) c.advance(day, { totals: need.totals, docked: ship.dockedAt });
  // A refit may have shrunk the store rooms.
  if (c.stores > need.totals.stores) c.stores = need.totals.stores;
  const w = crewing(c.hands, need.totals, need.sailArea, need.plant);
  ship.setCrewing(w.sail, w.ion);
  const live = game.live;
  if (live?.status !== "ready") return;
  // Hands become people of the world.
  const fresh = c.unenlisted();
  if (fresh.length) {
    const ok = live.enlist(
      fresh.map((h: Hand) => ({
        key: String(h.id),
        name: h.name,
        born: h.born,
        home: h.home,
        traits: h.traits,
        role: h.role,
      })),
    );
    if (ok) for (const h of fresh) c.enlisting.add(h.id);
  }
  for (const l of c.takeLost()) {
    if (l.hand.person < 0) continue;
    const at = l.habitat >= 0 ? ` at ${game.world.habitats[l.habitat]?.name ?? "a port"}` : "";
    live.act({
      kind: "crewLost",
      person: l.hand.person,
      how: l.cause.startsWith("died") ? "died" : "deserted",
      habitat: l.habitat,
      text: `${l.hand.name}, ${roleName(l.hand.role)}, ${l.cause}${at}`,
    });
  }
}

/** Reach of the ship's bone reader (AU; 0: none aboard, or no bone chamber to read in). */
export function boneReach(game: Game): number {
  const t = shipNeeds(game.ship.built).totals;
  const reader = game.company.hands.filter((h) => h.role === "boneReader");
  if (!reader.length || !((t.crew.boneReader ?? 0) > 0)) return 0;
  return 1.5 + 0.15 * Math.max(...reader.map((h) => h.craft));
}

/** Days news takes by ship between two orbits (as the history's merchants carry it). */
function newsDays(game: Game, i: number, j: number): number {
  const a = (k: number) => game.world.habitats[k]!.elements.a;
  const s = (a(i) + a(j)) / 2;
  return Math.max(10, (0.6 * Math.PI * Math.sqrt((s * s * s) / SUN_GM)) / 86400);
}

export interface HeardNews {
  event: HistoryEvent;
  /** How it reached the captain. */
  how: "bones" | "port" | "here";
}

/**
 * What the captain has heard of the world (ship-systems-design.md §4): news travels by ship, so the
 * captain knows what ships had brought to the last port by the time they lay there, and what happens
 * where the ship lies. A bone reader hears everything within the bone's reach the day it happens.
 */
export function heardNews(game: Game, limit = 14): HeardNews[] {
  const rp = game.live?.view;
  if (!rp) return [];
  const today = Math.floor(dayOfT(game.clock.t));
  const c = game.company;
  const reach = boneReach(game) * AU;
  const docked = game.ship.dockedAt;
  const r = game.ship.state.r;
  const evs = rp.index.events;
  const out: HeardNews[] = [];
  for (let k = evs.length - 1; k >= 0 && out.length < limit; k--) {
    const e = evs[k]!;
    if (e.day > today) continue;
    if (today - e.day > 3 * 365) break;
    const h = e.habitats[0] ?? -1;
    if (h < 0) continue;
    let how: HeardNews["how"] | null = null;
    if (docked !== null && h === docked) how = "here";
    else if (reach > 0 && today - e.day < 120) {
      const p = game.eph.stateAt(h, game.clock.t);
      if (Math.hypot(p.x - r[0], p.y - r[1], p.z - r[2]) <= reach) how = "bones";
    }
    if (!how && c.lastHabitat >= 0 && e.day + newsDays(game, h, c.lastHabitat) <= c.lastPort) how = "port";
    if (how) out.push({ event: e, how });
  }
  return out;
}
