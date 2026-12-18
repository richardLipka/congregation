/**
 * The ship's company (docs/ship-systems-design.md §3–4): six to twenty named hands besides the captain,
 * each with a role, a craft in it, a few traits, a wage, morale and health. They are hired in ports,
 * paid monthly from the captain's purse, and live on the stores aboard. Comfort, food, pay and the
 * length of the voyage set their morale; hunger, thirst or bad air their health. Too few or unskilled
 * hands work the sail and drive below their built figures.
 */
import { Rng } from "../rng";
import { FAMILY, GIVEN } from "../../hist/names";
import type { Background, Rumour, TieKind } from "./background";
import { MAX_CREW, ROLES, comfortOf, crewNeeded, lifeSupport, type FittingTotals, type Role } from "./parts";

export type HabitatKind = "cylinder" | "rock" | "swallower" | "bauble";

/** Traits a hand may have that bear on life aboard. */
export const CREW_TRAITS = [
  "content",
  "greedy",
  "patient",
  "wrathful",
  "robust",
  "sickly",
  "bold",
  "cautious",
  "honourable",
  "curious",
] as const;
export type CrewTrait = (typeof CREW_TRAITS)[number];

export interface Hand {
  /** Ship-local id (0 for a candidate not yet hired). */
  id: number;
  /** The person they are in the live world's history (−1: not yet known to it). */
  person: number;
  name: string;
  role: Role;
  /** Skill in the role, 0–20 (10: a capable hand). */
  craft: number;
  traits: CrewTrait[];
  /** Day of birth, home habitat, day signed on. */
  born: number;
  home: number;
  hired: number;
  /** Quoins a month. */
  wage: number;
  /** 0–1. */
  morale: number;
  health: number;
  /** Candidates: where they were offered (so a hand is not offered twice). */
  key?: string;
  /** Their past (crew-backgrounds-design.md), drawn once the world's history is at hand. */
  bg?: Background;
  /** Trust in the captain, 0–1: grows with time aboard and wages paid, and with a goal helped. */
  loyalty?: number;
  /** Quoins paid to them in all. */
  earned?: number;
  /** Their goal, once asked of the captain. */
  quest?: Quest;
  /** Rumours (indices into bg.rumours) they have told the captain. */
  told?: number[];
}

/** A hand's goal, asked of the captain. */
export interface Quest {
  asked: number;
  /** Day they give up on the captain (−1: no deadline; the world, or combat, decides it). */
  due: number;
  state: "open" | "done";
  /** Sum to save (fortune). */
  sum?: number;
}

/** A rumour the captain has been told. */
export interface Told {
  day: number;
  hand: string;
  rumour: Rumour;
  paid: number;
}

/** Loyalty a hand needs to tell what they know for nothing. */
export const TELL_LOYALTY = 0.6;

/** A hand's sympathy (> 0) or antipathy (< 0) for something of the world, −100…100. */
export function tieOf(h: Hand, kind: TieKind, id: number): number {
  if (id < 0) return 0;
  return h.bg?.ties.find((t) => t.kind === kind && t.id === id)?.w ?? 0;
}

/** Whether a hand has a knack (about a given thing, or any). */
export function hasKnack(h: Hand, id: string, ref?: number): boolean {
  return !!h.bg?.knacks.some((k) => k.id === id && (ref === undefined || k.ref === ref));
}

/** What a hand asks for a rumour: nothing (they trust the captain), a price, or no sale. */
export function termsOf(h: Hand, k: number): { free: boolean; price: number | null } {
  const r = h.bg?.rumours[k];
  if (!r) return { free: false, price: null };
  const greedy = h.traits.includes("greedy");
  const need = h.traits.includes("honourable") ? TELL_LOYALTY - 0.1 : TELL_LOYALTY;
  const free = !greedy && ((h.loyalty ?? 0) >= need || h.quest?.state === "done");
  const price = h.traits.includes("content") ? null : r.price;
  return { free, price };
}

/** Days a hand waits, once they have asked, before they give up on the captain. */
function patience(h: Hand): number {
  const k = h.bg?.goal?.kind;
  // Meeting one ship, or winning a realm's trust, takes longer than a voyage to a port.
  const hard = k === "shipmate" ? 1.5 : k === "clearName" ? 2 : 1;
  return 360 * hard * (h.traits.includes("patient") ? 1.5 : 1) * (h.traits.includes("wrathful") ? 0.7 : 1);
}

/** Wages by role (quoins a month for a hand of craft 10). */
export const WAGE: Record<Role, number> = {
  captain: 0,
  navigator: 60,
  sailhand: 30,
  engineer: 50,
  gunner: 40,
  armsman: 35,
  surgeon: 70,
  cook: 30,
  augur: 220,
  fieldReader: 160,
  salvager: 45,
  boneReader: 700,
};

/** How often each role is found among the hands looking for a berth, by the kind of port. */
function roleWeights(kind: HabitatKind): [Role, number][] {
  const bauble = kind === "bauble";
  return [
    ["sailhand", 5],
    ["engineer", kind === "rock" ? 4 : 3],
    ["navigator", 1.2],
    ["gunner", 1.2],
    ["armsman", 1.5],
    ["surgeon", kind === "cylinder" ? 0.9 : 0.5],
    ["cook", 1.5],
    ["salvager", bauble ? 3 : 0.8],
    ["fieldReader", bauble ? 0.8 : 0.08],
    ["augur", bauble ? 0.6 : 0.05],
    ["boneReader", 0.03],
  ];
}

const YEAR = 365.25;
const MONTH = 30;
const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);

/** A seed from a few integers. */
function mix(...xs: number[]): number {
  let h = 0x9e3779b9;
  for (const x of xs) {
    h ^= Math.imul((x | 0) + 0x7f4a7c15, 0x85ebca6b);
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
    h ^= h >>> 16;
  }
  return h >>> 0;
}

function makeHand(r: Rng, role: Role, habitat: number, day: number, key: string): Hand {
  const rare = role === "augur" || role === "boneReader" || role === "fieldReader";
  const craft = Math.round(Math.min(20, Math.max(2, (rare ? 11 : 9) + 3.5 * r.normal())));
  const age = r.range(rare ? 25 : 17, rare ? 70 : 55);
  const traits: CrewTrait[] = [];
  for (let k = 0; k < 2; k++)
    if (r.next() < 0.45) {
      const t = CREW_TRAITS[Math.floor(r.next() * CREW_TRAITS.length)]!;
      const clash =
        (t === "content" && traits.includes("greedy")) ||
        (t === "greedy" && traits.includes("content")) ||
        (t === "robust" && traits.includes("sickly")) ||
        (t === "sickly" && traits.includes("robust")) ||
        (t === "bold" && traits.includes("cautious")) ||
        (t === "cautious" && traits.includes("bold"));
      if (!traits.includes(t) && !clash) traits.push(t);
    }
  const given = GIVEN[Math.floor(r.next() * GIVEN.length)]!;
  const family = FAMILY[Math.floor(r.next() * FAMILY.length)]!;
  return {
    id: 0,
    person: -1,
    name: `${given} ${family}`,
    role,
    craft,
    traits,
    born: Math.round(day - age * YEAR),
    home: habitat,
    hired: -1,
    wage: Math.round(WAGE[role] * (0.6 + (0.9 * craft) / 20) * (traits.includes("greedy") ? 1.2 : 1)),
    morale: 0.7,
    health: traits.includes("sickly") ? 0.85 : 1,
    key,
    loyalty: 0.25,
    earned: 0,
  };
}

/**
 * Who is looking for a berth in a port this month: five to nine hands, the roles as common as the port
 * makes them (augurs and field-readers by the baubles, bone readers hardly anywhere). The same port in
 * the same month offers the same people.
 */
export function candidates(seed: number, habitat: number, kind: HabitatKind, day: number): Hand[] {
  const month = Math.floor(day / MONTH);
  const r = new Rng(mix(seed, habitat, month));
  const weights = roleWeights(kind);
  const total = weights.reduce((n, [, w]) => n + w, 0);
  const n = 5 + Math.floor(r.next() * 5);
  const out: Hand[] = [];
  for (let k = 0; k < n; k++) {
    let x = r.next() * total;
    let role: Role = "sailhand";
    for (const [ro, w] of weights) {
      x -= w;
      if (x <= 0) {
        role = ro;
        break;
      }
    }
    out.push(makeHand(r, role, habitat, month * MONTH, `${habitat}:${month}:${k}`));
  }
  return out;
}

/** A hand of a given role from a port (for a new captain's first crew). */
export function recruit(seed: number, habitat: number, day: number, role: Role, k: number): Hand {
  const r = new Rng(mix(seed, habitat, 7919, ROLES.indexOf(role), k));
  return makeHand(r, role, habitat, day, `${habitat}:first:${role}:${k}`);
}

/** How much a hand does in their role: 1 for craft 10, ½ for a novice, 1½ for a master. */
export const workOf = (h: Hand): number => 0.5 + h.craft / 20;

export interface Crewing {
  /** Hands needed by role (the captain is the player). */
  need: Record<Role, number>;
  /** Work done by role (sum of the hands' work). */
  work: Record<Role, number>;
  /** Shares of the sail's and the drive's built figures the crew can get out of them. */
  sail: number;
  ion: number;
  /** Roles short of hands (work below need). */
  short: Role[];
}

/** What the hands can do with the ship's fittings, sail and plant. */
export function crewing(hands: Hand[], t: FittingTotals, sailArea: number, plant: number): Crewing {
  const need = crewNeeded(t, sailArea, plant);
  need.captain = 0;
  const work = Object.fromEntries(ROLES.map((r) => [r, 0])) as Record<Role, number>;
  for (const h of hands) work[h.role] += workOf(h);
  const share = (r: Role) => (need[r] > 0 ? Math.min(1, work[r] / need[r]) : 1);
  return {
    need,
    work,
    sail: 0.4 + 0.6 * share("sailhand"),
    ion: 0.4 + 0.6 * share("engineer"),
    short: ROLES.filter((r) => need[r] > 0 && work[r] < need[r] - 1e-9),
  };
}

export interface CrewEvent {
  day: number;
  text: string;
  kind: "info" | "warn" | "bad";
}

export interface CrewContext {
  totals: FittingTotals;
  /** Habitat the ship lies at (null: at sea). */
  docked: number | null;
  /** Realm and faith of the port (−1: none), and the realm whose flag the ship flies (−1: none). */
  port?: { polity: number; faith: number };
  flag?: number;
}

/** What the world says of the hands' goals the captain cannot do alone (checked with the clock). */
export interface GoalWorld {
  /** Whether an outlaw band is broken. */
  bandBroken(band: number): boolean;
  /** Owner of a habitat today. */
  ownerOf(habitat: number): number;
  /** The captain's standing with a realm is Trusted or better. */
  trusted(polity: number): boolean;
}

/** Days a hand's morale takes to move most of the way to where the ship's life puts it. */
const MORALE_DAYS = 20;

/**
 * The hands, the stores they live on and the captain's purse, run a day at a time with the clock.
 */
export class ShipsCompany {
  hands: Hand[] = [];
  /** Quoins. */
  purse: number;
  /** Food, water and oxygen aboard (kg). */
  stores = 0;
  /** Wages owed and not paid (quoins). */
  arrears = 0;
  /** Last day lived, last day in port, next payday. */
  day: number;
  lastPort: number;
  /** The port last lain at (−1: none yet). */
  lastHabitat = -1;
  nextPay: number;
  log: CrewEvent[] = [];
  /** Bumped on every change the UI shows. */
  version = 0;
  /** Rumours the hands have told the captain. */
  told: Told[] = [];
  /** Hands lost since the caller last took them (deaths and desertions), for the chronicle. */
  lost: { hand: Hand; cause: string; habitat: number }[] = [];
  private nextId = 1;
  /** Hands sent to the world to become people, awaiting the answer. */
  readonly enlisting = new Set<number>();
  private readonly offered = new Set<string>();
  private warned = -Infinity;

  constructor(day: number, purse: number) {
    this.day = day;
    this.lastPort = day;
    this.nextPay = day + MONTH;
    this.purse = purse;
  }

  /** Monthly wages of all hands. */
  wages(): number {
    return this.hands.reduce((n, h) => n + h.wage, 0);
  }

  /** People aboard (the hands and the captain). */
  get aboard(): number {
    return this.hands.length + 1;
  }

  /** Whether a candidate was already hired (or refused for good) from this port and month. */
  taken(h: Hand): boolean {
    return !!h.key && this.offered.has(h.key);
  }

  private note(text: string, kind: CrewEvent["kind"] = "info"): void {
    this.log.push({ day: this.day, text, kind });
    if (this.log.length > 60) this.log.shift();
    this.version++;
  }

  /** Signs a hand on: a berth must be free; half a month's wage is paid in advance. */
  hire(c: Hand, berths: number): string | null {
    if (this.aboard >= berths) return "no free berth";
    if (this.aboard >= MAX_CREW + 1) return `no more than ${MAX_CREW} hands`;
    if (this.taken(c)) return "already signed on";
    const advance = Math.round(c.wage / 2);
    if (this.purse < advance) return `cannot pay the advance of ${advance} q`;
    this.purse -= advance;
    const h: Hand = { loyalty: 0.25, earned: 0, ...c, id: this.nextId++, hired: this.day };
    delete h.key;
    if (c.key) this.offered.add(c.key);
    this.hands.push(h);
    this.note(`${h.name} signs on as ${roleName(h.role)}`);
    return null;
  }

  /** A first crew comes aboard with the ship (no advance). */
  takeOn(hands: Hand[]): void {
    for (const c of hands) {
      // A first crew knows the captain a little already.
      const h: Hand = { earned: 0, ...c, loyalty: 0.4, id: this.nextId++, hired: this.day };
      delete h.key;
      this.hands.push(h);
    }
    this.version++;
  }

  /** Pays a hand off: they leave with what they are owed. */
  dismiss(id: number, habitat: number): void {
    const h = this.hands.find((x) => x.id === id);
    if (!h) return;
    const owed = this.wages() > 0 ? Math.round((this.arrears * h.wage) / this.wages()) : 0;
    const paid = Math.min(owed, this.purse);
    this.purse -= paid;
    this.arrears -= paid;
    this.hands = this.hands.filter((x) => x !== h);
    this.note(`${h.name} is paid off${paid > 0 ? ` (${paid} q owed)` : ""}`);
    this.lost.push({ hand: h, cause: "paid off", habitat });
  }

  /** Fills the store rooms at a price per tonne; as much as the purse allows. Returns the cost. */
  buyStores(capacity: number, pricePerTonne: number): number {
    const want = Math.max(0, capacity - this.stores);
    if (want <= 0) return 0;
    const afford = pricePerTonne > 0 ? (this.purse / pricePerTonne) * 1000 : want;
    const kg = Math.min(want, afford);
    const cost = Math.round((kg / 1000) * pricePerTonne);
    this.stores += kg;
    this.purse -= cost;
    this.note(`Took on ${(kg / 1000).toFixed(1)} t of stores for ${cost} q`);
    return cost;
  }

  /** The ship docks: hands whose morale has sunk too far may walk off. */
  arrive(habitat: number, seed: number): Hand[] {
    this.lastPort = this.day;
    this.lastHabitat = habitat;
    const r = new Rng(mix(seed, habitat, this.day, 31));
    // Goals met in this port.
    for (const h of this.hands) {
      const g = h.bg?.goal;
      if (
        h.quest?.state === "open" &&
        g &&
        (g.kind === "pilgrimage" || g.kind === "cause") &&
        g.target === habitat
      )
        this.fulfil(h);
    }
    const gone: Hand[] = [];
    // A hand whose goal the captain neglected too long leaves here.
    for (const h of this.hands)
      if (h.quest?.state === "open" && h.quest.due >= 0 && this.day > h.quest.due) {
        this.hands = this.hands.filter((x) => x !== h);
        this.note(
          `${h.name} (${roleName(h.role)}) leaves the ship: the captain never helped them ${h.bg!.goal!.text}`,
          "bad",
        );
        this.lost.push({ hand: h, cause: "deserted", habitat });
        gone.push(h);
      }
    for (const h of this.hands) {
      if (h.morale >= 0.3) continue;
      const p = ((0.3 - h.morale) / 0.3) * (h.traits.includes("honourable") ? 0.4 : 0.8);
      if (r.next() < p) gone.push(h);
    }
    const low = gone.filter((h) => this.hands.includes(h));
    if (low.length) {
      this.hands = this.hands.filter((h) => !low.includes(h));
      for (const h of low) {
        this.note(`${h.name} (${roleName(h.role)}) deserts the ship`, "bad");
        this.lost.push({ hand: h, cause: "deserted", habitat });
      }
    }
    return gone;
  }

  /**
   * Lives the days up to \`day\`: stores eaten at sea, wages paid every month, morale drifting to what the
   * ship's life gives, health failing when the stores run out (fast without air).
   */
  advance(day: number, ctx: CrewContext): void {
    const target = Math.min(day, this.day + 3650);
    while (this.day < target) {
      this.day++;
      this.liveDay(ctx);
    }
    if (day > this.day) this.day = day;
  }

  private liveDay(ctx: CrewContext): void {
    const t = ctx.totals;
    const crew = this.aboard;
    const life = lifeSupport(t, crew);
    const atSea = ctx.docked === null;
    let short = false;
    if (atSea) {
      // Hands who knew hunger make the stores go further.
      const lean = this.hands.filter((h) => hasKnack(h, "hardTimes")).length;
      this.stores = Math.max(0, this.stores - life.daily * (1 - (0.25 * lean) / Math.max(1, crew)));
      short = this.stores <= 0 && life.daily > 0;
    } else {
      this.lastPort = this.day;
      this.lastHabitat = ctx.docked!;
    }
    // Health: hunger and thirst wear people down over weeks; without air they die in days.
    const surgeon = this.hands.some((h) => h.role === "surgeon");
    const dead: Hand[] = [];
    for (const h of this.hands) {
      if (short) h.health -= (life.airClosed ? 0.03 : 0.25) * (h.traits.includes("robust") ? 0.7 : 1);
      else h.health = Math.min(h.traits.includes("sickly") ? 0.85 : 1, h.health + (surgeon ? 0.04 : 0.02));
      if (h.health <= 0) dead.push(h);
    }
    if (dead.length) {
      this.hands = this.hands.filter((h) => !dead.includes(h));
      const cause = life.airClosed ? "of hunger and thirst" : "for want of air";
      for (const h of dead) {
        this.note(`${h.name} (${roleName(h.role)}) died ${cause}`, "bad");
        this.lost.push({ hand: h, cause: `died aboard ${cause}`, habitat: ctx.docked ?? -1 });
      }
    }
    // Payday.
    if (this.day >= this.nextPay) {
      this.nextPay += MONTH;
      const due = this.wages() + this.arrears;
      const paid = Math.min(due, Math.max(0, Math.floor(this.purse)));
      this.purse -= paid;
      this.arrears = due - paid;
      const share = due > 0 ? paid / due : 1;
      for (const h of this.hands) h.earned = (h.earned ?? 0) + h.wage * share;
      if (this.arrears > 0) this.note(`Payday: ${this.arrears} q of wages unpaid`, "warn");
      this.version++;
    }
    // Morale.
    const comfort = comfortOf(t, crew);
    const wages = Math.max(1, this.wages());
    const owed = Math.min(3, this.arrears / wages);
    const atSeaDays = this.day - this.lastPort;
    let sum = 0;
    for (const h of this.hands) {
      let m = 0.4 + 0.4 * comfort.comfort + 0.1 * life.fresh;
      m -= 0.15 * owed * (h.traits.includes("greedy") ? 1.5 : 1);
      if (short) m -= 0.4;
      if (crew > t.berths) m -= 0.25;
      // Months at sea wear on everyone after the first five.
      if (atSea) m -= Math.min(0.3, Math.max(0, (atSeaDays - 150) / 600));
      else m += 0.1;
      if (h.traits.includes("content")) m += 0.05;
      if (h.traits.includes("wrathful")) m -= 0.04;
      if (short && hasKnack(h, "hardTimes")) m += 0.2;
      // Sympathies and antipathies: the port's realm and faith, and the flag the ship flies.
      if (ctx.port)
        m += (0.1 * tieOf(h, "realm", ctx.port.polity) + 0.06 * tieOf(h, "faith", ctx.port.faith)) / 100;
      if (ctx.flag !== undefined) m += (0.06 * tieOf(h, "realm", ctx.flag)) / 100;
      // A goal neglected past their patience sours them.
      if (h.quest?.state === "open" && h.quest.due >= 0 && this.day > h.quest.due) m -= 0.12;
      else if (h.quest?.state === "done") m += 0.05;
      // Trust in the captain: time aboard with wages paid builds it; wages owed wear it.
      const loy = h.loyalty ?? 0.25;
      h.loyalty = clamp01(this.arrears > 0 ? loy - 1 / 150 : h.morale > 0.45 ? loy + 1 / 400 : loy);
      this.mayAsk(h);
      if (
        h.quest?.state === "open" &&
        h.bg?.goal?.kind === "fortune" &&
        (h.earned ?? 0) >= (h.quest.sum ?? Infinity)
      )
        this.fulfil(h);
      const days = h.traits.includes("patient") ? 2 * MORALE_DAYS : MORALE_DAYS;
      h.morale += (clamp01(m) - h.morale) * (1 - Math.exp(-1 / days));
      sum += h.morale;
    }
    const mean = this.hands.length ? sum / this.hands.length : 1;
    if (atSea && mean < 0.2 && this.day - this.warned > MONTH) {
      this.warned = this.day;
      this.note("The crew mutters of mutiny", "bad");
    }
  }

  /** A hand who has settled aboard asks the captain to help them to their goal. */
  private mayAsk(h: Hand): void {
    const g = h.bg?.goal;
    // Each in their own time: six weeks to five months aboard.
    const settle = 45 + ((((h.id * 53 + h.born) % 110) + 110) % 110);
    if (!g || h.quest || this.day - h.hired < settle || h.morale < 0.45) return;
    const due = g.captain && g.kind !== "fortune" ? this.day + Math.round(patience(h)) : -1;
    h.quest = { asked: this.day, due, state: "open" };
    if (g.kind === "fortune") h.quest.sum = Math.round((h.earned ?? 0) + h.wage * 24);
    this.note(`${h.name} ${g.ask}`, "info");
  }

  /** A hand's goal is met. */
  fulfil(h: Hand): void {
    if (!h.quest || h.quest.state === "done") return;
    h.quest.state = "done";
    h.morale = Math.min(1, h.morale + 0.2);
    h.loyalty = Math.min(1, (h.loyalty ?? 0) + 0.3);
    this.note(`${h.name} is grateful: ${h.bg?.goal?.text.replace(/^to /, "") ?? "their wish"} — done`);
  }

  /** The ship came alongside a merchant: shipmates aboard her are met. */
  met(ship: number): void {
    for (const h of this.hands) {
      const g = h.bg?.goal;
      if (h.quest?.state === "open" && g?.kind === "shipmate" && g.target === ship) this.fulfil(h);
    }
  }

  /** Goals the world decides: a band broken, a home returned, a name cleared. */
  checkGoals(w: GoalWorld): void {
    for (const h of this.hands) {
      const g = h.bg?.goal;
      if (h.quest?.state !== "open" || !g) continue;
      if (
        (g.kind === "revenge" && w.bandBroken(g.target)) ||
        (g.kind === "freeHome" && w.ownerOf(g.target) === g.aux) ||
        (g.kind === "clearName" && w.trusted(g.target))
      )
        this.fulfil(h);
    }
  }

  /** Makes a hand what they wished to be (a sail hand a navigator, once their craft is 12). */
  promote(id: number): string | null {
    const h = this.hands.find((x) => x.id === id);
    if (!h || h.bg?.goal?.kind !== "rise") return "no wish to rise";
    if (h.craft < 12) return `craft ${h.craft} of 12`;
    h.role = "navigator";
    h.wage = Math.round(WAGE.navigator * (0.6 + (0.9 * h.craft) / 20));
    this.note(`${h.name} is made navigator`);
    if (!h.quest) h.quest = { asked: this.day, due: -1, state: "open" };
    this.fulfil(h);
    return null;
  }

  /** A hand tells the captain a rumour: for nothing if they trust the captain, else for their price. */
  ask(id: number, k: number): { rumour: Rumour; paid: number } | string {
    const h = this.hands.find((x) => x.id === id);
    const r = h?.bg?.rumours[k];
    if (!h || !r) return "nothing to tell";
    if (h.told?.includes(k)) return "already told";
    const t = termsOf(h, k);
    let paid = 0;
    if (!t.free) {
      if (t.price === null) return `${h.name} will not sell it; they may tell a captain they trust`;
      if (this.purse < t.price) return `${h.name} wants ${t.price} q for it`;
      paid = t.price;
      this.purse -= paid;
    }
    h.told = [...(h.told ?? []), k];
    this.told.push({ day: this.day, hand: h.name, rumour: r, paid });
    this.note(`${h.name} tells what they know${paid ? ` for ${paid} q` : ""}`);
    return { rumour: r, paid };
  }

  /** Mean morale of the hands (1 with none). */
  morale(): number {
    return this.hands.length ? this.hands.reduce((n, h) => n + h.morale, 0) / this.hands.length : 1;
  }

  /** Days the stores last at sea for this crew (Infinity: closed loops cover everything). */
  storeDays(t: FittingTotals): number {
    const d = lifeSupport(t, this.aboard).daily;
    return d > 0 ? this.stores / d : Infinity;
  }

  /** The world has taken a hand in as a person (and may know them by a notable house's name). */
  enlisted(id: number, person: number, name: string): void {
    this.enlisting.delete(id);
    const h = this.hands.find((x) => x.id === id);
    if (!h) return;
    h.person = person;
    if (name && name !== h.name) {
      this.note(`${h.name} is ${name}, of a notable house`);
      h.name = name;
    }
    this.version++;
  }

  /** Hands not yet people of the world (and not already sent). */
  unenlisted(): Hand[] {
    return this.hands.filter((h) => h.person < 0 && !this.enlisting.has(h.id));
  }

  /** Takes the hands lost since the last call. */
  takeLost(): { hand: Hand; cause: string; habitat: number }[] {
    const out = this.lost;
    this.lost = [];
    return out;
  }
}

export const ROLE_NAME: Record<Role, string> = {
  captain: "captain",
  navigator: "navigator",
  sailhand: "sail hand",
  engineer: "engineer",
  gunner: "gunner",
  armsman: "armsman",
  surgeon: "surgeon",
  cook: "cook",
  augur: "augur",
  fieldReader: "field-reader",
  salvager: "salvager",
  boneReader: "bone reader",
};
export const roleName = (r: Role): string => ROLE_NAME[r];

/**
 * A new captain's first crew, from their home port: as many hands of each role as the ship needs.
 */
export function firstCrew(
  seed: number,
  home: number,
  day: number,
  t: FittingTotals,
  sailArea: number,
  plant: number,
): Hand[] {
  const c = crewing([], t, sailArea, plant);
  const out: Hand[] = [];
  for (const role of ROLES)
    for (let k = 0; k < c.need[role]; k++) {
      const h = recruit(seed, home, day, role, k);
      // A first crew is a capable one.
      h.craft = Math.max(h.craft, 10);
      out.push(h);
    }
  return out;
}
