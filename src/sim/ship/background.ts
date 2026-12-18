/**
 * A hand's past, drawn from the world's own history (crew-backgrounds-design.md): where they were born
 * and under whom, the ships they served on, the battles, raids, risings, plagues and bauble openings
 * they lived through, all of them things the chronicle recorded near their home and in their lifetime,
 * and never after the day they are met. From the past come knacks, sympathies and antipathies, a
 * personal goal and the rumours only they know.
 */
import { Rng } from "../rng";
import { formatHistoryDate } from "../../hist/calendar";
import type { HistoryArrays, HistoryIndex } from "../../hist/record";
import type { Role } from "./parts";

const YEAR = 365.25;

/** What the past is read from: the merged history record (HistoryReplay has all of it). */
export interface PastRecord {
  readonly index: HistoryIndex;
  readonly arrays: HistoryArrays;
  ownerAt(h: number, day: number): number;
  openingsOf(b: number): number[];
}

/** What the past needs of the world today: habitats (orbits, names) and the merchants under sail. */
export interface PastWorld {
  habitats: readonly { name: string; elements: { a: number } }[];
  ships: readonly {
    id: number;
    name: string;
    home: number;
    polity: number;
    at: number;
    from: number;
    to: number;
  }[];
  /** Navy of a living realm today (ships), for rumours of strength. */
  navy(polity: number): number | null;
}

/** Who the hand is, as offered in a port. */
export interface PastOf {
  /** Seed text (an offer key or a hand id): the same hand always has the same past. */
  key: string;
  role: Role;
  traits: readonly string[];
  born: number;
  home: number;
  /** Day they are met: nothing after it is in their past. */
  day: number;
}

export type Fact =
  | { kind: "born"; day: number; polity: number; faith: number }
  | { kind: "annexed"; day: number; from: number; to: number }
  | { kind: "served"; day: number; until: number; ship: number; name: string }
  | { kind: "navy"; day: number; until: number; polity: number }
  | { kind: "corsair"; day: number; until: number; band: number }
  | { kind: "raided"; day: number; band: number; habitat: number; captive: boolean }
  | { kind: "battle"; day: number; habitat: number; war: number; side: number; enemy: number; won: boolean }
  | { kind: "faction"; day: number; faction: number; outcome: number; ended: number }
  | { kind: "plague"; day: number; strain: number }
  | { kind: "bauble"; day: number; bauble: number }
  | { kind: "blight"; day: number; habitat: number };

export const KNACKS = {
  lines: {
    label: "Knows her lines",
    text: "names a ship they served on as soon as she is on the instruments",
  },
  laneWise: { label: "Lane-wise", text: "the instruments reach 15 % farther near their home lanes" },
  baubleSense: { label: "Bauble-sense", text: "the augur reads the baubles sharper (+2 craft)" },
  steady: { label: "Steady under fire", text: "keeps their head in a fight (comes with combat)" },
  corsair: { label: "Old corsair", text: "knows an outlaw band's ways and its base" },
  immune: {
    label: "Immune",
    text: "lived through a plague and cannot take it again (comes with sickness aboard)",
  },
  faith: { label: "Speaks for the faith", text: "stores 10 % cheaper in ports of their faith" },
  hardTimes: { label: "Hard times", text: "knew hunger: eats less, and short rations wear them down slower" },
} as const;
export type KnackId = keyof typeof KNACKS;

export interface Knack {
  id: KnackId;
  /** What it is about: a ship, a band, a bauble, a strain, a faith or the home habitat. */
  ref: number;
  text: string;
}

export type TieKind = "realm" | "faith" | "faction" | "band" | "ship";

/** A sympathy (w > 0) or antipathy (w < 0), −100…100, and why. */
export interface Tie {
  kind: TieKind;
  id: number;
  name: string;
  w: number;
  why: string;
}

export type GoalKind =
  "shipmate" | "pilgrimage" | "cause" | "rise" | "fortune" | "clearName" | "revenge" | "freeHome";

export interface Goal {
  kind: GoalKind;
  /** A ship (shipmate), a habitat (pilgrimage, cause, freeHome), a band (revenge), a realm (clearName,
   * and freeHome's old realm in aux), a sum in quoins (fortune), a role index (rise). */
  target: number;
  aux: number;
  /** What they want, and how they ask the captain for it. */
  text: string;
  ask: string;
  /** Whether the captain can do it now (the others the world decides, or combat will). */
  captain: boolean;
}

export type RumourKind = "base" | "run" | "season" | "navy" | "plot" | "artifact";

export interface Rumour {
  kind: RumourKind;
  /** What they say. */
  text: string;
  /** A band, a ship, a bauble, a realm, a faction or an artifact. */
  ref: number;
  /** Habitats it names (a base, a ship's ports). */
  places: number[];
  /** Day it is from, and how they know it. */
  day: number;
  how: "saw" | "heard";
  /** Whether it is true (the hand does not know). */
  truth: boolean;
  /** Price they ask for it (quoins). */
  price: number;
}

export interface Background {
  facts: Fact[];
  life: string;
  knacks: Knack[];
  ties: Tie[];
  goal: Goal | null;
  rumours: Rumour[];
}

function hash(s: string): number {
  let h = 0x811c9dc5;
  for (let k = 0; k < s.length; k++) h = Math.imul(h ^ s.charCodeAt(k), 0x01000193);
  return h >>> 0;
}

const FIGHTERS: Role[] = ["gunner", "armsman", "sailhand", "navigator", "surgeon"];
const SAILORS: Role[] = ["sailhand", "navigator", "engineer", "cook", "surgeon", "salvager", "gunner"];
const READERS: Role[] = ["augur", "fieldReader", "boneReader", "salvager"];

/** Habitats near a home: on orbits within 12 % of its size (the lanes its ships ply). */
export function regionOf(world: PastWorld, home: number): Set<number> {
  const a0 = world.habitats[home]!.elements.a;
  const out = new Set<number>();
  world.habitats.forEach((h, k) => {
    if (Math.abs(h.elements.a - a0) <= 0.12 * a0) out.add(k);
  });
  return out;
}

function faithAt(rec: PastRecord, h: number, day: number): number {
  const log = rec.arrays.faithLog;
  let f = -1;
  if (!log) return f;
  for (let k = 0; k < log.length && log[k]! <= day; k += 3) if (log[k + 1] === h) f = log[k + 2]!;
  return f;
}

/** Where a band had its base on a day. */
function baseAt(rec: PastRecord, band: number, day: number): number {
  const log = rec.arrays.raidLog;
  let b = rec.index.bands[band]?.base ?? -1;
  for (let k = 0; k < log.length && log[k]! <= day; k += 5)
    if (log[k + 1] === band && log[k + 2] === 0) b = log[k + 3]!;
  return b;
}

const alive = (ended: number, day: number) => ended < 0 || ended > day;

/** All the things that could have been part of this life (more than one life holds). */
function possibleFacts(rec: PastRecord, world: PastWorld, who: PastOf, region: Set<number>, r: Rng): Fact[] {
  const out: Fact[] = [];
  const { home, day } = who;
  const born = Math.min(who.born, day);
  const adult = born + 16 * YEAR;
  const ix = rec.index;
  const a = rec.arrays;
  const ownerThen = (d: number) => rec.ownerAt(home, d);

  // Home taken by another realm in their lifetime.
  const ol = a.ownerLog;
  let prev = rec.ownerAt(home, born);
  for (let k = 0; k < ol.length && ol[k]! <= day; k += 3) {
    if (ol[k + 1] !== home || ol[k]! < born) continue;
    const p = ol[k + 2]!;
    if (prev >= 0 && p >= 0 && p !== prev) out.push({ kind: "annexed", day: ol[k]!, from: prev, to: p });
    prev = p;
  }

  // Battles near home that their realm fought, once they were grown.
  if (FIGHTERS.includes(who.role)) {
    const b = a.battle;
    for (let k = 0; k < b.length && b[k]! <= day; k += 12) {
      const d = b[k]!;
      if (d < adult || !region.has(b[k + 1]!)) continue;
      const own = ownerThen(d);
      const att = b[k + 3]!;
      const def = b[k + 4]!;
      if (own !== att && own !== def) continue;
      const side = own;
      const enemy = own === att ? def : att;
      const won = (b[k + 11] === 0) === (own === att);
      out.push({ kind: "battle", day: d, habitat: b[k + 1]!, war: b[k + 2]!, side, enemy, won });
    }
  }

  // Raids near home (as a child, too); slavers may have carried them off.
  const rl = a.raidLog;
  for (let k = 0; k < rl.length && rl[k]! <= day; k += 5) {
    const d = rl[k]!;
    const kind = rl[k + 2]!;
    if (d < born || !(kind === 1 || kind === 2 || kind === 3) || !region.has(rl[k + 3]!)) continue;
    const band = rl[k + 1]!;
    const slavers = ix.bands[band]?.kind === 1;
    out.push({
      kind: "raided",
      day: d,
      band,
      habitat: rl[k + 3]!,
      captive: kind === 3 && slavers && rl[k + 3] === home && r.next() < 0.5,
    });
  }

  // Bands based near home while they were grown: some sailed with them.
  if (["gunner", "armsman", "sailhand", "salvager"].includes(who.role))
    ix.bands.forEach((band, id) => {
      if (band.kind !== 0 || band.founded > day || !alive(band.ended, adult)) return;
      const base = baseAt(rec, id, day);
      if (!region.has(base) && !region.has(band.base)) return;
      const from = Math.max(adult, band.founded);
      const until = Math.min(day, band.ended < 0 ? day : band.ended, from + r.range(1, 6) * YEAR);
      if (until > from) out.push({ kind: "corsair", day: from, until, band: id });
    });

  // Risings of factions at home or nearby, in their grown years.
  ix.factions.forEach((f, id) => {
    if (f.founded > day || !region.has(f.seat)) return;
    if (f.ended >= 0 && f.ended < adult) return;
    const outcome = f.ended >= 0 && f.ended <= day ? f.outcome : 0;
    out.push({
      kind: "faction",
      day: Math.max(f.founded, adult),
      faction: id,
      outcome,
      ended: f.ended <= day ? f.ended : -1,
    });
  });

  // Plagues at home that they lived through.
  const pl = a.plague;
  for (let k = 0; k < pl.length && pl[k]! <= day; k += 5)
    if (pl[k]! >= born && pl[k + 1] === home && pl[k + 3] === 1)
      out.push({ kind: "plague", day: pl[k]!, strain: pl[k + 2]! });

  // Blights at home.
  const bl = a.blight;
  for (let k = 0; k < bl.length && bl[k]! <= day; k += 3)
    if (bl[k]! >= born && bl[k + 1] === home) out.push({ kind: "blight", day: bl[k]!, habitat: home });

  // Bauble openings nearby: readers and salvagers go where the fields open.
  const near = (ix.baubles ?? []).map((b, id) => ({ b, id })).filter(({ b }) => region.has(b.habitat));
  for (const { id } of near) {
    const o = rec.openingsOf(id);
    for (let k = 0; k < o.length; k += 2)
      if (o[k]! >= adult && o[k]! <= day) out.push({ kind: "bauble", day: o[k]!, bauble: id });
  }

  // Ships served on: merchants of their home lanes, sailing today.
  if (SAILORS.includes(who.role) && day - adult > YEAR) {
    const ships = world.ships.filter((s) => region.has(s.home));
    for (let n = 0; n < 2 && ships.length; n++) {
      const s = ships[Math.floor(r.next() * ships.length)]!;
      const from = adult + r.next() * Math.max(0, day - adult - YEAR);
      const until = Math.min(day - 30, from + r.range(1, 8) * YEAR);
      out.push({ kind: "served", day: from, until, ship: s.id, name: s.name });
    }
  }

  // Their realm's navy, for fighters.
  if (["gunner", "armsman"].includes(who.role) && day - adult > YEAR) {
    const from = adult + r.next() * Math.max(0, day - adult - YEAR);
    const p = ownerThen(from);
    if (p >= 0)
      out.push({ kind: "navy", day: from, until: Math.min(day, from + r.range(2, 10) * YEAR), polity: p });
  }
  return out;
}

/** How much a fact makes a life worth telling, and how likely it was theirs. */
const WEIGHT: Record<Fact["kind"], number> = {
  born: 0,
  annexed: 0.9,
  served: 0.7,
  navy: 0.45,
  corsair: 0.12,
  raided: 0.35,
  battle: 0.4,
  faction: 0.3,
  plague: 0.6,
  bauble: 0.25,
  blight: 0.4,
};

const yearOf = (day: number) => Math.floor(day / YEAR);
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
/** A name without its leading article (the text adds its own). */
const bare = (name: string) => name.replace(/^the /i, "");

/** Draws a hand's past. */
export function drawBackground(rec: PastRecord, world: PastWorld, who: PastOf, seed: number): Background {
  const r = new Rng(hash(`${seed}:${who.key}`));
  const region = regionOf(world, who.home);
  const ix = rec.index;
  const born = Math.min(who.born, who.day);
  const polityBorn = rec.ownerAt(who.home, Math.max(born, 0));
  const faith = faithAt(rec, who.home, who.day);
  const facts: Fact[] = [{ kind: "born", day: born, polity: polityBorn, faith }];

  // One or two things in most lives; a third now and then. Only one of each kind (two ships at most).
  // One event of each kind may be theirs (two ships), whatever the number nearby.
  const byKind = new Map<string, Fact[]>();
  for (const f of possibleFacts(rec, world, who, region, r)) {
    if (!byKind.has(f.kind)) byKind.set(f.kind, []);
    byKind.get(f.kind)!.push(f);
  }
  const pool: Fact[] = [];
  for (const [kind, fs] of byKind)
    for (let n = 0; n < (kind === "served" ? 2 : 1) && fs.length; n++)
      pool.push(fs.splice(Math.floor(r.next() * fs.length), 1)[0]!);
  for (let k = pool.length - 1; k > 0; k--) {
    const j = Math.floor(r.next() * (k + 1));
    [pool[k], pool[j]] = [pool[j]!, pool[k]!];
  }
  const want = 1 + (r.next() < 0.6 ? 1 : 0) + (r.next() < 0.2 ? 1 : 0);
  const kinds = new Map<string, number>();
  for (const f of pool) {
    if (facts.length > want) break;
    const n = kinds.get(f.kind) ?? 0;
    if (n >= (f.kind === "served" ? 2 : 1)) continue;
    if (f.kind === "corsair" && facts.some((x) => x.kind === "navy")) continue;
    if (f.kind === "navy" && facts.some((x) => x.kind === "corsair")) continue;
    const w = f.kind === "bauble" && READERS.includes(who.role) ? 0.9 : WEIGHT[f.kind];
    if (r.next() < w) {
      facts.push(f);
      kinds.set(f.kind, n + 1);
    }
  }
  facts.sort((a, b) => a.day - b.day);

  const H = world.habitats;
  const realm = (p: number) => (p >= 0 ? (ix.polities[p]?.name ?? "a fallen realm") : "no realm");
  const band = (b: number) => bare(ix.bands[b]?.name ?? "outlaws");
  const faithName = (f: number) => bare(ix.faiths[f]?.name ?? "old faith");
  const now = rec.ownerAt(who.home, who.day);

  // ---------------------------------------------------------------- life
  const lines: string[] = [];
  for (const f of facts) {
    switch (f.kind) {
      case "born":
        lines.push(
          `Born ${yearOf(f.day)} at ${H[who.home]!.name}${f.polity >= 0 ? `, then of the ${realm(f.polity)}` : ""}${f.faith >= 0 ? `; raised in the ${faithName(f.faith)}` : ""}.`,
        );
        break;
      case "annexed":
        lines.push(
          `Saw the ${realm(f.to)} take ${H[who.home]!.name} from the ${realm(f.from)} in ${yearOf(f.day)}.`,
        );
        break;
      case "served":
        lines.push(
          `${plural(Math.max(1, Math.round((f.until - f.day) / YEAR)), "year")} on the ${f.name}, until ${yearOf(f.until)}.`,
        );
        break;
      case "navy":
        lines.push(`Served in the navy of the ${realm(f.polity)}, ${yearOf(f.day)}–${yearOf(f.until)}.`);
        break;
      case "corsair":
        lines.push(`Sailed with the ${band(f.band)} in ${yearOf(f.day)}, and does not say much of it.`);
        break;
      case "raided":
        lines.push(
          f.captive
            ? `Carried off from ${H[f.habitat]!.name} by the ${band(f.band)} in ${yearOf(f.day)}, and bought free.`
            : `Was at ${H[f.habitat]!.name} when the ${band(f.band)} raided it in ${yearOf(f.day)}.`,
        );
        break;
      case "battle":
        lines.push(
          `Fought for the ${realm(f.side)} against the ${realm(f.enemy)} at ${H[f.habitat]!.name} in ${yearOf(f.day)}${f.war >= 0 && ix.wars[f.war] ? `, in the ${ix.wars[f.war]!.name}` : ""}; ${f.won ? "they won the day" : "and lived through the defeat"}.`,
        );
        break;
      case "faction": {
        const fa = ix.factions[f.faction]!;
        const end =
          f.outcome === 4
            ? "it rose and won its freedom"
            : f.outcome === 5
              ? "it was crushed"
              : f.ended >= 0
                ? "it came to nothing"
                : "it is not over";
        lines.push(`Stood with the ${fa.name} at ${H[fa.seat]!.name} in ${yearOf(f.day)}; ${end}.`);
        break;
      }
      case "plague":
        lines.push(
          `Lived through the ${bare(ix.strains[f.strain]?.name ?? "plague")} at ${H[who.home]!.name} in ${yearOf(f.day)}.`,
        );
        break;
      case "bauble":
        lines.push(
          `Was at ${H[ix.baubles[f.bauble]!.habitat]!.name} when its field opened in ${yearOf(f.day)}.`,
        );
        break;
      case "blight":
        lines.push(
          `Went hungry when the blight took the gardens of ${H[f.habitat]!.name} in ${yearOf(f.day)}.`,
        );
        break;
    }
  }

  // ---------------------------------------------------------------- knacks
  const knacks: Knack[] = [];
  const add = (id: KnackId, ref: number) => {
    if (knacks.length < 3 && !knacks.some((k) => k.id === id))
      knacks.push({ id, ref, text: KNACKS[id].text });
  };
  for (const f of facts) {
    if (f.kind === "served") add("lines", f.ship);
    if (f.kind === "battle") add("steady", f.war);
    if (f.kind === "corsair") add("corsair", f.band);
    if (f.kind === "plague") add("immune", f.strain);
    if (f.kind === "bauble") add("baubleSense", f.bauble);
    if (f.kind === "blight" || (f.kind === "raided" && f.captive)) add("hardTimes", f.day);
  }
  if ((who.role === "navigator" || who.role === "sailhand") && facts.some((f) => f.kind === "served"))
    add("laneWise", who.home);
  if (faith >= 0 && (who.traits.includes("honourable") || who.traits.includes("patient") || r.next() < 0.2))
    add("faith", faith);

  // ---------------------------------------------------------------- ties
  const ties: Tie[] = [];
  const tie = (kind: TieKind, id: number, name: string, w: number, why: string) => {
    if (id < 0) return;
    const t = ties.find((x) => x.kind === kind && x.id === id);
    if (t) {
      t.w = Math.max(-100, Math.min(100, t.w + w));
      t.why += `; ${why}`;
    } else ties.push({ kind, id, name, w, why });
  };
  const annexed = facts.find((f): f is Extract<Fact, { kind: "annexed" }> => f.kind === "annexed");
  if (now >= 0)
    tie(
      "realm",
      now,
      realm(now),
      annexed?.to === now ? -45 : 35,
      annexed?.to === now ? "took their home" : "their home's realm",
    );
  if (annexed && annexed.from !== now)
    tie("realm", annexed.from, realm(annexed.from), 40, "held their home before");
  if (faith >= 0)
    tie(
      "faith",
      faith,
      `the ${faithName(faith)}`,
      knacks.some((k) => k.id === "faith") ? 60 : 30,
      "their faith",
    );
  for (const f of facts) {
    if (f.kind === "battle")
      tie("realm", f.enemy, realm(f.enemy), f.won ? -30 : -50, `fought them at ${H[f.habitat]!.name}`);
    if (f.kind === "navy") tie("realm", f.polity, realm(f.polity), 20, "served in its navy");
    if (f.kind === "served") tie("ship", f.ship, f.name, 45, "served on her");
    if (f.kind === "raided")
      tie(
        "band",
        f.band,
        band(f.band),
        f.captive ? -90 : -55,
        f.captive ? "held them captive" : "raided their lanes",
      );
    if (f.kind === "corsair")
      tie("band", f.band, band(f.band), r.next() < 0.5 ? 25 : -25, "sailed with them");
    if (f.kind === "faction") {
      const fa = ix.factions[f.faction]!;
      tie("faction", f.faction, fa.name, 50, "stood with it");
      if (f.outcome === 5) tie("realm", fa.polity, realm(fa.polity), -40, `crushed the ${fa.name}`);
    }
  }

  // ---------------------------------------------------------------- goal
  const goals: Goal[] = [];
  const has = <K extends Fact["kind"]>(k: K) =>
    facts.filter((f): f is Extract<Fact, { kind: K }> => f.kind === k);
  for (const f of has("raided"))
    if (alive(ix.bands[f.band]?.ended ?? 0, who.day))
      goals.push({
        kind: "revenge",
        target: f.band,
        aux: -1,
        text: `to see the ${band(f.band)} broken`,
        ask: `wants the ${band(f.band)} hunted down`,
        captain: false,
      });
  if (
    annexed &&
    annexed.from !== now &&
    rec.index.polities[annexed.from] &&
    alive(ix.polities[annexed.from]!.ended, who.day)
  )
    goals.push({
      kind: "freeHome",
      target: who.home,
      aux: annexed.from,
      text: `to see ${H[who.home]!.name} back with the ${realm(annexed.from)}`,
      ask: `prays ${H[who.home]!.name} returns to the ${realm(annexed.from)}`,
      captain: false,
    });
  for (const f of has("served")) {
    const s = world.ships.find((x) => x.id === f.ship);
    if (s)
      goals.push({
        kind: "shipmate",
        target: f.ship,
        aux: -1,
        text: `to meet the ${f.name} again: an old shipmate still sails on her`,
        ask: `asks to come alongside the ${f.name}, to see an old shipmate`,
        captain: true,
      });
  }
  for (const f of has("faction"))
    if (f.ended < 0) {
      const fa = ix.factions[f.faction]!;
      goals.push({
        kind: "cause",
        target: fa.seat,
        aux: f.faction,
        text: `to stand with the ${fa.name} again`,
        ask: `asks to be taken to ${H[fa.seat]!.name}, where the ${fa.name} gathers`,
        captain: true,
      });
    }
  for (const f of has("bauble"))
    goals.push({
      kind: "pilgrimage",
      target: ix.baubles[f.bauble]!.habitat,
      aux: f.bauble,
      text: `to stand once more at ${H[ix.baubles[f.bauble]!.habitat]!.name}`,
      ask: `asks to go to ${H[ix.baubles[f.bauble]!.habitat]!.name}, where they saw the field open`,
      captain: true,
    });
  for (const f of has("corsair")) {
    const victim = rec.ownerAt(baseAt(rec, f.band, f.until), f.until);
    const target = ix.bands[f.band] ? victim : -1;
    if (target >= 0)
      goals.push({
        kind: "clearName",
        target,
        aux: -1,
        text: `to clear their name with the ${realm(target)}`,
        ask: `asks the captain to win the trust of the ${realm(target)}, which holds them an outlaw`,
        captain: true,
      });
  }
  if (who.role === "sailhand")
    goals.push({
      kind: "rise",
      target: 1,
      aux: -1,
      text: "to be a navigator one day",
      ask: "asks to be made navigator once they are good enough (craft 12)",
      captain: true,
    });
  if (who.traits.includes("greedy") || goals.length === 0)
    goals.push({
      kind: "fortune",
      target: 0,
      aux: -1,
      text: "to save enough to buy a share in a ship",
      ask: "wants their pay to come regularly: they are saving for a share in a ship",
      captain: true,
    });
  // Wrongs and causes weigh more than an old shipmate or a wish to rise.
  const GOAL_WEIGHT: Record<GoalKind, number> = {
    revenge: 1,
    freeHome: 1,
    cause: 1,
    clearName: 1,
    pilgrimage: 0.7,
    shipmate: 0.35,
    rise: 0.4,
    fortune: 0.5,
  };
  let goal: Goal | null = null;
  if (goals.length && r.next() < 0.7) {
    let x = r.next() * goals.reduce((n, g) => n + GOAL_WEIGHT[g.kind], 0);
    for (const g of goals) if ((x -= GOAL_WEIGHT[g.kind]) <= 0 && !goal) goal = g;
    goal ??= goals[0]!;
  }

  // ---------------------------------------------------------------- rumours
  const rumours: Rumour[] = [];
  const greed = who.traits.includes("greedy") ? 1.5 : 1;
  const price = (base: number) => Math.round(base * greed * (0.8 + 0.4 * r.next()));
  const regionList = [...region];
  for (const f of facts) {
    if (rumours.length >= 3) break;
    if (f.kind === "corsair" || (f.kind === "raided" && r.next() < 0.6)) {
      const b = f.band;
      const known = f.kind === "corsair" ? f.until : f.day;
      const base = baseAt(rec, b, known);
      if (base < 0) continue;
      // Planted or misheard: a raided hand may name the wrong place.
      const wrong = f.kind === "raided" && r.next() < 0.3;
      const place = wrong ? regionList[Math.floor(r.next() * regionList.length)]! : base;
      const stillThere = alive(ix.bands[b]!.ended, who.day) && baseAt(rec, b, who.day) === place;
      rumours.push({
        kind: "base",
        text: `The ${band(b)} keep their base at ${H[place]!.name}.`,
        ref: b,
        places: [place],
        day: known,
        how: f.kind === "corsair" ? "saw" : "heard",
        truth: stillThere,
        price: price(f.kind === "corsair" ? 400 : 180),
      });
    }
    if (f.kind === "served") {
      const s = world.ships.find((x) => x.id === f.ship);
      if (!s) continue;
      const ports = [...new Set([s.home, s.from, s.to].filter((h) => h >= 0))];
      rumours.push({
        kind: "run",
        text: `The ${f.name} plies between ${ports.map((h) => H[h]!.name).join(", ")}.`,
        ref: f.ship,
        places: ports,
        day: f.until,
        how: "saw",
        truth: true,
        price: price(120),
      });
    }
    if (f.kind === "bauble") {
      const o = rec.openingsOf(f.bauble).filter((_, k, xs) => k % 2 === 0 && xs[k]! <= f.day);
      if (o.length < 2) continue;
      const gap = (o[o.length - 1]! - o[0]!) / (o.length - 1);
      rumours.push({
        kind: "season",
        text: `The field of ${H[ix.baubles[f.bauble]!.habitat]!.name} opens about every ${Math.round(gap)} days; they saw it open on ${formatHistoryDate(o[o.length - 1]!)}.`,
        ref: f.bauble,
        places: [ix.baubles[f.bauble]!.habitat],
        day: f.day,
        how: "saw",
        truth: true,
        price: price(250),
      });
    }
    if (f.kind === "battle" || f.kind === "navy") {
      const p = f.kind === "battle" ? f.enemy : f.polity;
      const navy = world.navy(p);
      if (navy === null) continue;
      // Planted by a rival, or simply old: the figure may be far off.
      const planted = r.next() < 0.25;
      const said = Math.max(1, Math.round(navy * (planted ? 0.4 + 0.2 * r.next() : 0.85 + 0.3 * r.next())));
      rumours.push({
        kind: "navy",
        text: `The ${realm(p)} keeps about ${said} warships.`,
        ref: p,
        places: [],
        day: f.kind === "battle" ? f.day : f.until,
        how: "heard",
        truth: !planted,
        price: price(150),
      });
    }
    if (f.kind === "faction" && f.ended < 0) {
      const fa = ix.factions[f.faction]!;
      rumours.push({
        kind: "plot",
        text: `The ${fa.name} at ${H[fa.seat]!.name} means to rise against the ${realm(fa.polity)}.`,
        ref: f.faction,
        places: [fa.seat],
        day: f.day,
        how: "saw",
        truth: r.next() < 0.7,
        price: price(300),
      });
    }
  }
  for (const f of has("bauble")) {
    if (rumours.length >= 3) break;
    const art = (ix.artifacts ?? []).find((x) => x.bauble === f.bauble && x.day <= who.day);
    if (!art) continue;
    let holder = -1;
    const al = rec.arrays.artifact;
    for (let k = 0; k < al.length && al[k]! <= f.day; k += 3) if (al[k + 1] === art.id) holder = al[k + 2]!;
    if (holder < 0) continue;
    let nowHolder = holder;
    for (let k = 0; k < al.length && al[k]! <= who.day; k += 3)
      if (al[k + 1] === art.id) nowHolder = al[k + 2]!;
    rumours.push({
      kind: "artifact",
      text: `The ${bare(art.name)} found at ${H[ix.baubles[f.bauble]!.habitat]!.name} is kept by the ${realm(holder)}.`,
      ref: art.id,
      places: [],
      day: f.day,
      how: "heard",
      truth: nowHolder === holder,
      price: price(350),
    });
  }

  return { facts, life: lines.join(" "), knacks, ties, goal, rumours };
}
