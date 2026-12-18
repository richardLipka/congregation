/**
 * People in port, generated on demand (docs/port-people-design.md). A port has slots that follow from
 * what it is (a market, a guild hall, a faith, a faction's seat, an outlaw base near by, a bauble, a
 * capital); a slot is filled for a tenure by someone drawn from the seed of world, port, slot and
 * tenure. Tenures end in their own time, and early when the port changes hands or is struck by plague
 * or raid. Nobody is stored: the same port shows the same people within a tenure.
 */
import { Rng } from "../rng";
import { FAMILY, GIVEN } from "../../hist/names";
import { CREW_TRAITS, type CrewTrait } from "../ship/crew";
import type { Role } from "../ship/parts";

const YEAR = 365.25;

export const SLOTS = {
  harbourmaster: { title: "Harbourmaster", tenure: 12, past: "navigator", rumours: true },
  factor: { title: "Factor", tenure: 8, past: "engineer", rumours: true },
  broker: { title: "Broker", tenure: 4, past: "cook", rumours: true },
  priest: { title: "Priest", tenure: 15, past: "surgeon", rumours: false },
  organiser: { title: "Organiser", tenure: 3, past: "armsman", rumours: true },
  fence: { title: "Fence", tenure: 3, past: "gunner", rumours: true },
  reader: { title: "Field-reader", tenure: 6, past: "fieldReader", rumours: true },
  officer: { title: "Officer of the realm", tenure: 5, past: "gunner", rumours: true },
  talker: { title: "Drinker", tenure: 1, past: "sailhand", rumours: true },
} as const satisfies Record<string, { title: string; tenure: number; past: Role; rumours: boolean }>;
export type SlotKind = keyof typeof SLOTS;

/** Slots that a raid or a plague empties (the officials stay at their posts). */
const FRAGILE: SlotKind[] = ["broker", "fence", "talker", "organiser", "officer"];

/** What a port is, as far as its people go. */
export interface PortInfo {
  port: number;
  /** Owner today (−1: unsettled) and the day it took the port. */
  owner: number;
  ownerSince: number;
  population: number;
  faith: number;
  /** Guild halls here (guild ids) and their names. */
  guilds: { id: number; name: string }[];
  /** A faction with its seat here (−1: none), its name and its leader (a person of the record, −1). */
  faction: { id: number; name: string; leader: number } | null;
  /** An outlaw band based within reach (−1: none). */
  band: { id: number; name: string; base: number } | null;
  bauble: boolean;
  /** Capital of its realm, and the ruler there (a person of the record, −1). */
  capital: boolean;
  ruler: number;
  /** Besieged or blockaded. */
  war: boolean;
  /** Days plague or raids struck the port (any order). */
  strikes: number[];
}

export interface Slot {
  kind: SlotKind;
  /** Which of its kind (0, 1, …), and what it is about (a guild, a faction, a band; −1). */
  n: number;
  ref: number;
  /** The slot's own name ("Factor of the Silver Yards"). */
  title: string;
}

/** The slots of a port today. */
export function portSlots(p: PortInfo): Slot[] {
  if (p.owner < 0) return [];
  const out: Slot[] = [];
  const add = (kind: SlotKind, n = 0, ref = -1, title: string = SLOTS[kind].title) =>
    out.push({ kind, n, ref, title });
  const size = Math.max(0, Math.log10(Math.max(1, p.population)));
  add("harbourmaster");
  p.guilds.forEach((g, k) => add("factor", k, g.id, `Factor of ${g.name}`));
  const brokers = Math.max(1, Math.min(3, Math.round(size - 4)));
  for (let k = 0; k < brokers; k++) add("broker", k);
  if (p.faith >= 0) add("priest");
  if (p.faction) add("organiser", 0, p.faction.id, `Organiser of ${p.faction.name}`);
  if (p.band) add("fence", 0, p.band.id);
  if (p.bauble) {
    add("reader", 0);
    if (size > 5) add("reader", 1);
  }
  if (p.capital || p.war) add("officer", 0, -1, p.capital ? "Officer of the court" : "Officer of the realm");
  const talkers = Math.max(2, Math.min(6, Math.round(size - 2)));
  for (let k = 0; k < talkers; k++) add("talker", k);
  return out;
}

function mix(...xs: number[]): number {
  let h = 0x2545f491;
  for (const x of xs) {
    h ^= Math.imul((x | 0) + 0x7f4a7c15, 0x9e3779b1);
    h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
    h ^= h >>> 13;
  }
  return h >>> 0;
}

const KIND_ID: Record<SlotKind, number> = Object.fromEntries(
  Object.keys(SLOTS).map((k, i) => [k, i + 1]),
) as Record<SlotKind, number>;

/**
 * Who fills a slot on a day: a key that is the same for the whole tenure. A tenure ends in its own time
 * (its length, offset per slot so not all change at once), when the port changes hands, and (for the
 * fragile slots) when plague or raid strikes.
 */
export function tenureKey(seed: number, p: PortInfo, s: Slot, day: number): string {
  const len = SLOTS[s.kind].tenure * YEAR;
  const phase = mix(seed, p.port, KIND_ID[s.kind], s.n, s.ref) % Math.round(len);
  let start = Math.floor((day + phase) / len) * len - phase;
  // A new owner brings new people.
  if (p.ownerSince > start) start = p.ownerSince;
  if (FRAGILE.includes(s.kind)) for (const d of p.strikes) if (d > start && d <= day) start = d;
  return `${p.port}:${s.kind}:${s.n}:${s.ref}:${p.owner}:${Math.round(start)}`;
}

/** A person of a port: drawn from their tenure's key, or a notable person of the record. */
export interface PortPerson {
  /** Stable for the tenure (the ledger's key). */
  key: string;
  slot: Slot;
  name: string;
  traits: CrewTrait[];
  born: number;
  /** A notable person of the history (the ruler, a faction's leader), or −1. */
  person: number;
  /** The role their past is drawn as (background.ts). */
  past: Role;
}

function hashKey(s: string): number {
  let h = 0x811c9dc5;
  for (let k = 0; k < s.length; k++) h = Math.imul(h ^ s.charCodeAt(k), 0x01000193);
  return h >>> 0;
}

/**
 * The people of a port today. Notables of the record fill their own slots (the ruler is the court's
 * voice at a capital; a faction's leader organises it); the rest are drawn.
 */
export function portPeople(
  seed: number,
  p: PortInfo,
  day: number,
  notable: (x: number) => { name: string; born: number } | null,
): PortPerson[] {
  return portSlots(p).map((s) => {
    const key = tenureKey(seed, p, s, day);
    const r = new Rng(mix(seed, hashKey(key)));
    const traits: CrewTrait[] = [];
    for (let k = 0; k < 2; k++)
      if (r.next() < 0.5) {
        const t = CREW_TRAITS[Math.floor(r.next() * CREW_TRAITS.length)]!;
        if (!traits.includes(t)) traits.push(t);
      }
    const young = s.kind === "talker" || s.kind === "fence" || s.kind === "organiser";
    const age = r.range(young ? 20 : 32, young ? 60 : 70);
    let name = `${GIVEN[Math.floor(r.next() * GIVEN.length)]} ${FAMILY[Math.floor(r.next() * FAMILY.length)]}`;
    let born = Math.round(day - age * YEAR);
    let person = -1;
    const who =
      s.kind === "organiser" ? (p.faction?.leader ?? -1) : s.kind === "officer" && p.capital ? p.ruler : -1;
    const n = who >= 0 ? notable(who) : null;
    if (n) {
      name = n.name;
      born = n.born;
      person = who;
    }
    return { key, slot: s, name, traits, born, person, past: SLOTS[s.kind].past };
  });
}

// ---------------------------------------------------------------- the captain's dealings

/** Trust a port person needs to tell what they know for nothing. */
export const PORT_TELL = 0.6;
/** What a round for the talkers costs, per talker. */
export const ROUND_PRICE = 12;

/** Someone the captain has dealt with: the only port people kept. */
export interface Acquaintance {
  key: string;
  name: string;
  title: string;
  port: number;
  /** Trust earned by the captain's own dealings (−1 … 1). */
  trust: number;
  /** Rumours told (indices into their rumours). */
  told: number[];
  met: number;
  /** Last visit a round was bought for them (no more than one a visit counts). */
  round?: number;
}

export type ErrandKind = "letter" | "word";

/** A letter to carry to a port, or word to give a ship when alongside her. */
export interface Errand {
  id: number;
  giver: string;
  from: string;
  port: number;
  kind: ErrandKind;
  /** A habitat (letter) or a ship (word). */
  target: number;
  targetName: string;
  reward: number;
  day: number;
  due: number;
  state: "open" | "done" | "late";
}

/** An errand a port person would give, before the captain takes it. */
export type ErrandOffer = Omit<Errand, "id" | "day" | "due" | "state"> & { days: number };

export interface Purse {
  purse: number;
}

/**
 * What a person would ask the captain to carry: word to a shipmate they miss, a letter to where their
 * heart is (a shrine, a cause, a lost home), or (officials, factors and brokers) a letter to another
 * port of the realm. Paid by the length of the voyage.
 */
export function errandOffer(
  p: PortPerson,
  goal: { kind: string; target: number } | null,
  ports: { id: number; name: string; a: number }[],
  hereA: number,
  here: number,
  shipName: (id: number) => string | null,
  placeName: (id: number) => string,
): ErrandOffer | null {
  const r = new Rng(hashKey(`errand:${p.key}`));
  if (r.next() < 0.35) return null;
  const pay = (a: number) => Math.round((60 + (500 * Math.abs(a - hereA)) / hereA) / 5) * 5;
  const base = { giver: p.key, from: `${p.name}, ${p.slot.title.toLowerCase()}`, port: -1 };
  if (goal?.kind === "shipmate") {
    const n = shipName(goal.target);
    if (n) return { ...base, kind: "word", target: goal.target, targetName: n, reward: 120, days: 540 };
  }
  if (
    goal &&
    goal.target !== here &&
    (goal.kind === "pilgrimage" || goal.kind === "cause" || goal.kind === "freeHome")
  ) {
    const at = ports.find((q) => q.id === goal.target);
    const a = at?.a ?? hereA * 1.1;
    return {
      ...base,
      kind: "letter",
      target: goal.target,
      targetName: placeName(goal.target),
      reward: pay(a),
      days: 360,
    };
  }
  const official = ["harbourmaster", "factor", "broker", "officer", "organiser", "priest"].includes(
    p.slot.kind,
  );
  if (!official || !ports.length) return null;
  const away = ports.filter((q) => q.id !== here);
  if (!away.length) return null;
  const to = away[Math.floor(r.next() * away.length)]!;
  return { ...base, kind: "letter", target: to.id, targetName: to.name, reward: pay(to.a), days: 300 };
}

/** The captain's dealings with port people: those met, what they told, the errands taken. */
export class PortLedger {
  readonly known = new Map<string, Acquaintance>();
  readonly errands: Errand[] = [];
  readonly told: { day: number; who: string; text: string; paid: number }[] = [];
  private nextId = 1;
  /** Day the ship last docked (a visit: one round a visit counts). */
  visit = -1;

  /** The acquaintance kept for a person (made on the first dealing). */
  acquaint(p: PortPerson, port: number, day: number): Acquaintance {
    let a = this.known.get(p.key);
    if (!a) {
      a = {
        key: p.key,
        name: p.name,
        title: p.slot.title,
        port,
        trust: p.slot.kind === "talker" ? 0.1 : 0,
        told: [],
        met: day,
      };
      this.known.set(p.key, a);
    }
    return a;
  }

  /** Trust a person has in the captain: their own, plus the realm's standing for its officials. */
  trustOf(p: PortPerson, standing: number): number {
    const own = this.known.get(p.key)?.trust ?? (p.slot.kind === "talker" ? 0.1 : 0);
    const official = p.slot.kind === "harbourmaster" || p.slot.kind === "officer";
    return own + (official ? 0.5 : 0.25) * standing;
  }

  /** Terms on which they tell a rumour: free once they trust the captain, else for its price. */
  terms(p: PortPerson, price: number, trust: number): { free: boolean; price: number | null } {
    const greedy = p.traits.includes("greedy");
    const need = p.traits.includes("honourable") ? PORT_TELL - 0.1 : PORT_TELL;
    const free = !greedy && trust >= need;
    // Fences and talkers sell anything; officials and priests do not sell what they know.
    const sells =
      !p.traits.includes("content") && !["harbourmaster", "officer", "priest"].includes(p.slot.kind);
    return { free, price: sells ? Math.round(price * (p.slot.kind === "fence" ? 1.4 : 1)) : null };
  }

  /** They tell a rumour (k: its index): for nothing if trusted, else for the price. */
  ask(
    p: PortPerson,
    port: number,
    day: number,
    k: number,
    rumour: { text: string; price: number },
    trust: number,
    purse: Purse,
  ): { paid: number } | string {
    const a = this.known.get(p.key);
    if (a?.told.includes(k)) return "already told";
    const t = this.terms(p, rumour.price, trust);
    let paid = 0;
    if (!t.free) {
      if (t.price === null) return `${p.name} will not sell it; they may tell a captain they trust`;
      if (purse.purse < t.price) return `${p.name} wants ${t.price} q for it`;
      paid = t.price;
      purse.purse -= paid;
    }
    const me = this.acquaint(p, port, day);
    me.told.push(k);
    if (paid) me.trust = Math.min(1, me.trust + 0.05);
    this.told.push({ day, who: `${p.name}, ${p.slot.title.toLowerCase()}`, text: rumour.text, paid });
    return { paid };
  }

  /** A round for the talkers of a port: once a visit, they warm to the captain. */
  round(talkers: PortPerson[], port: number, day: number, visit: number, purse: Purse): number | string {
    const due = talkers.filter((p) => this.known.get(p.key)?.round !== visit);
    if (!due.length) return "they have had their round this visit";
    const cost = ROUND_PRICE * talkers.length;
    if (purse.purse < cost) return `a round costs ${cost} q`;
    purse.purse -= cost;
    for (const p of due) {
      const a = this.acquaint(p, port, day);
      a.trust = Math.min(1, a.trust + (p.traits.includes("greedy") ? 0.12 : 0.25));
      a.round = visit;
    }
    return cost;
  }

  /** The captain takes an errand. */
  take(o: ErrandOffer, p: PortPerson, port: number, day: number): Errand | string {
    if (this.errands.some((e) => e.giver === o.giver && e.state === "open")) return "already carrying theirs";
    if (this.errands.some((e) => e.giver === o.giver)) return "they have nothing more to send";
    this.acquaint(p, port, day);
    const { days, ...rest } = o;
    const e: Errand = { ...rest, port, id: this.nextId++, day, due: day + days, state: "open" };
    this.errands.push(e);
    return e;
  }

  /** The ship docked at a habitat, or came alongside a ship: errands delivered there are paid. */
  deliver(kind: ErrandKind, target: number, day: number, purse: Purse): Errand[] {
    const done: Errand[] = [];
    for (const e of this.errands) {
      if (e.state === "done" || e.kind !== kind || e.target !== target) continue;
      e.state = "done";
      const late = day > e.due;
      purse.purse += late ? Math.round(e.reward / 2) : e.reward;
      const a = this.known.get(e.giver);
      if (a) a.trust = Math.min(1, a.trust + (late ? 0.1 : 0.35));
      done.push(e);
    }
    return done;
  }

  /** Errands past their day count against the captain once (they stay deliverable, at half pay). */
  overdue(day: number): Errand[] {
    const out: Errand[] = [];
    for (const e of this.errands)
      if (e.state === "open" && day > e.due) {
        e.state = "late";
        const a = this.known.get(e.giver);
        if (a) a.trust = Math.max(-1, a.trust - 0.3);
        out.push(e);
      }
    return out;
  }
}
