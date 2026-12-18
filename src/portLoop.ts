import type { Game } from "./game";
import { dayOfT } from "./hist/calendar";
import { FLAG } from "./hist/liveState";
import { drawBackground, type Background, type Rumour } from "./sim/ship/background";
import { Rng } from "./sim/rng";
import { pastWorld } from "./crewLoop";
import { errandOffer, portPeople, type ErrandOffer, type PortInfo, type PortPerson } from "./sim/port/people";

/**
 * People in port, drawn when the ship docks (docs/port-people-design.md): from what the record and the
 * live world say of the port. Only the captain's dealings with them are kept (game.port, a PortLedger).
 */

/** What the record says of a port today (null: no history at hand, or nobody lives there). */
export function portInfo(game: Game, h: number): PortInfo | null {
  const v = game.live?.view;
  const st = game.live?.state;
  if (!v || !st) return null;
  const day = Math.floor(dayOfT(game.clock.t));
  const owner = st.owner[h] ?? -1;
  if (owner < 0) return null;
  const a = v.arrays;
  const ix = v.index;
  const alive = (from: number, to: number) => from <= day && (to < 0 || to > day);

  let ownerSince = 0;
  const ol = a.ownerLog;
  for (let k = 0; k < ol.length && ol[k]! <= day; k += 3) if (ol[k + 1] === h) ownerSince = ol[k]!;

  const strikes: number[] = [];
  for (let k = 0; k < a.plague.length && a.plague[k]! <= day; k += 5)
    if (a.plague[k + 1] === h) strikes.push(a.plague[k]!);
  const rl = a.raidLog;
  const baseOf = new Map<number, number>();
  for (let k = 0; k < rl.length && rl[k]! <= day; k += 5) {
    if (rl[k + 2] === 0) baseOf.set(rl[k + 1]!, rl[k + 3]!);
    else if (rl[k + 3] === h) strikes.push(rl[k]!);
  }

  // An outlaw band based on the port's own lanes (orbits within 6 %).
  const aHere = game.world.habitats[h]!.elements.a;
  let band: PortInfo["band"] = null;
  for (const b of ix.bands ?? []) {
    if (!alive(b.founded, b.ended)) continue;
    const base = baseOf.get(b.id) ?? b.base;
    const ab = game.world.habitats[base]?.elements.a;
    if (ab !== undefined && Math.abs(ab - aHere) <= 0.06 * aHere) {
      band = { id: b.id, name: b.name, base };
      break;
    }
  }

  const fac = st.factions.find((f) => f.seat === h);
  const pol = game.live?.polity(owner);
  return {
    port: h,
    owner,
    ownerSince,
    population: st.pop[h] ?? v.population(h),
    faith: v.faiths()[h] ?? -1,
    guilds: (ix.guilds ?? [])
      .filter((g) => g.home === h && alive(g.founded, g.ended))
      .map((g) => ({ id: g.id, name: g.name })),
    faction: fac ? { id: fac.id, name: fac.name, leader: fac.leader } : null,
    band,
    bauble: v.baubleAt(h) >= 0,
    capital: pol?.capital === h,
    ruler: pol?.ruler ?? -1,
    war: ((st.flags[h] ?? 0) & (FLAG.besieged | FLAG.blockaded)) !== 0,
    strikes,
  };
}

/** A port person with their past, and the errand they would give. */
export interface PortFolk {
  p: PortPerson;
  bg: Background | null;
  errand: ErrandOffer | null;
}

const cache = new Map<string, PortFolk[]>();

/** The people of a port today (cached for the day; nothing is stored). */
export function portFolk(game: Game, h: number): PortFolk[] {
  const day = Math.floor(dayOfT(game.clock.t));
  const key = `${h}:${day}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const info = portInfo(game, h);
  const v = game.live?.view;
  const st = game.live?.state;
  const w = pastWorld(game);
  if (!info || !v || !st || !w) return [];
  const seed = game.world.config.seed;
  const names = v.arrays.personGiven.length;
  const people = portPeople(seed, info, day, (x) =>
    x >= 0 && x < names ? { name: v.personName(x), born: v.arrays.personBorn[x]! } : null,
  );
  // Other ports of the realm on lanes the ship can reach (orbits within a third of this one).
  const hab = game.world.habitats;
  const aHere = hab[h]!.elements.a;
  const ports: { id: number; name: string; a: number }[] = [];
  for (let k = 0; k < hab.length; k++)
    if (k !== h && st.owner[k] === info.owner && Math.abs(hab[k]!.elements.a - aHere) < aHere / 3)
      ports.push({ id: k, name: hab[k]!.name, a: hab[k]!.elements.a });
  const shipName = (id: number) => st.ships.find((s) => s.id === id)?.name ?? null;
  const out = people.map((p) => {
    const bg = drawBackground(
      v,
      w,
      { key: p.key, role: p.past, traits: p.traits, born: p.born, home: h, day },
      seed,
    );
    const extra = trade(game, p, info, day);
    const full = extra.length ? { ...bg, rumours: [...extra, ...bg.rumours].slice(0, 3) } : bg;
    return {
      p,
      bg: full,
      errand: errandOffer(p, bg.goal, ports, aHere, h, shipName, (x) => hab[x]?.name ?? "a port"),
    };
  });
  cache.set(key, out);
  if (cache.size > 6) cache.delete(cache.keys().next().value!);
  return out;
}

/** The captain's standing with a realm (trust − suspicion; 0 for none). */
export function standingWith(game: Game, polity: number): number {
  const st = game.live?.state;
  if (!st || polity < 0) return 0;
  return (st.trust[polity] ?? 0) - (st.suspicion[polity] ?? 0);
}

/**
 * What a port person knows by their trade: a fence where their band lies (sometimes a cover, a place
 * the band left), talkers and brokers the runs of the ships that call here.
 */
function trade(game: Game, p: PortPerson, info: PortInfo, day: number): Rumour[] {
  const st = game.live?.state;
  const hab = game.world.habitats;
  if (!st) return [];
  const r = new Rng(hashText(`trade:${p.key}`));
  const greed = p.traits.includes("greedy") ? 1.5 : 1;
  const price = (b: number) => Math.round(b * greed * (0.8 + 0.4 * r.next()));
  if (p.slot.kind === "fence" && info.band) {
    const lie = r.next() < 0.2;
    const place = lie ? (info.band.base + 1 + Math.floor(r.next() * 50)) % hab.length : info.band.base;
    return [
      {
        kind: "base",
        text: `The ${info.band.name.replace(/^the /, "")} keep their base at ${hab[place]!.name}.`,
        ref: info.band.id,
        places: [place],
        day,
        how: "saw",
        truth: !lie,
        price: price(350),
      },
    ];
  }
  if (p.slot.kind !== "talker" && p.slot.kind !== "broker") return [];
  if (r.next() < 0.4) return [];
  const calling = st.ships.filter((s) => s.from === info.port || s.to === info.port || s.home === info.port);
  if (!calling.length) return [];
  const s = calling[Math.floor(r.next() * calling.length)]!;
  const ports = [...new Set([s.home, s.from, s.to].filter((x) => x >= 0))];
  return [
    {
      kind: "run",
      text: `The ${s.name} plies between ${ports.map((x) => hab[x]!.name).join(", ")}.`,
      ref: s.id,
      places: ports,
      day,
      how: "heard",
      truth: true,
      price: price(90),
    },
  ];
}

function hashText(s: string): number {
  let h = 0x811c9dc5;
  for (let k = 0; k < s.length; k++) h = Math.imul(h ^ s.charCodeAt(k), 0x01000193);
  return h >>> 0;
}
