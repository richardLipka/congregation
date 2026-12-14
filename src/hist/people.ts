import type { Rng } from "../sim/rng";
import { FAMILY, GIVEN } from "./names";
import { DAYS_PER_YEAR } from "./calendar";
import { HIST } from "./params";

/**
 * Notable people of the history (history-engine-design.md §5): rulers, heirs, spouses and courts.
 * Everyone else is a habitat's population. People are stored as columns (one entry per person, ids
 * never reused); opinions come from shared and opposed traits plus fading memories.
 */

/** Traits (§5.2): one bit each. Opposed pairs never occur together. */
export const TRAITS = [
  "ambitious",
  "content",
  "bold",
  "cautious",
  "cruel",
  "merciful",
  "honourable",
  "treacherous",
  "greedy",
  "generous",
  "zealous",
  "cynical",
  "curious",
  "traditional",
  "paranoid",
  "trusting",
  "wrathful",
  "patient",
  "charismatic",
  "sickly",
  "robust",
  "scarred",
] as const;
export type Trait = (typeof TRAITS)[number];
export const T = Object.fromEntries(TRAITS.map((t, k) => [t, 1 << k])) as Record<Trait, number>;
/** Pairs of opposed traits (the first 18 traits) and the singles drawn at birth. */
const PAIRS = 9;
const BIRTH_SINGLES = [T.charismatic, T.sickly, T.robust];

export const SKILLS = ["diplomacy", "martial", "stewardship", "intrigue", "learning"] as const;
export type Skill = (typeof SKILLS)[number];
export const S = { diplomacy: 0, martial: 1, stewardship: 2, intrigue: 3, learning: 4 } as const;

/** Offices at a court. */
export const OFFICES = [
  "none",
  "ruler",
  "heir",
  "consort",
  "chancellor",
  "marshal",
  "spymaster",
  "scholar",
  "regent",
  "rebel",
] as const;
export type Office = (typeof OFFICES)[number];
export const O = Object.fromEntries(OFFICES.map((o, k) => [o, k])) as Record<Office, number>;
/** Court seats a ruler fills (besides heir and consort). */
export const COUNCIL_SEATS = [O.chancellor, O.marshal, O.spymaster, O.scholar] as const;
export const SEAT_SKILL: Record<number, number> = {
  [O.chancellor]: S.stewardship,
  [O.marshal]: S.martial,
  [O.spymaster]: S.intrigue,
  [O.scholar]: S.learning,
};

/** How a life ended. */
export const FATES = [
  "alive",
  "died of old age",
  "died of illness",
  "was killed in a coup",
  "was executed",
  "was assassinated",
  "died in exile",
  "fell in battle",
] as const;
export const F = {
  alive: 0,
  age: 1,
  illness: 2,
  coup: 3,
  executed: 4,
  assassinated: 5,
  exile: 6,
  battle: 7,
} as const;

/** Kinds of memory (§5.1): weight on the opinion of whom it is about, and whether it is a grudge. */
export const MEMORIES = {
  appointed: { w: 25, grudge: false },
  dismissed: { w: -35, grudge: false },
  passedOver: { w: -30, grudge: false },
  purgedKin: { w: -70, grudge: true },
  killedKin: { w: -90, grudge: true },
  married: { w: 30, grudge: false },
  insulted: { w: -30, grudge: true },
  brokePact: { w: -45, grudge: true },
  allied: { w: 20, grudge: false },
  helped: { w: 20, grudge: false },
  annexed: { w: -60, grudge: true },
  gaveFreedom: { w: 30, grudge: false },
} as const;
export type MemoryKind = keyof typeof MEMORIES;

interface Memory {
  about: number;
  kind: MemoryKind;
  day: number;
}

const NONE = -1;

export class People {
  // Columns, one entry per person.
  readonly given: number[] = [];
  readonly family: number[] = [];
  readonly born: number[] = [];
  readonly died: number[] = [];
  readonly fate: number[] = [];
  readonly home: number[] = [];
  readonly polity: number[] = [];
  readonly parent: number[] = [];
  readonly spouse: number[] = [];
  readonly traits: number[] = [];
  /** Five skills (0–20), 5 bits each. */
  readonly skills: number[] = [];
  readonly office: number[] = [];
  /** Epithet (index into EPITHETS, 0: none). */
  readonly epithet: number[] = [];
  /** Plot strength against the ruler (0–1) and children (lists). */
  readonly plot: number[] = [];
  readonly children: number[][] = [];
  private readonly memories = new Map<number, Memory[]>();

  constructor(private readonly rng: Rng) {}

  get count(): number {
    return this.born.length;
  }

  name(p: number): string {
    const ep = this.epithet[p]!;
    return `${GIVEN[this.given[p]!]!} ${FAMILY[this.family[p]!]!}${ep ? ` ${EPITHETS[ep]}` : ""}`;
  }

  plainName(p: number): string {
    return `${GIVEN[this.given[p]!]!} ${FAMILY[this.family[p]!]!}`;
  }

  alive(p: number): boolean {
    return p >= 0 && this.died[p] === NONE;
  }

  age(p: number, day: number): number {
    return (day - this.born[p]!) / DAYS_PER_YEAR;
  }

  has(p: number, t: number): boolean {
    return (this.traits[p]! & t) !== 0;
  }

  skill(p: number, s: number): number {
    return (this.skills[p]! >>> (5 * s)) & 31;
  }

  /**
   * A new person. Traits are drawn one per opposed pair with chance 0.35 (half inherited from a
   * parent), plus rare singles; skills from a parent's, education and chance.
   */
  create(
    day: number,
    ageYears: number,
    home: number,
    polity: number,
    parent = NONE,
    family?: number,
  ): number {
    const r = this.rng;
    const id = this.born.length;
    this.given.push(Math.floor(r.next() * GIVEN.length));
    this.family.push(family ?? (parent >= 0 ? this.family[parent]! : Math.floor(r.next() * FAMILY.length)));
    this.born.push(Math.round(day - ageYears * DAYS_PER_YEAR));
    this.died.push(NONE);
    this.fate.push(F.alive);
    this.home.push(home);
    this.polity.push(polity);
    this.parent.push(parent);
    this.spouse.push(NONE);
    let traits = 0;
    const inherited = parent >= 0 ? this.traits[parent]! : 0;
    for (let k = 0; k < PAIRS; k++) {
      const a = 1 << (2 * k);
      const b = 1 << (2 * k + 1);
      const fromParent = inherited & (a | b);
      if (fromParent && r.next() < 0.4) traits |= fromParent;
      else if (r.next() < 0.35) traits |= r.next() < 0.5 ? a : b;
    }
    for (const t of BIRTH_SINGLES) if (r.next() < 0.06) traits |= t;
    if (traits & T.sickly && traits & T.robust) traits &= ~T.robust;
    this.traits.push(traits);
    let skills = 0;
    for (let s = 0; s < 5; s++) {
      const base = parent >= 0 ? 0.5 * this.skill(parent, s) : 4;
      const v = Math.round(Math.min(20, Math.max(0, base + 3 + 4 * r.normal())));
      skills |= v << (5 * s);
    }
    this.skills.push(skills);
    this.office.push(O.none);
    this.epithet.push(0);
    this.plot.push(0);
    this.children.push([]);
    if (parent >= 0) this.children[parent]!.push(id);
    return id;
  }

  /** Raise a skill (education and office), capped at 20. */
  train(p: number, s: number, by = 1): void {
    const v = Math.min(20, this.skill(p, s) + by);
    this.skills[p] = (this.skills[p]! & ~(31 << (5 * s))) | (v << (5 * s));
  }

  addTrait(p: number, t: number): void {
    // Drop the opposite of a paired trait.
    const k = Math.log2(t);
    if (k < 2 * PAIRS) this.traits[p] = this.traits[p]! & ~(1 << (k ^ 1));
    this.traits[p] = this.traits[p]! | t;
  }

  kill(p: number, day: number, fate: number): void {
    if (!this.alive(p)) return;
    this.died[p] = day;
    this.fate[p] = fate;
    this.office[p] = O.none;
    const s = this.spouse[p]!;
    if (s >= 0 && this.spouse[s] === p) this.spouse[s] = NONE;
    this.memories.delete(p);
  }

  /** Yearly chance of death at an age. */
  mortality(p: number, day: number): number {
    const age = this.age(p, day);
    let q = HIST.mortBase + HIST.mortA * Math.exp(HIST.mortB * (age - 20));
    if (this.has(p, T.sickly)) q *= 2;
    if (this.has(p, T.robust)) q *= 0.6;
    return Math.min(1, q);
  }

  remember(who: number, about: number, kind: MemoryKind, day: number): void {
    if (!this.alive(who) || who === about) return;
    let list = this.memories.get(who);
    if (!list) this.memories.set(who, (list = []));
    list.push({ about, kind, day });
    if (list.length > 16) list.shift();
  }

  /** Grudges of a person: whom they hold one against (strongest first). */
  grudges(who: number, day: number): number[] {
    const list = this.memories.get(who) ?? [];
    const w = new Map<number, number>();
    for (const m of list)
      if (MEMORIES[m.kind].grudge) w.set(m.about, (w.get(m.about) ?? 0) + this.weight(m, day));
    return [...w.entries()]
      .filter(([, v]) => v < -20)
      .sort((a, b) => a[1] - b[1])
      .map(([k]) => k);
  }

  private weight(m: Memory, day: number): number {
    const def = MEMORIES[m.kind];
    const half = def.grudge ? HIST.grudgeHalfLife : HIST.memoryHalfLife;
    return def.w * 0.5 ** ((day - m.day) / DAYS_PER_YEAR / half);
  }

  /** Opinion of a about b, −100…100: shared and opposed traits, charisma, and memories. */
  opinion(a: number, b: number, day: number): number {
    const ta = this.traits[a]!;
    const tb = this.traits[b]!;
    let o = 0;
    for (let k = 0; k < PAIRS; k++) {
      const x = (ta >>> (2 * k)) & 3;
      const y = (tb >>> (2 * k)) & 3;
      if (!x || !y) continue;
      o += x === y ? 8 : -12;
    }
    if (tb & T.charismatic) o += 15;
    if (this.parent[a] === b || this.parent[b] === a) o += 25;
    if (this.spouse[a] === b) o += 20;
    for (const m of this.memories.get(a) ?? []) if (m.about === b) o += this.weight(m, day);
    return Math.max(-100, Math.min(100, o));
  }

  traitNames(p: number): Trait[] {
    return TRAITS.filter((_, k) => this.traits[p]! & (1 << k));
  }
}

/** Epithets earned in office (index 0: none). */
export const EPITHETS = [
  "",
  "the Builder",
  "the Sower",
  "the Wise",
  "the Just",
  "the Cruel",
  "the Unlucky",
  "the Old",
  "the Young",
  "the Peacemaker",
  "the Rich",
  "the Restorer",
  "the Usurper",
  "the Bold",
  "the Pious",
  "the Faithless",
  "the Great",
  "the Lost",
] as const;
export const EP = Object.fromEntries(
  EPITHETS.map((e, k) => [e.replace("the ", "").toLowerCase(), k]),
) as Record<string, number>;
