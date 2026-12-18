import { dayOfT } from "./hist/calendar";
import type { HistoryEvent } from "./hist/record";
import { AU, SUN_GM } from "./sim/constants";
import { GOODS } from "./hist/goods";
import type { Game } from "./game";
import { crewing, hasKnack, roleName, type Hand } from "./sim/ship/crew";
import { drawBackground, type Background, type PastWorld, type Rumour } from "./sim/ship/background";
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
  const price = 0.6 * (food / nf) + 0.4 * (vol / nv);
  // A hand who speaks for the port's faith gets the faithful's price.
  const faith = portFaith(game, habitat);
  return faith >= 0 && game.company.hands.some((h) => hasKnack(h, "faith", faith)) ? 0.9 * price : price;
}

/** Faith of a habitat today (−1: none known). */
export function portFaith(game: Game, habitat: number): number {
  const v = game.live?.view;
  return v ? (v.faiths()[habitat] ?? -1) : -1;
}

/** The world as a hand's past is drawn from it (null until the history is at hand). */
export function pastWorld(game: Game): PastWorld | null {
  const s = game.live?.state;
  if (!s || !game.live?.view) return null;
  return {
    habitats: game.world.habitats,
    ships: s.ships,
    navy: (p) => game.live?.polity(p)?.navy ?? null,
  };
}

const pasts = new Map<string, Background>();

/**
 * A hand's past (crew-backgrounds-design.md), drawn from the world's history up to the day they were met;
 * null until the history is at hand. Candidates are drawn once per offer, hands once and kept.
 */
export function backgroundOf(game: Game, h: Hand, day: number): Background | null {
  if (h.bg) return h.bg;
  const v = game.live?.view;
  const w = pastWorld(game);
  if (!v || !w) return null;
  const key = h.key ?? `hand:${h.id}:${h.born}`;
  let bg = pasts.get(key);
  if (!bg) {
    bg = drawBackground(
      v,
      w,
      { key, role: h.role, traits: h.traits, born: h.born, home: h.home, day },
      game.world.config.seed,
    );
    pasts.set(key, bg);
    if (pasts.size > 400) pasts.delete(pasts.keys().next().value!);
  }
  return bg;
}

/** What a rumour told to the captain does: a ship's run makes her a contact wherever she sails it. */
export function actOnRumour(game: Game, r: Rumour): string | null {
  if (r.kind !== "run") return null;
  const s = game.live?.state?.ships.find((x) => x.id === r.ref);
  game.contacts.hear(r.ref);
  if (s && s.at < 0 && !(r.places.includes(s.from) || r.places.includes(s.to)))
    return `the ${s.name} is not on her old run just now`;
  return null;
}

/** One beat of the company (call often; it lives whole days). */
export function crewTick(game: Game): void {
  const c = game.company;
  const ship = game.ship;
  const need = shipNeeds(ship.built);
  const day = Math.floor(dayOfT(game.clock.t));
  const st = game.live?.state;
  const docked = ship.dockedAt;
  if (day > c.day)
    c.advance(day, {
      totals: need.totals,
      docked,
      port:
        docked !== null && st
          ? { polity: st.owner[docked] ?? -1, faith: portFaith(game, docked) }
          : undefined,
      flag: st ? st.flag : undefined,
    });
  // The hands' pasts, once the history is at hand.
  for (const h of c.hands)
    if (!h.bg) {
      const bg = backgroundOf(game, h, h.hired);
      if (bg) {
        h.bg = bg;
        c.version++;
      }
    }
  // Goals the world decides.
  if (st && game.live?.view) {
    const bands = game.live.view.index.bands;
    c.checkGoals({
      bandBroken: (b) => {
        const e = bands[b]?.ended ?? -1;
        return e >= 0 && e <= day;
      },
      ownerOf: (h) => st.owner[h] ?? -1,
      trusted: (p) => {
        const sc = (st.trust[p] ?? 0) - (st.suspicion[p] ?? 0);
        return sc > 0.15;
      },
    });
  }
  // Errands past their day.
  for (const e of game.port.overdue(day))
    ship.note(`The errand for ${e.from} is overdue: they will think less of the captain`);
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
