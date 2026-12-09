import { AU, YEAR } from "../constants";
import type { Ephemeris } from "../ephemeris";
import type { World } from "../generator";
import { Rng } from "../rng";
import {
  famineName,
  familyOf,
  graftName,
  HEAD_TITLE,
  HEREDITARY,
  personName,
  popCode,
  popOf,
  RECORD_BYTES,
  shipNameOf,
  unitCode,
  type DecadeRecord,
  type Episode,
  type Figure,
  type FigureRole,
  type Grudge,
  type WrongKind,
} from "./chronicle";
import { CATEGORIES, CATEGORY_OF, CATEGORY_PRICE, GOODS, GOOD_COUNT, type Category } from "./goods";
import { GOV, GOVERNMENTS, SOCIETY as P, type Government } from "./params";

/** A ship between habitats: colonists, a trade convoy or a war fleet. Times are game seconds. */
export interface Voyage {
  from: number;
  to: number;
  depart: number;
  arrive: number;
  kind: "colony" | "trade" | "war" | "rail";
  polity: number;
  people: number;
  /** Fleet ship id, for merchant voyages. */
  ship?: number;
}

export interface Polity {
  id: number;
  name: string;
  gov: Government;
  ideology: [number, number];
  capital: number;
  founded: number;
  extinct: number | null;
  parent: number | null;
  // Yearly aggregates.
  members: number;
  population: number;
  power: number;
  wealth: number;
  weariness: number;
  /** Ill repute in the whole Congregation: grows with wars started, alliances broken and conquests. */
  infamy: number;
  /** Head of state (a Figure id, −1: none) and every head it has had, in order. */
  head: number;
  rulers: number[];
  /** Deeds that earn a polity its epithet (see TALLY). */
  tally: number[];
}

/** Indices of Polity.tally. */
export const TALLY = {
  warsStarted: 0,
  broken: 1,
  /** Thousands of foreigners fed by railgun. */
  fed: 2,
  taken: 3,
  lost: 4,
  avenged: 5,
} as const;

export interface War {
  id: number;
  name: string;
  attackers: number[];
  defenders: number[];
  start: number;
  end: number | null;
  captured: number;
  casualties: number;
  outcome: string | null;
  /** Why it was fought, e.g. "to avenge the ramming of Wenlidell in 421". */
  cause: string;
  /** The admiral who won it (a Figure id, −1: none). */
  admiral: number;
}

export type EventKind =
  | "cradle"
  | "settle"
  | "independence"
  | "alliance"
  | "split"
  | "war"
  | "join"
  | "capture"
  | "peace"
  | "secession"
  | "union"
  | "federation"
  | "catastrophe"
  | "extinct"
  | "collision"
  | "plague"
  | "famine"
  | "flare"
  | "bauble"
  | "artifact"
  | "faction"
  | "riot"
  | "succession"
  | "rename";

export interface SocietyEvent {
  year: number;
  kind: EventKind;
  text: string;
  habitats: number[];
  polities: number[];
  /** Shown in the chronicle (settlements of ordinary colonies are not). */
  major: boolean;
  /** Notable people involved (Figure ids). */
  figures?: number[];
  /** Share of the first habitat's people who died. */
  share?: number;
}

/** Market categories (the 60 goods are in goods.ts). */
export const COMMODITIES = CATEGORIES;
export type Commodity = Category;
/** Base prices in quoins per unit. */
export const BASE_PRICE = CATEGORY_PRICE;

/** An epidemic: spreads along the sunjammer routes (trade volume of the contact network). */
export interface Epidemic {
  id: number;
  name: string;
  origin: number;
  start: number;
  end: number | null;
  /** Share of the sick who die. */
  lethality: number;
  infectivity: number;
  /** Habitats struck so far, and the dead. */
  habitats: number;
  deaths: number;
}

/** Why a habitat's people are aggrieved (the cause of a faction). */
export const GRIEVANCES = [
  "",
  "famine",
  "plague",
  "war",
  "neglect",
  "distance",
  "flare",
  "succession",
] as const;
export type Grievance = (typeof GRIEVANCES)[number];
const G_FAMINE = 1;
const G_PLAGUE = 2;
const G_WAR = 3;
const G_NEGLECT = 4;
const G_DISTANCE = 5;
const G_FLARE = 6;
const G_SUCCESSION = 7;

/**
 * A faction: aggrieved habitats of one polity, all within one sunjammer flight of the faction's seat
 * (so they can meet, act and, if it comes to it, stand as a state together).
 */
export interface Faction {
  id: number;
  name: string;
  polity: number;
  seat: number;
  cause: Grievance;
  members: number[];
  founded: number;
  end: number | null;
  outcome: string | null;
  /** Most members it ever had. */
  peak: number;
  /** A rival polity secretly backing it (−1: none). */
  sponsor: number;
  /** Its leader (a Figure id, −1: none yet). */
  leader: number;
  /** The wrong that started it: [grievance code, reference, year] (see Society.wrongText). */
  wrong: [number, number, number];
}

export const ARTIFACT_KINDS = {
  lamp: { label: "fusion lamp", effect: "agriculture" },
  forge: { label: "forge swarm", effect: "industry" },
  archive: { label: "archive core", effect: "culture" },
  mender: { label: "repair swarm", effect: "restoration" },
} as const;
export type ArtifactKind = keyof typeof ARTIFACT_KINDS;

/** A named piece of Occupation equipment, found in a ruin or a cracked bauble. */
export interface Artifact {
  id: number;
  name: string;
  kind: ArtifactKind;
  habitat: number;
  found: number;
  /** Where it was found (a ruin or a bauble). */
  origin: number;
  /** Polities that have held it: [year, polity] pairs. */
  owners: [number, number][];
  /** Who found or brought it out (a Figure id). */
  finder: number;
}

const ARTIFACT_ADJ = [
  "Weeping",
  "Golden",
  "Ninth",
  "Silent",
  "Patient",
  "Crimson",
  "Hollow",
  "Drowned",
  "Singing",
  "Blind",
  "Sleeping",
  "Iron",
  "Broken",
  "Last",
  "Burning",
  "Glass",
];
const ARTIFACT_NOUNS: Record<ArtifactKind, string[]> = {
  lamp: ["Lamp", "Sun", "Lantern", "Hearth", "Dawn"],
  forge: ["Anvil", "Hand", "Forge", "Smith", "Hive"],
  archive: ["Archive", "Codex", "Memory", "Oracle", "Library"],
  mender: ["Mender", "Weaver", "Physician", "Gardener", "Mason"],
};
const PLAGUE_ADJ = [
  "Starless",
  "Cold",
  "Grey",
  "Ashen",
  "Red",
  "Blue",
  "Weeping",
  "Spinning",
  "Hollow",
  "Pale",
  "Black",
  "Bitter",
];
const PLAGUE_NOUN = [
  "Cough",
  "Fever",
  "Rot",
  "Pox",
  "Sleep",
  "Flux",
  "Shakes",
  "Blight",
  "Lung",
  "Spin-Sickness",
];
const FACTION_WORDS: Record<string, string[]> = {
  famine: ["Ration League", "Full Holds Movement", "Garden Committee"],
  plague: ["Quarantine Front", "Clean Air Party", "Sealed Locks Society"],
  war: ["Peace Party", "Veterans' League", "Ceasefire Front"],
  neglect: ["Hull Guard", "Safe Lanes Society", "Spinwardens"],
  distance: ["Free Orbit League", "Home Rule Party", "Autonomists"],
  flare: ["Shield Committee", "Shade League", "Sunward Front"],
  succession: ["Partisans", "Pretender's Party", "True Succession"],
};
function factionName(seat: string, cause: string, u: number): string {
  const words = FACTION_WORDS[cause] ?? FACTION_WORDS.distance!;
  return `${seat.split(" ")[0]} ${words[Math.floor(u * words.length)]}`;
}

/** Minor incidents of a habitat, kept compactly (see Society.eventsOf). */
const I_COLLISION = 1;
const I_HYDRO = 2;
const I_FLARE = 3;
const I_PLAGUE = 4;
const I_RIOT = 5;
const I_FAMINE = 6;
/** Ledger row: year, habitat, code, value, other, extra. */
const LEDGER = 6;
/** Cell size of the spatial hash used for reach queries (AU). */
const CELL_AU = 0.2;

const SOURCES = [
  "farm",
  "forge",
  "culture",
  "inner",
  "outer",
  "rock",
  "cylinder",
  "swallower",
  "bauble",
  "relic",
] as const;
/** Per good: index of its source in SOURCES, and its base price (category price × value). */
const GOOD_SOURCE = Int8Array.from(GOODS.map((g) => SOURCES.indexOf(g.source)));
const GOOD_BASE = Float64Array.from(GOODS.map((g) => CATEGORY_PRICE[g.category] * g.value));

export interface SocietyConfig {
  seed: number;
  historyYears: number;
  cradles: number;
}

/** Yearly state of the whole Congregation, for timelines. */
export interface YearStats {
  year: number;
  population: number;
  settled: number;
  polities: number;
  wars: number;
  largest: number;
  /** Habitats sick with an epidemic, and living factions. */
  sick: number;
  factions: number;
}

/** Serialisable state of a Society (see Society.toSnapshot / Society.restore). */
export interface SocietySnapshot {
  format: 3;
  worldCheck: number;
  config: SocietyConfig;
  year: number;
  arrays: Record<string, string>;
  polities: Polity[];
  wars: War[];
  events: SocietyEvent[];
  traffic: Voyage[];
  expeditions: Voyage[];
  trust: [number, number][];
  suspicion: [number, number][];
  alliances: number[];
  truce: [number, number][];
  warNames: [string, number][];
  rng: [number, number, number, number];
  ownership: string;
  stats: YearStats[];
  politySeries: string;
  epidemics: Epidemic[];
  factions: Faction[];
  nextFaction: number;
  artifacts: Artifact[];
  incidents: string;
  railFlows: number[];
  figures: Figure[];
  episodes: Episode[];
  grudges: [number, Grudge[]][];
  renames: [number, number, string][];
  /** Decadal records: the years, the byte offset where each starts, and the bytes (base64). */
  recordYears: number[];
  recordStart: number[];
  records: string;
}

interface Contact {
  a: number;
  b: number;
  trade: number;
  links: number;
}

const NONE = -1;
const SNAPSHOT_ARRAYS = [
  "pop",
  "integrity",
  "agriculture",
  "industry",
  "culture",
  "wealth",
  "cooperation",
  "trade",
  "loyalty",
  "polity",
  "settled",
  "founder",
  "lost",
  "reserved",
  "front",
  "bond",
  "sick",
  "sickYears",
  "strain",
  "immunity",
  "grievance",
  "cause",
  "exotic",
  "relief",
  "opened",
  "faction",
  "famineOf",
  "blight",
  "wrongRef",
  "wrongYear",
  "plagueRow",
] as const;
const fmtCount = (n: number) =>
  n >= 1e6 ? `${(n / 1e6).toFixed(1)} M` : n >= 1e3 ? `${Math.round(n / 1e3)} k` : `${Math.round(n)}`;
const ordinalOf = (n: number) => {
  const t = n % 100;
  const u = n % 10;
  return `${n}${t >= 11 && t <= 13 ? "th" : u === 1 ? "st" : u === 2 ? "nd" : u === 3 ? "rd" : "th"}`;
};
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const list = (xs: string[]) =>
  xs.length <= 1 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`;
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
const duration = (years: number) => (years < 1 ? "within a year" : `after ${plural(years, "year")}`);
const key = (a: number, b: number) => (a < b ? a * 1_000_003 + b : b * 1_000_003 + a);
/** Directed key: how polity a regards polity b. */
const dkey = (a: number, b: number) => a * 1_000_003 + b;
const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);

/** A cheap fingerprint of a world, to check a stored history belongs to it. */
export function worldCheck(world: World): number {
  let h = world.habitats.length;
  for (const x of world.habitats)
    h = (h * 31 + Math.floor(x.elements.a / 1e6) + Math.floor(x.capacity)) % 2_147_483_647;
  return h;
}

function toB64(a: ArrayBufferView): string {
  const u = new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
  let s = "";
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s);
}

function fromB64(s: string): Uint8Array {
  const bin = atob(s);
  const u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return u;
}

/**
 * Society of the Congregation: settlement, development, trade, polities, alliances and wars, stepped
 * one year at a time (docs/society-model.md). Deterministic for a given world and seed.
 */
export class Society {
  readonly n: number;
  readonly config: SocietyConfig;
  /** Years simulated so far; the state is at the start of Occupation year `year`. */
  year = 0;
  /** Bumped on every step (for UI refresh). */
  version = 0;

  // Habitat state (SoA).
  readonly pop: Float64Array;
  readonly capacity: Float64Array;
  readonly integrity: Float64Array;
  readonly agriculture: Float64Array;
  readonly industry: Float64Array;
  readonly culture: Float64Array;
  readonly wealth: Float64Array;
  readonly cooperation: Float64Array;
  readonly trade: Float64Array;
  readonly loyalty: Float64Array;
  readonly potAg: Float64Array;
  readonly potIn: Float64Array;
  readonly polity: Int32Array;
  readonly settled: Int32Array;
  readonly founder: Int32Array;
  readonly lost: Uint8Array;
  readonly settleable: Uint8Array;
  private readonly reserved: Uint8Array;
  private readonly front: Uint8Array;
  private readonly foodImport: Float64Array;
  private readonly partnerCulture: Float64Array;
  private readonly tradeSum: Float64Array;
  private readonly econ: Float64Array;
  private readonly tradeFactor: Float64Array;

  // Contact network: undirected links with CSR adjacency.
  readonly linkA: Int32Array;
  readonly linkB: Int32Array;
  readonly linkW: Float64Array;
  readonly linkTau: Float64Array;
  readonly linkVolume: Float64Array;
  private readonly adjStart: Int32Array;
  private readonly adjLink: Int32Array;
  private readonly byA: Int32Array;
  private readonly aSorted: Float64Array;
  private readonly pos: Float64Array;

  readonly polities: Polity[] = [];
  readonly wars: War[] = [];
  readonly events: SocietyEvent[] = [];
  /** Voyages in flight near the present (for the map). */
  traffic: Voyage[] = [];
  private expeditions: Voyage[] = [];
  /** Directed trust and suspicion between polities, 0–1 (dkey(a, b): how a regards b). */
  private readonly trust = new Map<number, number>();
  private readonly suspicion = new Map<number, number>();
  /** Every change of a habitat's polity: [year, habitat, polity] triples, in order. */
  private ownership: number[] = [];
  /** Yearly members and population of each living polity: [year, polity, members, population] rows. */
  private politySeries: number[] = [];
  readonly stats: YearStats[] = [];
  /** Strongest contact with a fellow member of the same polity this year (0–1). */
  readonly bond: Float64Array;
  /** Market supply shifts per habitat and good (log price), written by the trading fleet. */
  marketShift: Float32Array | null = null;

  // Incidents, epidemics, relief and factions.
  /** Share of the people sick with an epidemic (0 = healthy), years sick, the epidemic, immunity. */
  readonly sick: Float32Array;
  readonly sickYears: Uint8Array;
  readonly strain: Int32Array;
  readonly immunity: Float32Array;
  /** Grievance against the habitat's own polity (0–1+) and its main cause (GRIEVANCES index). */
  readonly grievance: Float64Array;
  readonly cause: Uint8Array;
  /** Exotic stock from cracked baubles and finds (feeds the exotics market). */
  readonly exotic: Float32Array;
  /** Food received by railgun this year, as a share of the habitat's need. */
  readonly relief: Float64Array;
  /** For baubles: year it was cracked open (−1: sealed). */
  readonly opened: Int32Array;
  /** Faction a habitat belongs to (−1: none). */
  readonly faction: Int32Array;
  readonly epidemics: Epidemic[] = [];
  /** Living factions and those that left a mark (seceded, or ever five habitats strong). */
  factions: Faction[] = [];
  private nextFaction = 0;
  readonly artifacts: Artifact[] = [];
  /** Railgun food shipments this year: [from, to, people fed] triples. */
  railFlows: number[] = [];
  /** Minor incidents: [year, habitat, code, value, other, extra] rows. */
  private incidents: number[] = [];

  // Legends: people, collections, wrongs, names and records (chronicle.ts).
  readonly figures: Figure[] = [];
  /** Famines and solar flares as collections of events. */
  readonly episodes: Episode[] = [];
  /** Famine a habitat is starving in (−1: none), and the year its gardens last failed (−1: never). */
  readonly famineOf: Int32Array;
  readonly blight: Int32Array;
  /** The wrong behind a habitat's main grievance: what it refers to and when (see wrongText). */
  readonly wrongRef: Int32Array;
  readonly wrongYear: Int32Array;
  /** Ledger row of a habitat's latest infection (its toll accumulates there). */
  readonly plagueRow: Int32Array;
  /** Wrongs each polity remembers against others. */
  private readonly grudges = new Map<number, Grudge[]>();
  /** Current habitat names, and every renaming: [habitat, year, new name]. */
  private readonly names: string[];
  readonly renames: [number, number, string][] = [];
  /** Decadal records of settled habitats (chronicle.ts RECORD_BYTES each). */
  private recordYears: number[] = [];
  private recordStart: number[] = [];
  private recordBytes: Uint8Array = new Uint8Array(0);
  private recordLength = 0;
  private livingFigures: number[] = [];
  private openFamines: number[] = [];
  private readonly baubleNear: Uint8Array;
  private readonly baubles: number[] = [];
  private readonly boost: Float32Array;
  private ownersCache: { year: number; owners: Int32Array } | null = null;
  private readonly alliances = new Set<number>();
  private readonly truce = new Map<number, number>();
  private readonly rng: Rng;
  private readonly warNames = new Map<string, number>();

  constructor(
    private readonly world: World,
    private readonly eph: Ephemeris,
    config: Partial<SocietyConfig> = {},
  ) {
    this.config = { seed: world.config.seed, historyYears: P.historyYears, cradles: P.cradles, ...config };
    this.rng = new Rng(this.config.seed ^ 0x50c1e7);
    const n = (this.n = world.habitats.length);
    const f = () => new Float64Array(n);
    this.pop = f();
    this.capacity = f();
    this.integrity = f();
    this.agriculture = f();
    this.industry = f();
    this.culture = f();
    this.wealth = f();
    this.cooperation = f();
    this.trade = f();
    this.loyalty = f();
    this.potAg = f();
    this.potIn = f();
    this.foodImport = f();
    this.partnerCulture = f();
    this.tradeSum = f();
    this.econ = f();
    this.tradeFactor = f();
    this.bond = f();
    this.sick = new Float32Array(n);
    this.sickYears = new Uint8Array(n);
    this.strain = new Int32Array(n).fill(NONE);
    this.immunity = new Float32Array(n);
    this.grievance = f();
    this.cause = new Uint8Array(n);
    this.exotic = new Float32Array(n);
    this.relief = f();
    this.opened = new Int32Array(n).fill(NONE);
    this.faction = new Int32Array(n).fill(NONE);
    this.famineOf = new Int32Array(n).fill(NONE);
    this.blight = new Int32Array(n).fill(NONE);
    this.wrongRef = new Int32Array(n).fill(NONE);
    this.wrongYear = new Int32Array(n).fill(NONE);
    this.plagueRow = new Int32Array(n).fill(NONE);
    // The names the habitats were given (the game shows renamed habitats under their current name).
    this.names = world.habitats.map((h) => (h as { birthName?: string }).birthName ?? h.name);
    this.baubleNear = new Uint8Array(n);
    this.boost = new Float32Array(n * 4);
    this.polity = new Int32Array(n).fill(NONE);
    this.settled = new Int32Array(n).fill(NONE);
    this.founder = new Int32Array(n).fill(NONE);
    this.lost = new Uint8Array(n);
    this.settleable = new Uint8Array(n);
    this.reserved = new Uint8Array(n);
    this.front = new Uint8Array(n);
    this.pos = new Float64Array(n * 3);

    // Potentials (§2) and initial ruin state.
    for (const h of world.habitats) {
      const i = h.id;
      const s = Math.min(Math.max(AU / h.elements.a, 0.3), 1.6);
      this.capacity[i] = h.capacity;
      if (h.type === "bauble") continue;
      this.settleable[i] = 1;
      this.potAg[i] = (h.type === "cylinder" ? 0.9 : h.type === "swallower" ? 0.7 : 0.4) * s;
      this.potIn[i] = h.type === "rock" ? 1 : h.type === "swallower" ? 0.75 : 0.6;
      this.integrity[i] = 0.05 + 0.55 * this.rng.next() ** 1.5;
    }

    // Habitats sorted by semi-major axis, for neighbour search and colony targets.
    const order = world.habitats
      .map((h) => h.id)
      .sort((x, y) => world.habitats[x]!.elements.a - world.habitats[y]!.elements.a);
    this.byA = Int32Array.from(order);
    this.aSorted = Float64Array.from(order.map((i) => world.habitats[i]!.elements.a));

    const links = this.buildLinks();
    this.linkA = Int32Array.from(links.map((l) => l[0]));
    this.linkB = Int32Array.from(links.map((l) => l[1]));
    this.linkW = new Float64Array(links.length);
    this.linkTau = new Float64Array(links.length);
    this.linkVolume = new Float64Array(links.length);
    const deg = new Int32Array(n + 1);
    for (const [a, b] of links) {
      deg[a + 1]!++;
      deg[b + 1]!++;
    }
    for (let i = 0; i < n; i++) deg[i + 1]! += deg[i]!;
    this.adjStart = deg;
    this.adjLink = new Int32Array(links.length * 2);
    const fill = deg.slice(0, n);
    links.forEach(([a, b], k) => {
      this.adjLink[fill[a]!++] = k;
      this.adjLink[fill[b]!++] = k;
    });

    for (const h of world.habitats) if (h.type === "bauble") this.baubles.push(h.id);
    for (let k = 0; k < links.length; k++) {
      const [a, b] = links[k]!;
      if (!this.settleable[a]) this.baubleNear[b] = Math.min(255, this.baubleNear[b]! + 1);
      if (!this.settleable[b]) this.baubleNear[a] = Math.min(255, this.baubleNear[a]! + 1);
    }

    this.seedCradles();
  }

  /** Game time (s) of the start of Occupation year y. The game starts (t = 0) in year historyYears. */
  timeOfYear(y: number): number {
    return (y - this.config.historyYears) * YEAR;
  }

  /** Occupation year at game time t. */
  yearAt(t: number): number {
    return this.config.historyYears + t / YEAR;
  }

  /** Run the history up to the start of play. */
  runHistory(): this {
    while (this.year < this.config.historyYears) this.step();
    return this;
  }

  /** Keep the society current with the game clock. */
  advanceTo(t: number): boolean {
    let stepped = false;
    while (this.timeOfYear(this.year + 1) <= t) {
      this.step();
      stepped = true;
    }
    return stepped;
  }

  // ---------------------------------------------------------------------------------------------
  // Queries for the UI.

  isSettled(i: number): boolean {
    return this.polity[i]! !== NONE;
  }

  /** The six prosperity indices, 0–1. */
  indices(i: number) {
    const W = this.wealth[i]!;
    return {
      // Industry counts technology (culture); agriculture is relative to the best farm worlds.
      industry: Math.min(this.industry[i]! * (0.5 + 0.5 * this.culture[i]!), 1),
      agriculture: Math.min(this.agriculture[i]! / 1.4, 1),
      culture: this.culture[i]!,
      finances: W / (W + P.wealthRef),
      cooperation: this.cooperation[i]!,
      trade: this.trade[i]!,
    };
  }

  prosperity(i: number): number {
    if (!this.isSettled(i)) return 0;
    const x = this.indices(i);
    const g = (v: number) => Math.log(0.02 + v);
    return Math.exp(
      0.2 * g(x.agriculture) +
        0.2 * g(x.industry) +
        0.15 * (g(x.culture) + g(x.finances) + g(x.cooperation) + g(x.trade)),
    );
  }

  /** Supply and demand of each category at a settled habitat (docs/society-model.md §8). */
  private marketBase(i: number): Float64Array {
    const h = this.world.habitats[i]!;
    const x = this.indices(i);
    const outer = h.elements.a > 2.5 * AU;
    const sd = this.sdScratch;
    // [supply, demand] pairs by category.
    sd[0] = this.agriculture[i]! / P.foodNeed + this.foodImport[i]! + this.relief[i]!;
    sd[1] = 1;
    sd[2] = this.industry[i]! / 0.6;
    sd[3] = 0.5 + x.culture;
    sd[4] = (outer ? 2 : 0.5) + (h.type === "rock" ? 1 : 0);
    sd[5] = 0.5 + x.industry;
    sd[6] = x.culture + 0.1;
    sd[7] = x.finances + 0.2;
    sd[8] = 0.2 + 0.6 * this.baubleNear[i]! + 2 * this.exotic[i]!;
    sd[9] = x.culture * x.finances + 0.1;
    // Ship parts: made by industry with learning; wanted where many sunjammers call.
    sd[10] = (this.industry[i]! * (0.4 + x.culture)) / 0.5;
    sd[11] = 0.3 + 1.5 * x.trade;
    // Bones: from ruins and cracked baubles; wanted by the learned and rich, who would hear far.
    sd[12] = 0.1 + 0.3 * this.baubleNear[i]! + 0.3 * (1 - this.integrity[i]!) + 1.5 * this.exotic[i]!;
    sd[13] = 0.1 + x.culture * (0.5 + x.finances);
    return sd;
  }
  private readonly sdScratch = new Float64Array(2 * CATEGORIES.length);
  private readonly madeScratch = new Float64Array(16);

  /**
   * Local market prices of the five categories in quoins: base·(demand/supply)^0.5, clamped to ¼–4×
   * base and pulled toward the base price by trade openness (arbitrage).
   */
  prices(i: number): { commodity: Commodity; price: number; base: number }[] {
    if (!this.isSettled(i)) return [];
    const sd = this.marketBase(i);
    const pull = 0.5 * this.trade[i]!;
    return COMMODITIES.map((c, k) => {
      const base = BASE_PRICE[c];
      const supply = sd[2 * k]!;
      const demand = sd[2 * k + 1]!;
      const raw = Math.min(4, Math.max(0.25, Math.sqrt(demand / Math.max(supply, 1e-3))));
      return { commodity: c, price: base * raw ** (1 - pull), base };
    });
  }

  /** How strongly habitat i produces goods of a source (0–1). */
  private produces(i: number, source: (typeof GOODS)[number]["source"]): number {
    const h = this.world.habitats[i]!;
    const a = h.elements.a / AU;
    switch (source) {
      case "farm":
        return Math.min(1, this.agriculture[i]! / 1.2);
      case "forge":
        return Math.min(1, this.industry[i]!);
      case "culture":
        return this.culture[i]!;
      case "inner":
        return clamp01(2 - a);
      case "outer":
        return clamp01((a - 1.5) / 1.5);
      case "bauble":
        return Math.min(1, 0.25 * this.baubleNear[i]! + this.exotic[i]!);
      case "relic":
        return Math.min(1, 0.4 * (1 - this.integrity[i]!) + this.exotic[i]!);
      default:
        return h.type === source ? 1 : 0;
    }
  }

  /**
   * Prices of all 60 goods at a habitat (quoins per tonne), into `out`: the category price, shifted by
   * where the good is made (cheap at its sources, dear elsewhere) and by the fleet's recent buying and
   * selling. Empty (zero) if the habitat is not settled.
   */
  goodPrices(i: number, out = new Float64Array(GOOD_COUNT)): Float64Array {
    if (!this.isSettled(i)) {
      out.fill(0);
      return out;
    }
    // Called for every candidate port of every departing merchant: no allocation, one log and one exp
    // per good, and each source's output computed once.
    const sd = this.marketBase(i);
    const made = this.madeScratch;
    for (let k = 0; k < SOURCES.length; k++) made[k] = 0.3 + 1.4 * this.produces(i, SOURCES[k]!);
    const keep = 1 - 0.5 * this.trade[i]!;
    const shift = this.marketShift;
    const o = i * GOOD_COUNT;
    for (let g = 0; g < GOOD_COUNT; g++) {
      const c = CATEGORY_OF[g]!;
      const supply = sd[2 * c]!;
      const demand = sd[2 * c + 1]!;
      const ratio = Math.min(16, Math.max(1 / 16, demand / Math.max(supply * made[GOOD_SOURCE[g]!]!, 1e-3)));
      out[g] = GOOD_BASE[g]! * Math.exp(0.5 * keep * Math.log(ratio) - (shift ? shift[o + g]! : 0));
    }
    return out;
  }

  /** How much polity a trusts polity b (0–1). */
  trustOf(a: number, b: number): number {
    return this.trust.get(dkey(a, b)) ?? 0.3;
  }

  /** How much polity a suspects polity b (0–1). */
  suspicionOf(a: number, b: number): number {
    return this.suspicion.get(dkey(a, b)) ?? 0.2;
  }

  /** Overall relation, −1…1: mutual trust minus mutual suspicion. */
  relation(a: number, b: number): number {
    return (this.trustOf(a, b) + this.trustOf(b, a) - this.suspicionOf(a, b) - this.suspicionOf(b, a)) / 2;
  }

  /** Neighbours of a habitat in the contact network. */
  neighbours(i: number): number[] {
    const out: number[] = [];
    for (let s = this.adjStart[i]!; s < this.adjStart[i + 1]!; s++) {
      const k = this.adjLink[s]!;
      out.push(this.linkA[k] === i ? this.linkB[k]! : this.linkA[k]!);
    }
    return out;
  }

  /** Who governed every habitat at the start of an Occupation year (NONE = uninhabited). */
  ownersAt(year: number): Int32Array {
    if (this.ownersCache?.year === year) return this.ownersCache.owners;
    const owners = new Int32Array(this.n).fill(NONE);
    const log = this.ownership;
    for (let k = 0; k < log.length; k += 3) {
      if (log[k]! >= year) break;
      owners[log[k + 1]!] = log[k + 2]!;
    }
    this.ownersCache = { year, owners };
    return owners;
  }

  /** Who governed one habitat at the start of an Occupation year (NONE = uninhabited). */
  ownerOf(i: number, year: number): number {
    let owner = NONE;
    const log = this.ownership;
    for (let k = 0; k < log.length; k += 3) {
      if (log[k]! >= year) break;
      if (log[k + 1] === i) owner = log[k + 2]!;
    }
    return owner;
  }

  /** Yearly members and population of one polity. */
  seriesOf(polity: number): { year: number; members: number; population: number }[] {
    const out = [];
    const s = this.politySeries;
    for (let k = 0; k < s.length; k += 4)
      if (s[k + 1] === polity) out.push({ year: s[k]!, members: s[k + 2]!, population: s[k + 3]! * 1000 });
    return out;
  }

  /** Alliance blocs: connected groups of three or more allied polities. */
  blocs(): number[][] {
    const seen = new Set<number>();
    const out: number[][] = [];
    for (const p of this.livingPolities()) {
      if (seen.has(p.id) || this.alliesOf(p.id).length === 0) continue;
      const group = [p.id];
      seen.add(p.id);
      for (let q = 0; q < group.length; q++)
        for (const a of this.alliesOf(group[q]!))
          if (!seen.has(a) && this.polities[a]!.extinct === null) {
            seen.add(a);
            group.push(a);
          }
      if (group.length >= 3)
        out.push(group.sort((x, y) => this.polities[y]!.population - this.polities[x]!.population));
    }
    return out.sort((x, y) => y.length - x.length);
  }

  allied(a: number, b: number): boolean {
    return this.alliances.has(key(a, b));
  }

  alliesOf(p: number): number[] {
    return [...(this.allyMap.get(p) ?? [])];
  }

  private setAlliance(a: number, b: number, on: boolean): void {
    const k = key(a, b);
    if (on) this.alliances.add(k);
    else this.alliances.delete(k);
    for (const [x, y] of [
      [a, b],
      [b, a],
    ] as const) {
      let set = this.allyMap.get(x);
      if (!set) this.allyMap.set(x, (set = new Set()));
      if (on) set.add(y);
      else set.delete(y);
    }
  }

  activeWars(): War[] {
    return this.openWars.filter((w) => w.end === null);
  }

  warsOf(p: number): War[] {
    return this.wars.filter((w) => w.end === null && (w.attackers.includes(p) || w.defenders.includes(p)));
  }

  atWar(a: number, b: number): boolean {
    return this.wars.some(
      (w) =>
        w.end === null &&
        ((w.attackers.includes(a) && w.defenders.includes(b)) ||
          (w.attackers.includes(b) && w.defenders.includes(a))),
    );
  }

  livingPolities(): Polity[] {
    return this.polities.filter((p) => p.extinct === null);
  }

  /**
   * Events touching a habitat in time order: the chronicle's events plus its unlogged settlement and
   * minor incidents (collisions, hydroponic failures, flares, plague, riots).
   */
  eventsOf(habitat: number): SocietyEvent[] {
    const out = this.events.filter((e) => e.habitats.includes(habitat));
    const insert = (e: SocietyEvent) => {
      const k = out.findIndex((x) => x.year > e.year);
      out.splice(k < 0 ? out.length : k, 0, e);
    };
    const y = this.settled[habitat]!;
    const from = this.founder[habitat]!;
    if (y >= 0 && from >= 0 && !out.some((e) => e.year === y && e.habitats[0] === habitat)) {
      const pol = this.ownerOf(habitat, y + 1);
      const name = pol >= 0 ? ` (${this.polities[pol]!.name})` : "";
      insert({
        year: y,
        kind: "settle",
        text: `Colonists from ${this.nameAt(from, y)} settle ${this.nameAt(habitat, y)}${name}`,
        habitats: [habitat, from],
        polities: pol >= 0 ? [pol] : [],
        major: false,
      });
    }
    const L = this.incidents;
    for (let k = 0; k < L.length; k += LEDGER) {
      if (L[k + 1] !== habitat) continue;
      const e = this.incidentEvent(L[k]!, habitat, L[k + 2]!, L[k + 3]!, L[k + 4]!, L[k + 5]!);
      if (e) insert(e);
    }
    return out;
  }

  /** A minor incident of the ledger as a line of the habitat's history, with its cause and agents. */
  private incidentEvent(
    year: number,
    i: number,
    code: number,
    value: number,
    other: number,
    extra: number,
  ): SocietyEvent | null {
    const pol = (p: number) => (p >= 0 ? `the ${this.polities[p]!.name}` : "an unknown flag");
    const pct = (permille: number) => (permille >= 10 ? ` (${Math.round(permille / 10)} %)` : "");
    const base = { year, habitats: [i], polities: [] as number[], major: false };
    switch (code) {
      case I_COLLISION: {
        const share = Math.floor(extra / 2);
        const own = other >= 0 && other === this.ownerOf(i, year + 1);
        const blame =
          other < 0 || own
            ? "; its own lanes are blamed"
            : extra % 2
              ? "; reparations are paid"
              : "; no one pays";
        return {
          ...base,
          kind: "collision",
          text: `The sunjammer ${shipNameOf(year, i)} of ${pol(other)} rams ${this.nameAt(i, year)}: ${fmtCount(value)} dead${pct(share)}${blame}`,
          polities: other >= 0 ? [other] : [],
          share: share / 1000,
        };
      }
      case I_HYDRO:
        return { ...base, kind: "famine", text: `The hydroponic gardens of ${this.nameAt(i, year)} fail` };
      case I_FLARE: {
        const e = other >= 0 ? this.episodes[other] : undefined;
        return {
          ...base,
          kind: "flare",
          text: `${e ? cap(e.name) : "A solar flare"} scorches ${this.nameAt(i, year)}: ${fmtCount(value)} dead${pct(extra)}`,
          share: extra / 1000,
        };
      }
      case I_PLAGUE: {
        const e = this.epidemics[value]!;
        const from = other >= 0 ? this.ownerOf(other, year + 1) : NONE;
        const src =
          other >= 0
            ? `, carried on ships from ${this.nameAt(other, year)}${from >= 0 ? ` of ${pol(from)}` : ""}`
            : "";
        return {
          ...base,
          kind: "plague",
          text: `The ${e.name} reaches ${this.nameAt(i, year)}${src}${extra >= 10 ? `; ${Math.round(extra / 10)} % of its people die` : ""}`,
          share: extra / 1000,
        };
      }
      case I_FAMINE: {
        const e = this.episodes[other]!;
        const donors: string[] = [];
        for (let k = 0; k < e.fed.length; k += 2)
          if (e.fed[k] === i && donors.length < 3) donors.push(this.nameAt(e.fed[k + 1]!, year));
        const own = e.origin === i && e.cause ? ` ${e.cause}` : "";
        return {
          ...base,
          kind: "famine",
          text: `Famine: ${e.name}${own}; ${fmtCount(value)} starve${pct(extra)}${donors.length ? `, fed by railgun from ${list(donors)}` : ", unfed by any railgun"}`,
          share: extra / 1000,
        };
      }
      case I_RIOT: {
        const f = this.factions.find((x) => x.id === other);
        return {
          ...base,
          kind: "riot",
          text: `Riots on ${this.nameAt(i, year)}${f ? ` as the ${f.name} vents its anger` : ""}: ${fmtCount(value)} dead`,
        };
      }
      default:
        return null;
    }
  }

  /** Railgun food shipments into (or, with `outgoing`, out of) a habitat this year. */
  reliefOf(i: number, outgoing = false): { habitat: number; people: number }[] {
    const out = [];
    const f = this.railFlows;
    for (let k = 0; k < f.length; k += 3)
      if (f[k + (outgoing ? 0 : 1)] === i)
        out.push({ habitat: f[k + (outgoing ? 1 : 0)]!, people: f[k + 2]! });
    return out;
  }

  artifactsAt(i: number): Artifact[] {
    return this.artifacts.filter((a) => a.habitat === i);
  }

  livingFactions(): Faction[] {
    return this.factions.filter((f) => f.end === null);
  }

  activeEpidemics(): Epidemic[] {
    return this.epidemics.filter((e) => e.end === null);
  }

  /** One sunjammer flight: the farthest a faction's members may be from its seat (voyage years). */
  flightYears(from: number, to: number): number {
    return this.voyageYears(from, to);
  }

  totalPopulation(): number {
    let s = 0;
    for (let i = 0; i < this.n; i++) s += this.pop[i]!;
    return s;
  }

  // ---------------------------------------------------------------------------------------------
  // Setup.

  private buildLinks(): [number, number][] {
    const { world, byA } = this;
    const hs = world.habitats;
    const n = this.n;
    const normal = hs.map((h) => {
      const { i, raan } = h.elements;
      return [Math.sin(i) * Math.sin(raan), -Math.sin(i) * Math.cos(raan), Math.cos(i)];
    });
    const metric = (x: number, y: number) => {
      const ex = hs[x]!.elements;
      const ey = hs[y]!.elements;
      const nx = normal[x]!;
      const ny = normal[y]!;
      const c = Math.min(1, Math.max(-1, nx[0]! * ny[0]! + nx[1]! * ny[1]! + nx[2]! * ny[2]!));
      return Math.abs(ex.a - ey.a) + 0.5 * ((ex.a + ey.a) / 2) * Math.acos(c);
    };
    const seen = new Set<number>();
    const out: [number, number][] = [];
    const add = (x: number, y: number) => {
      if (x === y) return;
      const k = key(x, y);
      if (seen.has(k)) return;
      seen.add(k);
      out.push(x < y ? [x, y] : [y, x]);
    };
    const W = 24;
    for (let r = 0; r < n; r++) {
      const i = byA[r]!;
      const cands: [number, number][] = [];
      for (let s = Math.max(0, r - W); s <= Math.min(n - 1, r + W); s++) {
        if (s !== r) cands.push([metric(i, byA[s]!), byA[s]!]);
      }
      cands.sort((p, q) => p[0] - q[0]);
      for (let k = 0; k < Math.min(P.neighbourLinks, cands.length); k++) add(i, cands[k]![1]);
      // Long-range partners within ±0.5 AU.
      const a = hs[i]!.elements.a;
      const lo = this.lowerBound(a - 0.5 * AU);
      const hi = this.lowerBound(a + 0.5 * AU);
      for (let k = 0; k < P.longLinks && hi - lo > 1; k++)
        add(i, byA[lo + Math.floor(this.rng.next() * (hi - lo))]!);
    }
    return out;
  }

  private lowerBound(a: number): number {
    let lo = 0;
    let hi = this.n;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (this.aSorted[m]! < a) lo = m + 1;
      else hi = m;
    }
    return lo;
  }

  private seedCradles(): void {
    const hs = this.world.habitats;
    const span = [this.aSorted[0]!, this.aSorted[this.n - 1]!];
    const k = this.config.cradles;
    for (let c = 0; c < k; c++) {
      // One cradle per radial band, the largest disc cylinder or swallower in it.
      const lo = span[0]! + ((span[1]! - span[0]!) * (c + 0.15)) / k;
      const hi = span[0]! + ((span[1]! - span[0]!) * (c + 0.85)) / k;
      let best = NONE;
      let bestScore = 0;
      for (const h of hs) {
        if (h.elements.a < lo || h.elements.a > hi || this.polity[h.id] !== NONE) continue;
        if (h.type !== "cylinder" && h.type !== "swallower") continue;
        if (h.elements.i > 0.1) continue;
        const score = h.capacity * (0.5 + this.rng.next());
        if (score > bestScore) {
          bestScore = score;
          best = h.id;
        }
      }
      if (best === NONE) continue;
      const gov = GOVERNMENTS[Math.floor(this.rng.next() * GOVERNMENTS.length)]!;
      const founder = this.newFigure("head", best, NONE, 35, 55);
      this.deed(founder, `led the survivors of the fall on ${hs[best]!.name}`);
      const p = this.newPolity(best, gov, [this.rng.range(-1, 1), this.rng.range(-1, 1)], null, founder);
      this.integrity[best] = 0.8;
      this.settle(best, p.id, this.capacity[best]! * 0.8 * 0.3, NONE);
      this.agriculture[best] = 0.5;
      this.industry[best] = 0.5;
      this.culture[best] = 0.5;
      this.wealth[best] = 2;
      this.loyalty[best] = 1;
      const head = founder;
      this.log(
        "cradle",
        `${hs[best]!.name} survives the fall of the last Occupation and founds the ${p.name} under ${this.styleOf(head.id)}`,
        [best],
        [p.id],
        true,
        [head.id],
      );
    }
  }

  private newPolity(
    capital: number,
    gov: Government,
    ideology: [number, number],
    parent: number | null,
    head: Figure | null = null,
  ): Polity {
    const base = this.world.habitats[capital]!.name.split(" ")[0]!;
    const nouns = GOV[gov].nouns;
    const noun = nouns[Math.floor(this.rng.next() * nouns.length)]!;
    let name = this.rng.next() < 0.5 ? `${base} ${noun}` : `${noun} of ${base}`;
    if (this.polities.some((p) => p.name === name)) name = `New ${name}`;
    const p: Polity = {
      id: this.polities.length,
      name,
      gov,
      ideology,
      capital,
      founded: this.year,
      extinct: null,
      parent,
      members: 0,
      population: 0,
      power: 0,
      wealth: 0,
      weariness: 0,
      infamy: 0,
      head: NONE,
      rulers: [],
      tally: [0, 0, 0, 0, 0, 0],
    };
    this.polities.push(p);
    this.install(p, head ?? this.newFigure("head", capital, p.id, 30, 55), NONE);
    return p;
  }

  /** Change who governs a habitat, keeping the ownership log. */
  private setPolity(i: number, polity: number): void {
    if (this.polity[i] === polity) return;
    this.polity[i] = polity;
    this.ownership.push(this.year, i, polity);
    this.ownersCache = null;
  }

  private settle(i: number, polity: number, people: number, from: number): void {
    this.setPolity(i, polity);
    this.settled[i] = this.year;
    this.founder[i] = from;
    this.pop[i] = people;
    this.reserved[i] = 0;
    this.lost[i] = 0;
    this.cooperation[i] = GOV[this.polities[polity]!.gov].coop;
    this.loyalty[i] = 0.8;
  }

  private log(
    kind: EventKind,
    text: string,
    habitats: number[],
    polities: number[],
    major: boolean,
    figures?: number[],
    share?: number,
  ): void {
    const e: SocietyEvent = { year: this.year, kind, text, habitats, polities, major };
    if (figures?.length) e.figures = figures;
    if (share !== undefined) e.share = Math.round(share * 1000) / 1000;
    this.events.push(e);
  }

  private name(i: number): string {
    return this.names[i]!;
  }

  /** A habitat's name now. */
  nameOf(i: number): string {
    return this.names[i]!;
  }

  /** A habitat's name in a given year. */
  nameAt(i: number, year: number): string {
    let name = (this.world.habitats[i] as { birthName?: string }).birthName ?? this.world.habitats[i]!.name;
    for (const [h, y, n] of this.renames) {
      if (y > year) break;
      if (h === i) name = n;
    }
    return name;
  }

  /** Earlier names of a habitat: [name, first year, last year] (the original name first). */
  formerNames(i: number): [string, number, number][] {
    const out: [string, number, number][] = [];
    let name = (this.world.habitats[i] as { birthName?: string }).birthName ?? this.world.habitats[i]!.name;
    let from = this.settled[i]! >= 0 ? this.settled[i]! : 0;
    for (const [h, y, n] of this.renames) {
      if (h !== i) continue;
      out.push([name, from, y]);
      name = n;
      from = y;
    }
    return out;
  }

  /** Show current names in the world (keeps each habitat's first name as birthName). */
  applyNames(): void {
    this.world.habitats.forEach((h, i) => {
      const x = h as { birthName?: string; name: string };
      x.birthName ??= x.name;
      x.name = this.names[i]!;
    });
  }

  private rename(i: number, name: string, by: number): void {
    const old = this.names[i]!;
    this.names[i] = name;
    this.renames.push([i, this.year, name]);
    this.log("rename", `${old} is renamed ${name} by the ${this.polities[by]!.name}`, [i], [by], false);
  }

  // ---------------------------------------------------------------------------------------------
  // One year.

  step(): void {
    const t0 = this.timeOfYear(this.year);
    const t1 = t0 + YEAR;
    const nearPlay = this.year >= this.config.historyYears - 3;
    this.eph.positionsAt(t0 + YEAR / 2, this.pos);

    this.arrivals(t0);
    this.updateLinks();
    const contacts = this.tradePass();
    this.contactsThisYear = contacts;
    this.railRelief(t0, nearPlay);
    this.updateHabitats();
    this.colonize(t0, nearPlay);
    this.aggregate();
    this.drift();
    this.incidentsStep();
    this.diplomacy(contacts);
    this.fight(nearPlay, t0);
    this.factionStep();
    this.unions(contacts);
    this.catastrophes();
    this.aggregate();
    this.figuresStep();
    this.faminesStep();
    this.fadeGrudges();
    this.trackArtifacts();
    // Forget small factions that came to nothing.
    this.factions = this.factions.filter(
      (f) => f.end === null || f.peak >= P.secessionMinRegion || f.outcome?.startsWith("seceded"),
    );
    this.record();
    this.traffic = this.traffic.filter((v) => v.arrive > t1);
    this.year++;
    this.version++;
  }

  private dist(i: number, j: number): number {
    const p = this.pos;
    const dx = p[i * 3]! - p[j * 3]!;
    const dy = p[i * 3 + 1]! - p[j * 3 + 1]!;
    const dz = p[i * 3 + 2]! - p[j * 3 + 2]!;
    return Math.sqrt(dx * dx + dy * dy + dz * dz);
  }

  /** Brachistochrone voyage time (years) with the sail technology of the sender. */
  private voyageYears(from: number, to: number): number {
    const a = (0.5 + 1.5 * this.culture[from]!) * 1e-3;
    return (2 * Math.sqrt(this.dist(from, to) / a)) / YEAR;
  }

  private arrivals(t0: number): void {
    const keep: Voyage[] = [];
    for (const v of this.expeditions) {
      if (v.arrive > t0) {
        keep.push(v);
        continue;
      }
      const i = v.to;
      const mother = this.polities[v.polity]!;
      if (this.polity[i] !== NONE || mother.extinct !== null) {
        this.reserved[i] = 0;
        continue;
      }
      // Independence of distant colonies.
      const capital = mother.capital;
      const tau = capital >= 0 ? this.voyageYears(capital, i) : 1;
      // Colonies founded beyond easy reach of the capital tend to go their own way.
      const pInd =
        (P.independenceBase + P.independencePerYear * Math.max(0, tau - P.loyaltyEasyReach)) *
        GOV[mother.gov].laxity;
      let pol = v.polity;
      if (this.rng.next() < pInd) {
        const gov =
          this.rng.next() < 0.6 ? mother.gov : GOVERNMENTS[Math.floor(this.rng.next() * GOVERNMENTS.length)]!;
        const leader = this.newFigure("head", v.from, mother.id, 25, 50);
        this.deed(leader, `led the colonists from ${this.name(v.from)} to ${this.name(i)}`);
        const np = this.newPolity(i, gov, this.mutateIdeology(mother.ideology, 0.4), mother.id, leader);
        this.setRegard(np.id, mother.id, 0.55, 0.1);
        this.setRegard(mother.id, np.id, 0.5, 0.15);
        pol = np.id;
        this.settle(i, pol, v.people, v.from);
        this.log(
          "independence",
          `Colonists from ${this.name(v.from)} settle ${this.name(i)} beyond the reach of the ${mother.name} and found the ${np.name}, led by ${leader.name}`,
          [i, v.from],
          [np.id, mother.id],
          true,
          [leader.id],
        );
      } else {
        // Ordinary settlements are not logged: settled[] and founder[] record them (see eventsOf).
        this.settle(i, pol, v.people, v.from);
      }
      this.agriculture[i] = 0.12;
      this.industry[i] = 0.1;
      this.culture[i] = this.culture[v.from]! * 0.9;
      this.wealth[i] = 0.3;
    }
    this.expeditions = keep;
  }

  private mutateIdeology(base: [number, number], s: number): [number, number] {
    const c = (x: number) => Math.max(-1, Math.min(1, x));
    return [c(base[0] + s * this.rng.normal()), c(base[1] + s * this.rng.normal())];
  }

  private updateLinks(): void {
    const { linkA, linkB } = this;
    for (let k = 0; k < linkA.length; k++) {
      const a = linkA[k]!;
      const b = linkB[k]!;
      if (this.polity[a] === NONE && this.polity[b] === NONE) {
        this.linkW[k] = 0;
        continue;
      }
      const cu = Math.max(this.culture[a]!, this.culture[b]!);
      const acc = (0.5 + 1.5 * cu) * 1e-3;
      const tau = (2 * Math.sqrt(this.dist(a, b) / acc)) / YEAR;
      this.linkTau[k] = tau;
      const x = tau / P.contactTau;
      this.linkW[k] = 1 / (1 + x * x);
    }
  }

  private rho(pa: number, pb: number): number {
    if (pa === pb) return P.rhoSame;
    if (this.allied(pa, pb)) return P.rhoAllied;
    if (this.atWarCached.has(key(pa, pb))) return 0;
    return P.rhoNeutral;
  }

  private contactsThisYear = new Map<number, Contact>();
  private atWarCached = new Set<number>();
  /** Open wars, and for each polity the wars it fights in (war id, or −1 − id on the defending side). */
  private openWars: War[] = [];
  private warSide = new Map<number, number[]>();
  private atWarPolities = new Set<number>();
  private pairWar = new Map<number, War>();
  private readonly allyMap = new Map<number, Set<number>>();
  private polTrade = new Float64Array(64);

  private output(i: number): number {
    return (0.35 * this.agriculture[i]! + 0.65 * this.industry[i]!) * (0.6 + 0.6 * this.culture[i]!);
  }

  private tradePass(): Map<number, Contact> {
    const { linkA, linkB, linkW, linkVolume } = this;
    this.foodImport.fill(0);
    this.partnerCulture.fill(0);
    this.tradeSum.fill(0);
    this.bond.fill(0);
    this.refreshWarSets();
    if (this.polTrade.length < this.polities.length)
      this.polTrade = new Float64Array(this.polities.length * 2);
    else this.polTrade.fill(0);
    const contacts = new Map<number, Contact>();
    // Per-habitat factors of the trade volume: Y, and √Y·cooperation·√(government trade bias).
    const Y = this.econ;
    const q = this.tradeFactor;
    for (let i = 0; i < this.n; i++) {
      const pol = this.polity[i]!;
      if (pol === NONE) continue;
      Y[i] = this.pop[i]! * this.output(i);
      q[i] = Math.sqrt(Y[i]! * GOV[this.polities[pol]!.gov].trade) * this.cooperation[i]!;
    }
    for (let k = 0; k < linkA.length; k++) {
      linkVolume[k] = 0;
      const i = linkA[k]!;
      const j = linkB[k]!;
      const pi = this.polity[i]!;
      const pj = this.polity[j]!;
      if (pi === NONE || pj === NONE) continue;
      const w = linkW[k]!;
      const Yi = Y[i]!;
      const Yj = Y[j]!;
      const c =
        0.25 +
        Math.abs(this.agriculture[i]! - this.industry[i]! - (this.agriculture[j]! - this.industry[j]!));
      const V = P.tradeK * w * c * q[i]! * q[j]! * (pi === pj ? P.rhoSame : this.rho(pi, pj));
      linkVolume[k] = V;
      this.polTrade[pi]! += V;
      this.polTrade[pj]! += V;
      this.tradeSum[i]! += V;
      this.tradeSum[j]! += V;
      if (Yi > 0 && Yj > 0) {
        const dAg = this.agriculture[i]! - this.agriculture[j]!;
        if (dAg > 0) this.foodImport[j]! += (2 * V * dAg) / Yj;
        else this.foodImport[i]! += (-2 * V * dAg) / Yi;
      }
      this.partnerCulture[i] = Math.max(this.partnerCulture[i]!, this.culture[j]! * Math.min(1, 2 * w));
      this.partnerCulture[j] = Math.max(this.partnerCulture[j]!, this.culture[i]! * Math.min(1, 2 * w));
      if (pi === pj) {
        if (w > this.bond[i]!) this.bond[i] = w;
        if (w > this.bond[j]!) this.bond[j] = w;
      } else {
        const kk = key(pi, pj);
        let ct = contacts.get(kk);
        if (!ct) {
          ct = { a: Math.min(pi, pj), b: Math.max(pi, pj), trade: 0, links: 0 };
          contacts.set(kk, ct);
        }
        ct.trade += V;
        if (w > 0.2) ct.links++;
      }
    }
    return contacts;
  }

  private updateHabitats(): void {
    this.computeBoosts();
    const B = this.boost;
    for (let i = 0; i < this.n; i++) {
      const pol = this.polity[i]!;
      if (pol === NONE) continue;
      const g = GOV[this.polities[pol]!.gov];
      const strain = this.front[i]! ? 1 : 0;
      const Cu = this.culture[i]!;
      this.grievance[i]! *= 1 - P.grievanceDecay;
      if (strain) this.aggrieve(i, P.frontGrievance, G_WAR);
      // 1. Development and restoration (artifacts raise what a habitat can reach).
      const E = P.developRate * (0.4 + Cu) * (1 - 0.7 * strain);
      const f = this.agriculture[i]! / P.foodNeed;
      const hunger = f + this.foodImport[i]! + this.relief[i]! < 1 ? 1.6 : 1;
      this.agriculture[i]! += E * g.wa * hunger * (this.potAg[i]! + B[i * 4]! - this.agriculture[i]!);
      this.industry[i]! += E * g.wi * (this.potIn[i]! + B[i * 4 + 1]! - this.industry[i]!);
      this.integrity[i]! +=
        P.restoreRate * (1 + B[i * 4 + 3]!) * this.industry[i]! * (1 - this.integrity[i]!);
      // 2–3. Food and population. Railgun relief from fellow and allied habitats counts as food.
      const fEff = Math.min(1.2, f + Math.min(this.foodImport[i]!, 0.8) + this.relief[i]!);
      const K = this.capacity[i]! * this.integrity[i]! * Math.min(1, fEff);
      const r = P.growthRate * (0.6 + 0.4 * Cu);
      let p = this.pop[i]!;
      if (p < K) p += r * p * (1 - p / K);
      else {
        const loss = P.overshootLoss * (p - K);
        // Starving people blame those who could have fed them; a real hunger is part of a famine.
        if (fEff < 1 && p > 0) {
          const famine = loss >= 50 && loss >= 0.002 * p ? this.hunger(i, loss) : this.famineOf[i]!;
          this.aggrieve(i, (P.famineGrievance * loss) / p, G_FAMINE, famine);
        }
        p -= loss;
      }
      this.pop[i] = Math.max(p, 0);
      // 4. Output and wealth.
      const y = this.output(i);
      const Y = this.pop[i]! * y;
      const profit = Y > 0 ? (P.tradeProfit * this.tradeSum[i]!) / Math.max(this.pop[i]!, 1) : 0;
      this.wealth[i]! += y * P.savingRate * g.wealthBias + profit - P.wealthDecay * this.wealth[i]!;
      if (strain) this.wealth[i]! *= 1 - P.warSpending;
      // Trade openness.
      const open = Y > 0 ? this.tradeSum[i]! / Y / P.tradeRef : 0;
      this.trade[i]! += 0.2 * (open / (open + 1) - this.trade[i]!);
      // 5. Culture.
      const prosp = this.prosperity(i);
      const cuT = 0.5 * prosp + 0.3 * this.partnerCulture[i]! + 0.2 * g.cultureBias + B[i * 4 + 2]!;
      this.culture[i]! += P.cultureRate * (cuT - Cu) - (strain ? 0.05 * Cu : 0);
      // 6. Cooperation.
      const atWar = this.atWarPolities.has(pol) ? 1 : 0;
      const coT = Math.min(1, Math.max(0, g.coop + 0.25 * this.trade[i]! - 0.3 * atWar));
      this.cooperation[i]! +=
        P.coopRate * (coT - this.cooperation[i]!) - (strain ? 0.1 * this.cooperation[i]! : 0);
      // 7. Loyalty.
      const cap = this.polities[pol]!.capital;
      if (cap === i) this.loyalty[i] = 1;
      else if (cap >= 0) {
        // Cohesion: a state holds together while its worlds can reach each other easily. Size alone
        // does not matter; a habitat drifting out of easy reach of its fellows (orbital phasing) does.
        const tau = this.voyageYears(cap, i);
        const lT =
          0.75 +
          g.loyaltyBias +
          P.loyaltyBond * (this.bond[i]! - 0.5) -
          P.loyaltyDistance * Math.max(0, tau - P.loyaltyEasyReach) -
          0.4 * Math.abs(Cu - this.culture[cap]!) +
          0.3 * (prosp - 0.5) -
          this.polities[pol]!.weariness * 0.3 -
          P.grievanceLoyalty * this.grievance[i]!;
        this.loyalty[i]! += P.loyaltyRate * (Math.min(1, Math.max(0, lT)) - this.loyalty[i]!);
      }
      this.front[i] = 0;
    }
  }

  private colonize(t0: number, nearPlay: boolean): void {
    const hs = this.world.habitats;
    for (let i = 0; i < this.n; i++) {
      const pol = this.polity[i]!;
      if (pol === NONE) continue;
      const K = this.capacity[i]! * this.integrity[i]!;
      const fill = this.pop[i]! / Math.max(K, 1);
      if (
        fill < P.colonyThreshold ||
        this.industry[i]! < P.colonyMinIndustry ||
        this.wealth[i]! < P.colonyCost
      )
        continue;
      if (this.rng.next() > P.colonyChance * (fill - P.colonyThreshold)) continue;
      // Sample targets within sail range.
      const range = (P.colonyRange + P.colonyRangeCulture * this.culture[i]!) * AU;
      const a = hs[i]!.elements.a;
      const lo = this.lowerBound(a - range);
      const hi = this.lowerBound(a + range);
      let best = NONE;
      let bestScore = 0;
      for (let s = 0; s < 10; s++) {
        const j = this.byA[lo + Math.floor(this.rng.next() * (hi - lo))]!;
        if (!this.settleable[j] || this.polity[j] !== NONE || this.reserved[j]) continue;
        const tau = this.voyageYears(i, j);
        const x = tau / (2 * P.contactTau);
        const score =
          (this.capacity[j]! * this.integrity[j]! * (this.potAg[j]! + this.potIn[j]!)) / (1 + x * x);
        if (score > bestScore) {
          bestScore = score;
          best = j;
        }
      }
      if (best === NONE) continue;
      const people = Math.min(this.pop[i]! * P.colonyShare, P.colonyMax, this.capacity[best]! * 0.5);
      this.pop[i]! -= people;
      this.wealth[i]! -= P.colonyCost;
      this.reserved[best] = 1;
      const depart = t0 + YEAR + this.rng.next() * YEAR;
      const v: Voyage = {
        from: i,
        to: best,
        depart,
        arrive: depart + this.voyageYears(i, best) * YEAR,
        kind: "colony",
        polity: pol,
        people,
      };
      this.expeditions.push(v);
      if (nearPlay) this.traffic.push(v);
    }
  }

  /** Yearly drift of polity ideology and recovery from war weariness. */
  private drift(): void {
    for (const p of this.polities) {
      if (p.extinct !== null) continue;
      p.ideology = this.mutateIdeology(p.ideology, 0.02);
      if (!this.atWarPolities.has(p.id)) p.weariness = Math.max(0, p.weariness - 0.1);
    }
  }

  /** Recount polity members, population, power and wealth; detect extinction and lost capitals. */
  private aggregate(): void {
    for (const p of this.polities) {
      p.members = 0;
      p.population = 0;
      p.power = 0;
      p.wealth = 0;
    }
    for (let i = 0; i < this.n; i++) {
      const pol = this.polity[i]!;
      if (pol === NONE) continue;
      const p = this.polities[pol]!;
      const W = this.wealth[i]!;
      p.members++;
      p.population += this.pop[i]!;
      p.power += Math.sqrt(this.pop[i]!) * (0.3 + this.industry[i]!) * (0.5 + W / (W + P.wealthRef));
      p.wealth += W * this.pop[i]!;
    }
    for (const p of this.polities) {
      if (p.extinct !== null) continue;
      if (p.members === 0) {
        p.extinct = this.year;
        p.capital = NONE;
        if (p.head >= 0) {
          const h = this.figures[p.head]!;
          this.leaveOffice(h, false);
          this.deed(h, `outlived the ${p.name}`);
        }
        for (const a of this.alliesOf(p.id)) this.setAlliance(p.id, a, false);
        this.log("extinct", `The ${p.name} is no more`, [], [p.id], true);
        continue;
      }
      if (p.capital < 0 || this.polity[p.capital] !== p.id) {
        let best = NONE;
        for (let i = 0; i < this.n; i++)
          if (this.polity[i] === p.id && (best < 0 || this.pop[i]! > this.pop[best]!)) best = i;
        p.capital = best;
      }
    }
  }

  private coalitionPower(p: number): number {
    let s = this.polities[p]!.power;
    for (const a of this.alliesOf(p)) s += 0.6 * this.polities[a]!.power;
    return s;
  }

  private setRegard(a: number, b: number, trust: number, suspicion: number): void {
    this.trust.set(dkey(a, b), clamp01(trust));
    this.suspicion.set(dkey(a, b), clamp01(suspicion));
  }

  private bumpSuspicion(a: number, b: number, d: number): void {
    this.suspicion.set(dkey(a, b), clamp01(this.suspicionOf(a, b) + d));
  }

  /**
   * Reputation between polities in contact: trust grows with trade, shared ideas, shared enemies and
   * alliance; suspicion grows with border friction, the other's aggression and infamy, and a much
   * stronger neighbour. Alliances need trust without suspicion; wars come from suspicion without trust.
   */
  private diplomacy(contacts: Map<number, Contact>): void {
    const pols = this.polities;
    for (const [k, c] of contacts) {
      const A = pols[c.a]!;
      const B = pols[c.b]!;
      if (A.extinct !== null || B.extinct !== null) continue;
      const tradeA = this.polityTrade(c.a);
      const tradeB = this.polityTrade(c.b);
      const dI = Math.hypot(A.ideology[0] - B.ideology[0], A.ideology[1] - B.ideology[1]);
      const sim = 1 - dI / 2;
      const friction = Math.min(1, c.links / 8);
      const commonEnemy = this.shareEnemy(c.a, c.b) ? 1 : 0;
      const allied = this.alliances.has(k);
      const atWar = this.atWarCached.has(k);
      for (const [X, Y, tX] of [
        [A, B, tradeA],
        [B, A, tradeB],
      ] as const) {
        const share = Math.min(1, c.trade / (1e-9 + tX));
        const stronger = Math.max(0, Math.min(1, Y.power / Math.max(X.power, 1e-9) - 1));
        const tT =
          0.05 + 0.6 * share + 0.35 * sim + 0.25 * commonEnemy + 0.15 * (allied ? 1 : 0) - 0.3 * Y.infamy;
        const sT =
          0.2 * friction +
          0.45 * GOV[Y.gov].aggression +
          0.25 * stronger +
          0.3 * (1 - sim) +
          0.35 * Y.infamy +
          (atWar ? 0.5 : 0) -
          0.25 * share;
        const dk = dkey(X.id, Y.id);
        const T = this.trustOf(X.id, Y.id);
        const S = this.suspicionOf(X.id, Y.id);
        this.trust.set(
          dk,
          clamp01(T + P.relationRate * (clamp01(tT) - T) + P.relationNoise * this.rng.normal()),
        );
        this.suspicion.set(
          dk,
          clamp01(S + P.relationRate * (clamp01(sT) - S) + P.relationNoise * this.rng.normal()),
        );
      }
      const tAB = this.trustOf(c.a, c.b);
      const tBA = this.trustOf(c.b, c.a);
      const sAB = this.suspicionOf(c.a, c.b);
      const sBA = this.suspicionOf(c.b, c.a);

      if (
        !allied &&
        !atWar &&
        Math.min(tAB, tBA) > P.allianceTrust &&
        Math.max(sAB, sBA) < P.allianceSuspicion &&
        GOV[A.gov].coop + GOV[B.gov].coop > 0.7
      ) {
        this.setAlliance(c.a, c.b, true);
        this.log(
          "alliance",
          `The ${A.name} and the ${B.name} form an alliance`,
          [A.capital, B.capital],
          [A.id, B.id],
          true,
        );
      } else if (
        allied &&
        (Math.min(tAB, tBA) < P.allianceBreakTrust || Math.max(sAB, sBA) > P.allianceBreakSuspicion)
      ) {
        this.setAlliance(c.a, c.b, false);
        // The side that trusted less broke faith, and is known for it.
        const breaker = tAB < tBA ? A : B;
        const other = breaker === A ? B : A;
        breaker.infamy += 0.1;
        breaker.tally[TALLY.broken]!++;
        this.grudge(other.id, breaker.id, "betrayal", breaker.id, 0.4);
        this.trust.set(dkey(other.id, breaker.id), this.trustOf(other.id, breaker.id) * 0.5);
        this.log(
          "split",
          `The ${breaker.name} breaks its alliance with the ${other.name}`,
          [],
          [A.id, B.id],
          true,
        );
      } else if (!allied && !atWar && (this.truce.get(k) ?? -1) < this.year) {
        // A side that deeply suspects and does not trust the other considers war, if it is strong enough.
        for (const [att, def, S, T] of [
          [A, B, sAB, tAB],
          [B, A, sBA, tBA],
        ] as const) {
          // A remembered wrong hardens suspicion and silences trust.
          const g = this.grudgeAgainst(att.id, def.id);
          const gw = g ? P.grudgeWar * g.weight : 0;
          if (S + gw < P.warSuspicion || T - gw > P.warTrust) continue;
          // Few states fight on many fronts by choice.
          if ((this.warSide.get(att.id)?.length ?? 0) >= P.maxOpenWars) continue;
          const ratio = this.coalitionPower(att.id) / Math.max(1e-9, this.coalitionPower(def.id));
          if (
            ratio > 1.25 - 0.4 * GOV[att.gov].aggression &&
            this.rng.next() < P.warChance * (0.5 + GOV[att.gov].aggression)
          ) {
            this.declareWar(att.id, def.id, g ? `to avenge ${this.grudgeText(g)}` : null);
            break;
          }
        }
      }
    }
    // Out of contact, feelings fade toward indifference; infamy is slowly forgotten. The dead are
    // forgotten entirely.
    for (const map of [this.trust, this.suspicion])
      for (const [k, v] of map) {
        const a = Math.floor(k / 1_000_003);
        const b = k % 1_000_003;
        if (pols[a]!.extinct !== null || pols[b]!.extinct !== null) map.delete(k);
        else if (!contacts.has(key(a, b))) map.set(k, v * 0.98);
      }
    for (const p of pols) if (p.extinct === null) p.infamy *= 1 - P.infamyDecay;
  }

  private polityTrade(p: number): number {
    return this.polTrade[p] ?? 0;
  }

  private refreshWarSets(): void {
    this.atWarCached = new Set();
    this.atWarPolities = new Set();
    this.pairWar = new Map();
    this.warSide = new Map();
    this.openWars = this.openWars.filter((w) => w.end === null);
    for (const w of this.openWars) {
      for (const a of w.attackers)
        for (const b of w.defenders) {
          this.atWarCached.add(key(a, b));
          this.pairWar.set(key(a, b), w);
        }
      for (const a of w.attackers) this.warSide.set(a, [...(this.warSide.get(a) ?? []), w.id]);
      for (const d of w.defenders) this.warSide.set(d, [...(this.warSide.get(d) ?? []), -1 - w.id]);
      for (const a of [...w.attackers, ...w.defenders]) this.atWarPolities.add(a);
    }
  }

  /** Whether two polities fight on the same side of some war. */
  private shareEnemy(a: number, b: number): boolean {
    const sa = this.warSide.get(a);
    const sb = this.warSide.get(b);
    if (!sa || !sb) return false;
    for (const x of sa) if (sb.includes(x)) return true;
    return false;
  }

  private declareWar(att: number, def: number, cause: string | null): void {
    const A = this.polities[att]!;
    const B = this.polities[def]!;
    const base = this.name(B.capital >= 0 ? B.capital : A.capital).split(" ")[0]!;
    const count = (this.warNames.get(base) ?? 0) + 1;
    this.warNames.set(base, count);
    const ordinal = ["", "Second ", "Third ", "Fourth ", "Fifth "][count - 1] ?? `${ordinalOf(count)} `;
    const war: War = {
      id: this.wars.length,
      name: `${ordinal}${base} War`,
      attackers: [att],
      defenders: [def],
      start: this.year,
      end: null,
      captured: 0,
      casualties: 0,
      outcome: null,
      cause: cause ?? this.casusBelli(A, B),
      admiral: NONE,
    };
    this.wars.push(war);
    A.tally[TALLY.warsStarted]!++;
    this.openWars.push(war);
    // The victim and its friends will remember; the aggressor's name suffers everywhere.
    this.setRegard(def, att, this.trustOf(def, att) * 0.2, 0.95);
    for (const ally of this.alliesOf(def)) this.bumpSuspicion(ally, att, 0.3);
    A.infamy += 0.3;
    this.log(
      "war",
      `The ${A.name} declares war on the ${B.name} ${war.cause}: the ${war.name}`,
      [A.capital, B.capital],
      [att, def],
      true,
    );
    const join = (side: number[], other: number[], leader: number) => {
      for (const ally of this.alliesOf(leader)) {
        if (side.includes(ally) || other.includes(ally)) continue;
        if (other.some((o) => this.allied(ally, o))) continue;
        if (this.relation(ally, leader) > P.joinWar) {
          side.push(ally);
          this.log(
            "join",
            `The ${this.polities[ally]!.name} joins the ${war.name}`,
            [],
            [ally, leader],
            true,
          );
        }
      }
    };
    join(war.defenders, war.attackers, def);
    join(war.attackers, war.defenders, att);
    this.refreshWarSets();
  }

  private fight(nearPlay: boolean, t0: number): void {
    const { linkA, linkB, linkW } = this;
    interface Front {
      war: War;
      ratioA: number;
      fronts: number;
      lossA: number;
      lossD: number;
      capA: number;
      capD: number;
    }
    const active = new Map<War, Front>();
    for (const war of this.wars) {
      if (war.end !== null) continue;
      // Sides keep their full roll for the record; extinct polities simply have no habitats left.
      const aliveA = war.attackers.some((p) => this.polities[p]!.extinct === null);
      const aliveD = war.defenders.some((p) => this.polities[p]!.extinct === null);
      if (!aliveA || !aliveD) {
        this.endWar(war, aliveA ? "attackers" : "defenders");
        continue;
      }
      const pa = war.attackers.reduce((s, p) => s + this.polities[p]!.power, 0);
      const pd = war.defenders.reduce((s, p) => s + this.polities[p]!.power, 0);
      active.set(war, {
        war,
        ratioA: pa / Math.max(pd, 1e-9),
        fronts: 0,
        lossA: 0,
        lossD: 0,
        capA: 0,
        capD: 0,
      });
    }
    if (active.size === 0) return;
    this.refreshWarSets();

    // One pass over the contact network: every link between enemies is a front.
    for (let k = 0; k < linkA.length; k++) {
      if (linkW[k]! < 0.15) continue;
      const i = linkA[k]!;
      const j = linkB[k]!;
      const pi = this.polity[i]!;
      const pj = this.polity[j]!;
      if (pi === NONE || pj === NONE || pi === pj) continue;
      const war = this.pairWar.get(key(pi, pj));
      if (!war) continue;
      const f = active.get(war);
      if (!f) continue;
      const attI = war.attackers.includes(pi);
      f.fronts++;
      for (const h of [i, j]) {
        if (this.front[h]) continue;
        this.front[h] = 1;
        const loss = this.pop[h]! * (P.frontCasualties + P.frontCasualtiesRandom * this.rng.next());
        this.pop[h]! -= loss;
        this.industry[h]! *= 0.98;
        this.integrity[h]! *= 0.985;
        war.casualties += loss;
        if ((h === i) === attI) f.lossA += loss;
        else f.lossD += loss;
      }
      // The stronger side may take the weaker side's habitat.
      const attackersStronger = f.ratioA >= 1;
      const [weak, strong] = attackersStronger === attI ? [j, i] : [i, j];
      const ratio = attackersStronger ? f.ratioA : 1 / f.ratioA;
      const loser = this.polity[weak]!;
      const winner = this.polity[strong]!;
      const isCapital = this.polities[loser]!.capital === weak;
      // Force is hard to project beyond easy reach of the winner's capital.
      const wCap = this.polities[winner]!.capital;
      const far = wCap >= 0 ? Math.max(0, this.voyageYears(wCap, weak) - P.loyaltyEasyReach) : 0;
      const pCap =
        Math.min(0.3, P.captureRate * (ratio - 1)) *
        (isCapital ? 0.3 : 1) *
        Math.exp(-far / P.projectionYears);
      if (this.rng.next() < pCap) {
        const oldName = this.name(weak);
        this.setPolity(weak, winner);
        this.bumpSuspicion(loser, winner, 0.1);
        const W = this.polities[winner]!;
        const L = this.polities[loser]!;
        W.infamy += 0.02;
        W.tally[TALLY.taken]!++;
        L.tally[TALLY.lost]!++;
        this.loyalty[weak] = 0.3;
        this.culture[weak]! *= 0.9;
        this.aggrieve(weak, 0.5, G_WAR, war.id);
        // The loser remembers; a winner retaking what it lost has its vengeance.
        const back = this.grudgesOf(winner).find(
          (g) => g.against === loser && (g.kind === "taking" || g.kind === "capital") && g.ref === weak,
        );
        if (back) this.avenge(winner, back);
        this.grudge(loser, winner, isCapital ? "capital" : "taking", weak, isCapital ? 0.7 : 0.2);
        // A fallen capital may take its head of state with it.
        const head = isCapital && L.head >= 0 && this.rng.next() < 0.4 ? this.figures[L.head]! : null;
        // Conquerors may give the habitat a name in their own style, or restore its first name.
        if (wCap >= 0 && this.rng.next() < P.renameChance) {
          const first =
            (this.world.habitats[weak] as { birthName?: string }).birthName ??
            this.world.habitats[weak]!.name;
          const restore = oldName !== first && this.ownerOf(weak, this.settled[weak]! + 1) === winner;
          const next = restore ? first : graftName(oldName, this.name(wCap));
          if (next !== oldName && !this.names.includes(next)) this.rename(weak, next, winner);
        }
        // Treasures of the conquered may be carried off to the victor's capital.
        for (const a of this.artifacts) {
          if (a.habitat !== weak || wCap < 0 || this.rng.next() > 0.4) continue;
          a.habitat = wCap;
          this.bumpSuspicion(loser, winner, 0.1);
          this.grudge(loser, winner, "theft", a.id, 0.5);
          this.log(
            "artifact",
            `The ${this.polities[winner]!.name} carries ${a.name} off from ${this.name(weak)} to ${this.name(wCap)}`,
            [weak, wCap],
            [winner, loser],
            true,
          );
        }
        war.captured++;
        if (attackersStronger) f.capA++;
        else f.capD++;
        this.log(
          "capture",
          `The ${W.name} takes ${oldName}${isCapital ? ", its capital," : ""} from the ${L.name} in the ${war.name}${back ? `, avenging ${this.grudgeText(back)}` : ""}`,
          [weak],
          [winner, loser],
          isCapital,
        );
        if (head) {
          this.deed(head, `fell with ${oldName} to the ${W.name}`);
          this.die(head, `was killed when the ${W.name} took ${oldName}`, `is killed as ${oldName} falls`);
        }
      }
      if (nearPlay && this.rng.next() < 0.3) {
        const depart = t0 + YEAR + this.rng.next() * YEAR;
        this.traffic.push({
          from: strong,
          to: weak,
          depart,
          arrive: depart + this.voyageYears(strong, weak) * YEAR,
          kind: "war",
          polity: winner,
          people: 0,
        });
      }
    }

    // War weariness and peace.
    for (const f of active.values()) {
      const war = f.war;
      const popA = war.attackers.reduce((s, p) => s + this.polities[p]!.population, 0);
      const popD = war.defenders.reduce((s, p) => s + this.polities[p]!.population, 0);
      const idle = f.fronts ? 0 : 0.05;
      const wA = 0.05 + idle + (f.lossA / Math.max(popA, 1)) * 8 + f.capD * 0.05;
      const wD = 0.05 + idle + (f.lossD / Math.max(popD, 1)) * 8 + f.capA * 0.05;
      for (const p of war.attackers) this.polities[p]!.weariness += wA;
      for (const p of war.defenders) this.polities[p]!.weariness += wD;
      const lead = (ps: number[]) =>
        this.polities.find((q) => ps.includes(q.id) && q.extinct === null) ?? this.polities[ps[0]!]!;
      const tiredA = lead(war.attackers).weariness > GOV[lead(war.attackers).gov].weariness;
      const tiredD = lead(war.defenders).weariness > GOV[lead(war.defenders).gov].weariness;
      if (tiredA || tiredD || this.year - war.start >= P.maxWarYears) {
        const winner =
          tiredA && !tiredD
            ? "defenders"
            : tiredD && !tiredA
              ? "attackers"
              : f.capA >= f.capD
                ? "attackers"
                : "defenders";
        this.endWar(war, winner);
      }
    }
  }

  private endWar(war: War, winner: "attackers" | "defenders"): void {
    war.end = this.year;
    const win = winner === "attackers" ? war.attackers : war.defenders;
    const lose = winner === "attackers" ? war.defenders : war.attackers;
    const W = win[0] !== undefined ? this.polities[win[0]]! : null;
    const L = lose[0] !== undefined ? this.polities[lose[0]]! : null;
    war.outcome = W ? `Victory for the ${W.name}` : "No victor";
    this.refreshWarSets();
    for (const a of [...war.attackers, ...war.defenders]) this.polities[a]!.weariness *= 0.3;
    for (const a of war.attackers)
      for (const d of war.defenders) {
        this.truce.set(key(a, d), this.year + P.truceYears);
        // Peace cools suspicion, but trust has to be rebuilt.
        this.suspicion.set(dkey(a, d), this.suspicionOf(a, d) * 0.6);
        this.suspicion.set(dkey(d, a), this.suspicionOf(d, a) * 0.6);
      }
    // Tribute: the loser's capital pays.
    if (W && L && L.capital >= 0 && W.capital >= 0) {
      const tribute = 0.1 * this.wealth[L.capital]!;
      this.wealth[L.capital]! -= tribute;
      this.wealth[W.capital]! += tribute;
    }
    let extra = "";
    const figures: number[] = [];
    if (W && L) {
      // A victorious avenger forgets; the beaten remember.
      const g = this.grudgeAgainst(W.id, L.id);
      if (g && war.cause.startsWith("to avenge")) {
        this.avenge(W.id, g);
        extra += `; the ${W.name} is avenged`;
      }
      if (war.captured > 0)
        this.grudge(L.id, W.id, "defeat", war.id, 0.2 + 0.05 * Math.min(war.captured, 10));
      if (war.captured >= 3 && W.capital >= 0) {
        const adm = this.newFigure("admiral", W.capital, W.id, 35, 60);
        this.deed(adm, `led the fleets of the ${W.name} to victory in the ${war.name}`);
        war.admiral = adm.id;
        figures.push(adm.id);
        extra += `; Admiral ${adm.name} led the fleets of the victors`;
      }
    }
    this.log(
      "peace",
      `Peace ends the ${war.name} ${duration(this.year - war.start)}. ${war.outcome}; ${plural(war.captured, "habitat")} changed hands${extra}`,
      [],
      [...war.attackers, ...war.defenders],
      true,
      figures,
    );
  }

  // ---------------------------------------------------------------------------------------------
  // Grievance, relief, incidents and epidemics (docs/society-model.md §7).

  /** Add grievance to a habitat; a large new grievance becomes its main cause. */
  private aggrieve(i: number, amount: number, cause: number, ref = NONE): void {
    if (amount <= 0) return;
    if (amount > 0.3 * this.grievance[i]! || this.cause[i] === 0) {
      this.cause[i] = cause;
      this.wrongRef[i] = ref;
      this.wrongYear[i] = this.year;
    }
    this.grievance[i]! += amount;
  }

  private bumpTrust(a: number, b: number, d: number): void {
    if (a === b || a < 0 || b < 0) return;
    this.trust.set(dkey(a, b), clamp01(this.trustOf(a, b) + d));
  }

  private ledger(i: number, code: number, value: number, other: number, extra = 0): void {
    this.incidents.push(this.year, i, code, Math.round(value), other, Math.round(extra));
  }

  /** Per-habitat bonuses of the artifacts they hold: agriculture, industry, culture, restoration. */
  private computeBoosts(): void {
    const B = this.boost;
    B.fill(0);
    for (const a of this.artifacts) {
      const k = Object.keys(ARTIFACT_KINDS).indexOf(a.kind);
      B[a.habitat * 4 + k]! += k === 2 ? 0.12 : k === 3 ? 1.5 : 0.2;
    }
  }

  /**
   * Railgun relief: a habitat that cannot feed itself is supplied by neighbours of its own polity or
   * an allied one within railgun range, which fire cargo containers of food from their surplus. Help
   * across borders earns trust; help from home earns loyalty.
   */
  private railRelief(t0: number, nearPlay: boolean): void {
    this.relief.fill(0);
    const flows: number[] = [];
    const surplus = this.tradeFactor; // reused scratch: tradePass is done with it
    const fed = (i: number) => this.agriculture[i]! / P.foodNeed + Math.min(this.foodImport[i]!, 0.8);
    for (let i = 0; i < this.n; i++)
      surplus[i] = this.polity[i] === NONE ? 0 : Math.max(0, fed(i) - P.reliefKeep) * this.pop[i]!;
    const range = P.railRange * AU;
    const gifts = new Map<number, number>();
    for (let i = 0; i < this.n; i++) {
      const pi = this.polity[i]!;
      if (pi === NONE) continue;
      const need = (1 - fed(i)) * this.pop[i]!;
      // Small colonies grow into their food; only real shortfalls (beyond a tenth) call the railguns.
      if (need < 0.1 * this.pop[i]! || this.pop[i]! < 1000) continue;
      let rem = need;
      for (let s = this.adjStart[i]!; s < this.adjStart[i + 1]! && rem > 0; s++) {
        const k = this.adjLink[s]!;
        const j = this.linkA[k] === i ? this.linkB[k]! : this.linkA[k]!;
        const pj = this.polity[j]!;
        if (surplus[j]! <= 0 || pj === NONE || (pj !== pi && !this.allied(pi, pj))) continue;
        if (this.dist(i, j) > range) continue;
        const give = Math.min(rem, 0.5 * surplus[j]!);
        if (give < 1) continue;
        surplus[j]! -= give;
        rem -= give;
        flows.push(j, i, Math.round(give));
        this.wealth[j]! -= (0.05 * give) / Math.max(this.pop[j]!, 1);
        const fam = this.famineOf[i]!;
        if (fam >= 0) {
          const e = this.episodes[fam]!;
          if (!e.helpers.includes(pj) && e.helpers.length < 12) e.helpers.push(pj);
          if (e.fed.length < 120 && !e.fed.some((x, k) => k % 2 === 0 && x === i && e.fed[k + 1] === j))
            e.fed.push(i, j);
        }
        if (pj !== pi) gifts.set(dkey(pi, pj), (gifts.get(dkey(pi, pj)) ?? 0) + give);
        else this.loyalty[i] = Math.min(1, this.loyalty[i]! + 0.02);
      }
      this.relief[i] = (need - rem) / this.pop[i]!;
    }
    // Gratitude: trust toward the polities that fed us, in proportion to how much of us they fed.
    for (const [k, amount] of gifts) {
      const a = Math.floor(k / 1_000_003);
      const b = k % 1_000_003;
      const share = amount / Math.max(this.polities[a]!.population, 1);
      this.bumpTrust(a, b, Math.min(0.1, 0.02 + 2 * share));
      this.polities[b]!.tally[TALLY.fed]! += amount / 1000;
    }
    this.railFlows = flows;
    if (!nearPlay) return;
    // Container streams of the largest shipments, monthly, for the map.
    const order: number[] = [];
    for (let k = 0; k < flows.length; k += 3) order.push(k);
    order.sort((x, y) => flows[y + 2]! - flows[x + 2]!);
    for (const k of order.slice(0, 120)) {
      const from = flows[k]!;
      const to = flows[k + 1]!;
      const tof = this.dist(from, to) / P.railSpeed + 86_400;
      for (let m = 0; m < 12; m++) {
        const depart = t0 + YEAR + ((m + this.rng.next()) / 12) * YEAR;
        this.traffic.push({
          from,
          to,
          depart,
          arrive: depart + tof,
          kind: "rail",
          polity: this.polity[from]!,
          people: flows[k + 2]!,
        });
      }
    }
  }

  /** The year's accidents and windfalls: flares, collisions, failing hydroponics, baubles, finds, plague. */
  private incidentsStep(): void {
    this.solarFlare();
    this.collisions();
    this.hydroponics();
    this.crackBaubles();
    this.finds();
    this.plague();
  }

  /** Distance from the Sun now (AU). */
  private sunDist(i: number): number {
    const p = this.pos;
    return Math.hypot(p[i * 3]!, p[i * 3 + 1]!, p[i * 3 + 2]!) / AU;
  }

  /** A solar flare: deadlier close to the Sun and for worse-restored hulls; it also burns crops. */
  private solarFlare(): void {
    if (this.rng.next() > P.flareChance) return;
    const m = this.rng.logRange(P.flareMin, P.flareMax);
    const hit: [number, number][] = [];
    let dead = 0;
    for (let i = 0; i < this.n; i++) {
      if (this.polity[i] === NONE) continue;
      const r = Math.max(0.3, this.sunDist(i));
      const frac = Math.min(0.8, (m / (r * r)) * (1.2 - 0.7 * this.integrity[i]!));
      if (frac < 0.01) continue;
      const loss = this.pop[i]! * frac;
      this.pop[i]! -= loss;
      dead += loss;
      this.agriculture[i]! *= 1 - Math.min(0.9, 2 * frac);
      this.integrity[i]! *= 1 - 0.3 * frac;
      if (frac >= 0.03) {
        hit.push([i, frac]);
        this.aggrieve(i, 0.5 * frac, G_FLARE);
      }
    }
    if (hit.length === 0) return;
    hit.sort((a, b) => b[1] - a[1]);
    const worst = hit[0]![1];
    const e: Episode = {
      id: this.episodes.length,
      kind: "flare",
      name:
        worst >= 0.3
          ? `the Burning of ${this.year}`
          : worst >= 0.1
            ? `the Great Flare of ${this.year}`
            : `the flare of ${this.year}`,
      origin: hit[0]![0],
      start: this.year,
      end: this.year,
      habitats: hit.length,
      dead: Math.round(dead),
      helpers: [],
      fed: [],
      cause: null,
      open: [],
      last: this.year,
    };
    this.episodes.push(e);
    for (const [i] of hit) {
      if (this.cause[i] === G_FLARE && this.wrongYear[i] === this.year) this.wrongRef[i] = e.id;
    }
    for (const [i, frac] of hit.slice(0, 400))
      this.ledger(i, I_FLARE, (this.pop[i]! * frac) / (1 - frac), e.id, frac * 1000);
    if (worst >= 0.1)
      this.log(
        "flare",
        `${cap(e.name)} scorches the sunward worlds: ${plural(hit.length, "habitat")} struck, ${fmtCount(dead)} dead`,
        hit.slice(0, 8).map((h) => h[0]),
        [],
        true,
      );
  }

  /**
   * Sunjammer collisions, more likely where traffic is heavy. A foreign ship's polity is blamed: it pays
   * reparations (and keeps some trust) if it is cooperative or values the victim, otherwise suspicion
   * grows. A home ship's accident is blamed on the polity's neglect.
   */
  private collisions(): void {
    let total = 0;
    let count = 0;
    for (let i = 0; i < this.n; i++)
      if (this.polity[i] !== NONE) {
        total += this.tradeSum[i]!;
        count++;
      }
    const mean = total / Math.max(count, 1);
    if (mean <= 0) return;
    for (let i = 0; i < this.n; i++) {
      const vp = this.polity[i]!;
      if (vp === NONE) continue;
      const chance = Math.min(0.02, (P.collisionChance * this.tradeSum[i]!) / mean);
      if (this.rng.next() > chance) continue;
      // The culprit sails from a trading partner, chosen by traffic.
      let pick = this.rng.next() * this.tradeSum[i]!;
      let from = NONE;
      for (let s = this.adjStart[i]!; s < this.adjStart[i + 1]!; s++) {
        const k = this.adjLink[s]!;
        pick -= this.linkVolume[k]!;
        if (pick <= 0) {
          from = this.linkA[k] === i ? this.linkB[k]! : this.linkA[k]!;
          break;
        }
      }
      const cp = from >= 0 ? this.polity[from]! : NONE;
      const sev = this.rng.next() ** 2;
      const share = 0.005 + 0.1 * sev;
      const loss = this.pop[i]! * share;
      this.pop[i]! -= loss;
      this.integrity[i]! *= 1 - (0.03 + 0.2 * sev);
      let pays = false;
      if (cp >= 0 && cp !== vp) {
        const C = this.polities[cp]!;
        this.bumpSuspicion(vp, cp, 0.05 + 0.2 * sev);
        pays = GOV[C.gov].coop > 0.6 || this.trustOf(cp, vp) > 0.5;
        if (pays && C.capital >= 0) {
          const amount = Math.min(0.5, 0.2 * this.wealth[C.capital]!) * (0.3 + sev);
          this.wealth[C.capital]! -= amount;
          this.wealth[i]! += amount;
          this.bumpTrust(vp, cp, 0.03);
        } else {
          this.bumpSuspicion(vp, cp, 0.05);
          this.grudge(vp, cp, "ramming", i, 0.25 + 0.5 * sev);
        }
        if (sev > 0.4) {
          const ship = shipNameOf(this.year, i);
          const captain = this.newFigure("captain", from, cp, 28, 60);
          this.deed(captain, `rammed ${this.name(i)} aboard the sunjammer ${ship}`);
          this.log(
            "collision",
            `The sunjammer ${ship} of the ${C.name}, Captain ${captain.name}, rams ${this.name(i)}: ${fmtCount(loss)} dead; the ${C.name} ${pays ? "pays reparations" : "refuses blame"}`,
            [i],
            [vp, cp],
            true,
            [captain.id],
            share,
          );
          continue;
        }
      } else this.aggrieve(i, 0.2 + 0.4 * sev, G_NEGLECT);
      this.ledger(i, I_COLLISION, loss, cp, Math.round(share * 1000) * 2 + (pays ? 1 : 0));
    }
  }

  /** Hydroponic collapse: blight or failed lamps; worse-run habitats are more fragile. */
  private hydroponics(): void {
    for (let i = 0; i < this.n; i++) {
      if (this.polity[i] === NONE || this.agriculture[i]! < 0.15) continue;
      if (this.rng.next() > P.hydroChance * (1.3 - this.culture[i]!)) continue;
      this.agriculture[i]! *= 0.15 + 0.3 * this.rng.next();
      this.blight[i] = this.year;
      this.ledger(i, I_HYDRO, 0, NONE);
      if (this.pop[i]! > 3e6)
        this.log(
          "famine",
          `The hydroponic gardens of ${this.name(i)} fail; ${fmtCount(this.pop[i]!)} people face hunger`,
          [i],
          [this.polity[i]!],
          true,
        );
    }
  }

  /**
   * Cracking a bauble: a skilled neighbour opens a sealed bauble and carries off exotic matter and
   * sometimes Occupation equipment. Allies rejoice; rivals in contact grow wary of the windfall.
   */
  private crackBaubles(): void {
    for (const b of this.baubles) {
      if (this.opened[b]! >= 0) continue;
      let best = NONE;
      let skill = 0;
      for (const j of this.neighbours(b)) {
        if (this.polity[j] === NONE) continue;
        const sk = this.culture[j]! * this.industry[j]!;
        if (sk > skill) {
          skill = sk;
          best = j;
        }
      }
      if (best < 0 || this.rng.next() > P.crackChance * skill) continue;
      this.opened[b] = this.year;
      const pol = this.polity[best]!;
      this.exotic[best]! += 1;
      this.wealth[best]! += 3;
      this.culture[best] = Math.min(1, this.culture[best]! + 0.05);
      const breaker = this.newFigure("breaker", best, pol, 30, 60);
      const art = this.rng.next() < 0.5 ? this.newArtifact(best, b, breaker.id) : null;
      this.deed(breaker, `cracked the bauble ${this.name(b)}${art ? ` and brought out ${art.name}` : ""}`);
      for (const j of this.neighbours(best)) {
        const q = this.polity[j]!;
        if (q === NONE || q === pol) continue;
        if (this.allied(q, pol)) this.bumpTrust(q, pol, 0.03);
        else this.bumpSuspicion(q, pol, 0.04);
      }
      this.log(
        "bauble",
        `Crackers of ${this.name(best)} under ${breaker.name} open the bauble ${this.name(b)}${art ? ` and bring out ${art.name}, a ${ARTIFACT_KINDS[art.kind].label}` : ": a haul of exotic matter and alien bones"}`,
        [best, b],
        [pol],
        true,
        [breaker.id],
      );
    }
  }

  /** Occupation equipment found while restoring a habitat's dead sections. */
  private finds(): void {
    for (let i = 0; i < this.n; i++) {
      if (this.polity[i] === NONE) continue;
      if (this.rng.next() > P.findChance * (1 - this.integrity[i]!) * (0.3 + this.industry[i]!)) continue;
      const restorer = this.newFigure("restorer", i, this.polity[i]!, 30, 65);
      const art = this.newArtifact(i, i, restorer.id);
      this.deed(restorer, `found ${art.name} in the dead sections of ${this.name(i)}`);
      this.exotic[i]! += 0.3;
      this.log(
        "artifact",
        `The restorer ${restorer.name} finds ${art.name}, a ${ARTIFACT_KINDS[art.kind].label} of an earlier Occupation, in the dead sections of ${this.name(i)}`,
        [i],
        [this.polity[i]!],
        true,
        [restorer.id],
      );
    }
  }

  private newArtifact(at: number, origin: number, finder: number): Artifact {
    const kinds = Object.keys(ARTIFACT_KINDS) as ArtifactKind[];
    const kind = kinds[Math.floor(this.rng.next() * kinds.length)]!;
    const nouns = ARTIFACT_NOUNS[kind];
    let name = "";
    for (let k = 0; k < 5 && (name === "" || this.artifacts.some((a) => a.name === name)); k++)
      name = `the ${ARTIFACT_ADJ[Math.floor(this.rng.next() * ARTIFACT_ADJ.length)]} ${nouns[Math.floor(this.rng.next() * nouns.length)]}`;
    if (this.artifacts.some((a) => a.name === name)) name += ` of ${this.name(at).split(" ")[0]}`;
    const a: Artifact = {
      id: this.artifacts.length,
      name,
      kind,
      habitat: at,
      found: this.year,
      origin,
      owners: [[this.year, this.polity[at]!]],
      finder,
    };
    this.artifacts.push(a);
    return a;
  }

  /** Keep each artifact's list of owners current (habitats change hands). */
  private trackArtifacts(): void {
    for (const a of this.artifacts) {
      const p = this.polity[a.habitat]!;
      if (p !== a.owners[a.owners.length - 1]![1]) a.owners.push([this.year, p]);
    }
  }

  /**
   * Epidemics. An outbreak starts at a busy, crowded port and rides the sunjammer routes: each year a
   * sick habitat infects partners with a chance that grows with the traffic between them (the contact
   * network's trade volume, i.e. the merchant flights), less if they are immune or at war. A habitat is
   * sick for three years, then immune for a while. Polities blame those whose ships brought it.
   */
  private plague(): void {
    const sickList: number[] = [];
    for (let i = 0; i < this.n; i++) {
      if (this.immunity[i]! > 0) this.immunity[i]! *= 1 - P.immunityDecay;
      if (this.sick[i]! > 0) sickList.push(i);
    }
    // Outbreak.
    if (this.rng.next() < P.plagueChance) {
      let origin = NONE;
      let score = 0;
      for (let s = 0; s < 40; s++) {
        const i = Math.floor(this.rng.next() * this.n);
        if (this.polity[i] === NONE || this.sick[i]! > 0) continue;
        const sc = this.pop[i]! * (1 + this.tradeSum[i]!) * (1 - this.immunity[i]!);
        if (sc > score) {
          score = sc;
          origin = i;
        }
      }
      if (origin >= 0) {
        const e: Epidemic = {
          id: this.epidemics.length,
          name: this.plagueName(),
          origin,
          start: this.year,
          end: null,
          lethality: this.rng.range(0.02, 0.15),
          infectivity: this.rng.range(0.6, 1.6),
          habitats: 0,
          deaths: 0,
        };
        this.epidemics.push(e);
        this.infect(origin, e.id, NONE);
        this.log(
          "plague",
          `The ${e.name} breaks out on ${this.name(origin)}`,
          [origin],
          [this.polity[origin]!],
          true,
        );
      }
    }
    // Spread along the routes, by last year's sick.
    let vSum = 0;
    let vN = 0;
    for (let k = 0; k < this.linkVolume.length; k++)
      if (this.linkVolume[k]! > 0) {
        vSum += this.linkVolume[k]!;
        vN++;
      }
    const vRef = vSum / Math.max(vN, 1);
    const blamed = new Set<number>();
    for (const i of sickList) {
      const e = this.epidemics[this.strain[i]!]!;
      const prev = this.sick[i]!;
      for (let s = this.adjStart[i]!; s < this.adjStart[i + 1]!; s++) {
        const k = this.adjLink[s]!;
        const j = this.linkA[k] === i ? this.linkB[k]! : this.linkA[k]!;
        // Survivors of this epidemic do not catch it again.
        if (this.polity[j] === NONE || this.sick[j]! > 0 || this.strain[j] === e.id) continue;
        const v = this.linkVolume[k]! / Math.max(vRef, 1e-12);
        const p = 1 - Math.exp(-P.plagueSpread * e.infectivity * prev * v);
        if (this.rng.next() > p * (1 - this.immunity[j]!)) continue;
        this.infect(j, e.id, i);
        const pi = this.polity[i]!;
        const pj = this.polity[j]!;
        if (pi !== NONE && pi !== pj && !blamed.has(dkey(pj, pi))) {
          blamed.add(dkey(pj, pi));
          this.bumpSuspicion(pj, pi, 0.04);
          this.grudge(pj, pi, "plague", e.id, 0.1);
        }
      }
    }
    // Course of the disease: three years of sickness, deaths, then immunity.
    for (const i of sickList) {
      const e = this.epidemics[this.strain[i]!]!;
      const frac = this.sick[i]! * e.lethality * (1.3 - this.culture[i]!);
      const deaths = this.pop[i]! * frac;
      this.pop[i]! -= deaths;
      e.deaths += deaths;
      // Running toll of the habitat's own line in the ledger (‰ of its people).
      const row = this.plagueRow[i]!;
      if (row >= 0 && row + 5 < this.incidents.length) this.incidents[row + 5]! += Math.round(frac * 1000);
      this.aggrieve(i, Math.min(0.6, (8 * deaths) / Math.max(this.pop[i]!, 1)), G_PLAGUE, e.id);
      const y = ++this.sickYears[i]!;
      if (y >= 3) {
        this.sick[i] = 0;
        this.sickYears[i] = 0;
        this.immunity[i] = 0.9;
      } else this.sick[i] = y === 1 ? 0.5 : 0.2;
    }
    for (const e of this.epidemics) {
      if (e.end !== null) continue;
      e.infectivity *= 1 - P.plagueAttenuation;
      if (e.start === this.year) continue;
      let any = false;
      for (let i = 0; i < this.n && !any; i++) any = this.sick[i]! > 0 && this.strain[i] === e.id;
      if (any) continue;
      e.end = this.year;
      // A physician on the most learned habitat it struck is honoured for the cure.
      let doc: Figure | null = null;
      if (e.habitats >= 5) {
        let best = NONE;
        for (let i = 0; i < this.n; i++)
          if (
            this.strain[i] === e.id &&
            this.polity[i] !== NONE &&
            (best < 0 || this.culture[i]! > this.culture[best]!)
          )
            best = i;
        if (best >= 0) {
          doc = this.newFigure("physician", best, this.polity[best]!, 35, 65);
          this.deed(doc, `was honoured for the cure of the ${e.name}`);
        }
      }
      this.log(
        "plague",
        `The ${e.name} burns out ${duration(this.year - e.start)}: ${plural(e.habitats, "habitat")} struck, ${fmtCount(e.deaths)} dead${doc ? `; Doctor ${doc.name} of ${this.name(doc.home)} is honoured for the cure` : ""}`,
        [e.origin],
        [],
        true,
        doc ? [doc.id] : [],
      );
    }
  }

  private infect(i: number, epidemic: number, from: number): void {
    this.sick[i] = 0.3;
    this.sickYears[i] = 0;
    this.strain[i] = epidemic;
    this.epidemics[epidemic]!.habitats++;
    this.plagueRow[i] = this.incidents.length;
    this.ledger(i, I_PLAGUE, epidemic, from);
  }

  /**
   * A merchant ship arriving from a sick port may carry the disease (called by the fleet during play).
   * Returns whether the habitat caught it.
   */
  shipArrives(to: number, epidemic: number, from: number, flag: number, roll: number): boolean {
    const e = this.epidemics[epidemic];
    if (
      !e ||
      e.end !== null ||
      this.polity[to] === NONE ||
      this.sick[to]! > 0 ||
      this.strain[to] === epidemic
    )
      return false;
    if (roll > 0.5 * e.infectivity * (1 - this.immunity[to]!)) return false;
    this.infect(to, epidemic, from);
    const host = this.polity[to]!;
    if (flag >= 0 && flag !== host) this.bumpSuspicion(host, flag, 0.03);
    this.version++;
    return true;
  }

  private plagueName(): string {
    for (let k = 0; k < 8; k++) {
      const name = `${PLAGUE_ADJ[Math.floor(this.rng.next() * PLAGUE_ADJ.length)]} ${PLAGUE_NOUN[Math.floor(this.rng.next() * PLAGUE_NOUN.length)]}`;
      const n = this.epidemics.filter((e) => e.name.endsWith(name)).length;
      if (n === 0) return name;
      if (k === 7) return `${["", "Second ", "Third ", "Fourth "][n] ?? `${n + 1}th `}${name}`;
    }
    return "Fever";
  }

  // ---------------------------------------------------------------------------------------------
  // Factions (docs/society-model.md §6).

  /**
   * Factions grow from grievance. An aggrieved or disloyal habitat may found one; it recruits the
   * aggrieved and disloyal of its polity within one sunjammer flight of its seat (only they can meet
   * and act together), and drops members that drift beyond. A government may buy peace (concessions)
   * or crack down. A faction whose members have lost their loyalty may rise and secede as a new
   * polity; a small one only riots; one whose grievances are met dissolves. A rival polity that deeply
   * distrusts the faction's government may secretly back it.
   */
  private factionStep(): void {
    for (const f of this.factions) {
      if (f.end !== null) continue;
      const parent = this.polities[f.polity]!;
      if (parent.extinct !== null || this.polity[f.seat] !== f.polity || parent.capital === f.seat) {
        this.endFaction(f, "dissolved as its seat changed hands");
        continue;
      }
      // Members out of reach, no longer of the polity or reconciled leave; new ones join.
      f.members = f.members.filter((h) => {
        const ok =
          this.polity[h] === f.polity &&
          parent.capital !== h &&
          (h === f.seat || this.loyalty[h]! < 0.75 || this.grievance[h]! > 0.1) &&
          this.voyageYears(f.seat, h) <= P.flightYears;
        if (!ok) this.faction[h] = NONE;
        return ok;
      });
      this.recruit(f);
      // A faction of real weight finds a leader.
      if (f.leader < 0 && f.peak >= P.secessionMinRegion) {
        const lead = this.newFigure("agitator", f.seat, f.polity, 25, 55);
        f.leader = lead.id;
        this.deed(lead, `led the ${f.name} on ${this.name(f.seat)}`);
      }
      let G = 0;
      let L = 0;
      for (const h of f.members) {
        G += this.grievance[h]!;
        L += this.loyalty[h]!;
      }
      G /= f.members.length;
      L /= f.members.length;
      // The government answers: concessions or a crackdown.
      const g = GOV[parent.gov];
      if (f.members.length >= 3 && this.rng.next() < 0.3) {
        if (g.coop >= 0.55 && parent.capital >= 0 && this.wealth[parent.capital]! > 0.5) {
          this.wealth[parent.capital]! -= 0.1;
          for (const h of f.members) this.grievance[h]! *= 0.8;
        } else if (g.aggression >= 0.5) {
          for (const h of f.members) {
            this.grievance[h]! *= 0.85;
            this.loyalty[h] = Math.max(0, this.loyalty[h]! - 0.04);
          }
        }
      }
      if (G < 0.06 && L > 0.6) {
        this.endFaction(f, "reconciled");
        continue;
      }
      if (f.members.length < 2) {
        this.endFaction(f, "dwindled away");
        continue;
      }
      if (L < P.revoltLoyalty && this.rng.next() < P.revoltChance) {
        if (f.members.length >= P.secessionMinRegion) {
          this.secede(f);
          continue;
        }
        // Too few to stand alone: riot, and vent.
        let dead = 0;
        for (const h of f.members) {
          const loss = this.pop[h]! * 0.01;
          this.pop[h]! -= loss;
          dead += loss;
          this.integrity[h]! *= 0.99;
          this.loyalty[h] = Math.min(1, this.loyalty[h]! + 0.1);
        }
        this.ledger(f.seat, I_RIOT, dead, f.id);
      }
    }
    // Founding.
    for (let i = 0; i < this.n; i++) {
      const pol = this.polity[i]!;
      if (pol === NONE || this.faction[i] !== NONE) continue;
      const parent = this.polities[pol]!;
      if (parent.capital === i || parent.members < 3) continue;
      const aggrieved = this.grievance[i]! >= P.factionGrievance;
      if (!aggrieved && this.loyalty[i]! >= P.factionLoyalty) continue;
      // Events breed factions; mere remoteness does so slowly.
      if (this.rng.next() > P.factionChance * (aggrieved ? 1 : P.remoteFactionShare)) continue;
      const f = this.foundFaction(i, aggrieved && this.cause[i]! > 0 ? this.cause[i]! : G_DISTANCE, NONE);
      if (f && f.members.length >= 2 * P.secessionMinRegion)
        this.log(
          "faction",
          `The ${f.name} rises on ${this.name(i)} against the ${parent.name} over ${this.wrongText(...f.wrong)}, ${plural(f.members.length, "habitat")} strong`,
          [i],
          [pol],
          true,
          f.leader >= 0 ? [f.leader] : [],
        );
    }
  }

  /**
   * Found a faction on habitat i: it recruits within one flight of its seat, and is only a faction if
   * enough habitats join. A hostile neighbour may secretly back it.
   */
  private foundFaction(i: number, cause: number, leader: number): Faction | null {
    const pol = this.polity[i]!;
    const causeName: Grievance = GRIEVANCES[cause]!;
    const own = this.cause[i] === cause;
    const claim = cause === G_SUCCESSION && leader >= 0 ? familyOf(this.figures[leader]!.name) : null;
    const f: Faction = {
      id: this.nextFaction,
      name: claim
        ? `${claim} ${["Partisans", "Claim", "Cause"][Math.floor(this.rng.next() * 3)]}`
        : factionName(this.name(i), causeName, this.rng.next()),
      polity: pol,
      seat: i,
      cause: causeName,
      members: [i],
      founded: this.year,
      end: null,
      outcome: null,
      peak: 1,
      sponsor: NONE,
      leader,
      wrong: [cause, own ? this.wrongRef[i]! : NONE, own ? this.wrongYear[i]! : this.year],
    };
    this.faction[i] = f.id;
    this.recruit(f);
    // A lone malcontent is no faction: enough like-minded habitats must be within one flight.
    if (f.members.length < P.factionMin) {
      for (const h of f.members) this.faction[h] = NONE;
      return null;
    }
    this.nextFaction++;
    this.factions.push(f);
    // A hostile neighbour may back it.
    for (const j of this.neighbours(i)) {
      const q = this.polity[j]!;
      if (q === NONE || q === pol || this.relation(q, pol) > -0.3) continue;
      if (this.rng.next() < 0.3) f.sponsor = q;
      break;
    }
    if (leader >= 0) this.deed(this.figures[leader]!, `raised the ${f.name} on ${this.name(i)}`);
    return f;
  }

  /** Spatial hash of settled habitats at this year's positions (for reach queries). */
  private cells = new Map<number, number[]>();
  private cellsYear = -1;

  private buildCells(): void {
    if (this.cellsYear === this.year) return;
    this.cellsYear = this.year;
    this.cells = new Map();
    for (let i = 0; i < this.n; i++) {
      if (this.polity[i] === NONE) continue;
      const k = this.cellOf(i, 0, 0, 0);
      const list = this.cells.get(k);
      if (list) list.push(i);
      else this.cells.set(k, [i]);
    }
  }

  private cellOf(i: number, dx: number, dy: number, dz: number): number {
    const c = (v: number) => Math.floor(v / (CELL_AU * AU)) + 512;
    const p = this.pos;
    return ((c(p[i * 3]!) + dx) * 1024 + c(p[i * 3 + 1]!) + dy) * 1024 + c(p[i * 3 + 2]!) + dz;
  }

  /**
   * Recruit the aggrieved and disloyal of the faction's polity within one sunjammer flight of its seat
   * (searched in space, not along the contact network: a polity's worlds are interleaved with others').
   */
  private recruit(f: Faction): void {
    const cap = this.polities[f.polity]!.capital;
    // Farthest a flight reaches with the seat's sails: d = a·τ²/4 (see reachable).
    const found = this.reachable(f.seat, f.polity).filter(
      (j) =>
        this.faction[j] === NONE &&
        j !== cap &&
        (this.grievance[j]! >= P.factionJoin || this.loyalty[j]! < P.factionJoinLoyalty),
    );
    for (const j of found) {
      if (f.members.length >= P.factionMax) break;
      this.faction[j] = f.id;
      f.members.push(j);
    }
    f.peak = Math.max(f.peak, f.members.length);
  }

  private endFaction(f: Faction, outcome: string): void {
    f.end = this.year;
    f.outcome = outcome;
    if (f.leader >= 0 && !outcome.startsWith("seceded")) {
      const end =
        outcome === "dwindled away"
          ? "dwindle away"
          : outcome === "reconciled"
            ? "reconciled with its government"
            : "dissolve as its seat changed hands";
      this.deed(this.figures[f.leader]!, `saw the ${f.name} ${end}`);
    }
    for (const h of f.members) if (this.faction[h] === f.id) this.faction[h] = NONE;
    f.members = [];
  }

  /** A faction rises and its habitats stand as a new polity. */
  private secede(f: Faction): void {
    const parent = this.polities[f.polity]!;
    const i = f.seat;
    const joined = f.members.slice();
    const gov =
      this.rng.next() < 0.7 ? parent.gov : GOVERNMENTS[Math.floor(this.rng.next() * GOVERNMENTS.length)]!;
    // The faction's leader (or a claimant) is proclaimed head of the new state.
    const leader = f.leader >= 0 && this.figures[f.leader]!.died === null ? this.figures[f.leader]! : null;
    const np = this.newPolity(i, gov, this.mutateIdeology(parent.ideology, 0.5), parent.id, leader);
    const head = this.figures[np.head]!;
    for (const h of joined) {
      this.setPolity(h, np.id);
      this.loyalty[h] = h === i ? 1 : 0.8;
      this.grievance[h]! *= 0.3;
    }
    this.endFaction(f, `seceded as the ${np.name}`);
    this.setRegard(parent.id, np.id, 0.1, 0.5 + 0.4 * GOV[parent.gov].aggression);
    this.setRegard(np.id, parent.id, 0.1, 0.55);
    const sponsor =
      f.sponsor >= 0 && this.polities[f.sponsor]!.extinct === null ? this.polities[f.sponsor]! : null;
    let backed = "";
    if (sponsor) {
      // The backer's hand is revealed: gratitude from the new state, outrage from the old.
      this.setRegard(np.id, sponsor.id, 0.75, 0.1);
      this.setRegard(sponsor.id, np.id, 0.7, 0.15);
      this.bumpSuspicion(parent.id, sponsor.id, 0.25);
      this.grudge(parent.id, sponsor.id, "plot", f.id, 0.6);
      sponsor.infamy += 0.05;
      if (!this.atWar(np.id, sponsor.id)) this.setAlliance(np.id, sponsor.id, true);
      backed = `, backed by the ${sponsor.name}`;
    }
    this.grudge(parent.id, np.id, "rebellion", i, 0.5);
    this.log(
      "secession",
      `The ${f.name} rises over ${this.wrongText(...f.wrong)}: ${this.name(i)} breaks away from the ${parent.name} with ${plural(joined.length - 1, "more habitat")} as the ${np.name}${backed}, and ${head.name} is proclaimed ${HEAD_TITLE[np.gov]}`,
      joined,
      sponsor ? [np.id, parent.id, sponsor.id] : [np.id, parent.id],
      true,
      [head.id],
    );
    const busy = (this.warSide.get(parent.id)?.length ?? 0) >= P.maxOpenWars;
    if (!busy && GOV[parent.gov].aggression > 0.45 && this.rng.next() < 0.5) {
      this.aggregate();
      this.declareWar(parent.id, np.id, `to bring the rebels of ${this.name(i)} back to obedience`);
    }
  }

  /**
   * Union and federation: a polity joins a larger ally when they trust each other, suspect little and
   * their worlds are within easy reach of each other (many strong links), so large cohesive states can
   * grow peacefully as well as by conquest.
   */
  private unions(contacts: Map<number, Contact>): void {
    for (const c of contacts.values()) {
      const A = this.polities[c.a]!;
      const B = this.polities[c.b]!;
      if (A.extinct !== null || B.extinct !== null) continue;
      if (this.atWarPolities.has(A.id) || this.atWarPolities.has(B.id)) continue;
      const [small, big] = A.members <= B.members ? [A, B] : [B, A];
      if (big.members < P.unionSizeRatio * small.members) continue;
      // Tiny states seek shelter with a friendly neighbour; larger ones federate only with allies.
      const tiny = small.members <= P.unionTinyMembers;
      if (!tiny && !this.allied(A.id, B.id)) continue;
      const trust = Math.min(this.trustOf(small.id, big.id), this.trustOf(big.id, small.id));
      const susp = Math.max(this.suspicionOf(small.id, big.id), this.suspicionOf(big.id, small.id));
      if (trust < P.unionTrust - (tiny ? 0.3 : 0) || susp > P.unionSuspicion + (tiny ? 0.25 : 0)) continue;
      // Reachability: strong links between them relative to the smaller polity's size.
      const reach = Math.min(1, c.links / Math.max(2, Math.sqrt(small.members)));
      if (reach < 0.5 || this.rng.next() > (tiny ? P.unionTinyChance : P.unionChance) * reach) continue;
      for (let i = 0; i < this.n; i++) {
        if (this.polity[i] !== small.id) continue;
        this.setPolity(i, big.id);
        this.loyalty[i] = 0.75;
      }
      const fed = small.members > 6;
      this.log(
        fed ? "federation" : "union",
        fed
          ? `The ${small.name} federates with the ${big.name}, bringing ${plural(small.members, "habitat")}`
          : `The ${small.name} joins the ${big.name} in union`,
        small.capital >= 0 ? [small.capital] : [],
        [small.id, big.id],
        true,
      );
      small.members = 0;
    }
  }

  private catastrophes(): void {
    for (let i = 0; i < this.n; i++) {
      if (this.polity[i] === NONE || this.rng.next() > P.catastropheChance) continue;
      const kind = this.world.habitats[i]!.type;
      const what =
        kind === "swallower"
          ? "the swallower's hole grows restless"
          : kind === "cylinder"
            ? "a spin bearing fails"
            : "the air plant fails";
      const frac = 0.3 + 0.7 * this.rng.next();
      this.pop[i]! *= 1 - frac;
      this.integrity[i]! *= 1 - 0.8 * frac;
      const pol = this.polities[this.polity[i]!]!;
      if (this.pop[i]! < 100) {
        this.pop[i] = 0;
        this.setPolity(i, NONE);
        this.lost[i] = 1;
        this.log("catastrophe", `${this.name(i)} is lost: ${what}`, [i], [pol.id], true);
      } else {
        this.log(
          "catastrophe",
          `Disaster on ${this.name(i)}: ${what}, ${Math.round(frac * 100)} % die`,
          [i],
          [pol.id],
          true,
          [],
          frac,
        );
      }
    }
  }

  /** Yearly timeline records. */
  private record(): void {
    this.recordDecade();
    let pop = 0;
    let settled = 0;
    for (let i = 0; i < this.n; i++) {
      if (this.polity[i] === NONE) continue;
      settled++;
      pop += this.pop[i]!;
    }
    let sick = 0;
    for (let i = 0; i < this.n; i++) if (this.sick[i]! > 0) sick++;
    let largest = 0;
    let living = 0;
    for (const p of this.polities) {
      if (p.extinct !== null) continue;
      living++;
      largest = Math.max(largest, p.members);
      // Timeline rows: every year for real states, every tenth year for the smallest.
      if (p.members >= 10 || this.year % 10 === 0)
        this.politySeries.push(this.year, p.id, p.members, Math.round(p.population / 1000));
    }
    this.stats.push({
      year: this.year,
      population: pop,
      settled,
      polities: living,
      wars: this.activeWars().length,
      largest,
      sick,
      factions: this.livingFactions().length,
    });
  }

  // ---------------------------------------------------------------------------------------------
  // Legends: notable people, succession, remembered wrongs, famines and records
  // (docs/society-model.md §14; docs/dwarf-fortress-analysis.md, suggestions A and B).

  private newFigure(
    role: FigureRole,
    home: number,
    polity: number,
    minAge: number,
    maxAge: number,
    family?: string,
  ): Figure {
    const born = this.year - Math.round(this.rng.range(minAge, maxAge));
    let span = born + Math.round(this.rng.range(58, 98));
    if (span <= this.year) span = this.year + 1 + Math.floor(this.rng.next() * 12);
    const f: Figure = {
      id: this.figures.length,
      name: personName(this.rng, family),
      epithet: null,
      role,
      born,
      died: null,
      fate: null,
      span,
      home,
      polity,
      office: null,
      kin: NONE,
      mark: null,
      deeds: [],
    };
    this.figures.push(f);
    this.livingFigures.push(f.id);
    return f;
  }

  private deed(f: Figure, text: string): void {
    if (f.deeds.length < 8) f.deeds.push([this.year, text]);
  }

  /** A figure as the chronicle names them: "Director Ysolde Marrow the Conqueror". */
  styleOf(id: number): string {
    const f = this.figures[id]!;
    const head = f.office && f.office[2] === null ? this.polities[f.office[0]]! : null;
    const title = head
      ? `${HEAD_TITLE[head.gov]} `
      : f.role === "captain"
        ? "Captain "
        : f.role === "admiral"
          ? "Admiral "
          : f.role === "physician"
            ? "Doctor "
            : "";
    return `${title}${f.name}${f.epithet ? ` ${f.epithet}` : ""}`;
  }

  /** Notable people who were born or lived on a habitat. */
  figuresAt(i: number): Figure[] {
    return this.figures.filter((f) => f.home === i);
  }

  /** Make a figure head of a polity. */
  private install(p: Polity, f: Figure, kin: number): void {
    f.office = [p.id, this.year, null];
    f.role = "head";
    f.polity = p.id;
    if (kin >= 0) f.kin = kin;
    f.mark = [
      Math.max(1, p.members),
      p.tally[TALLY.taken]!,
      p.tally[TALLY.lost]!,
      p.tally[TALLY.warsStarted]!,
    ];
    p.head = f.id;
    p.rulers.push(f.id);
    this.deed(f, `became ${HEAD_TITLE[p.gov]} of the ${p.name}`);
  }

  /** A head leaves office; the term earns an epithet if it was remarkable. */
  private leaveOffice(f: Figure, natural: boolean): void {
    if (!f.office || f.office[2] !== null) return;
    const p = this.polities[f.office[0]]!;
    f.office[2] = this.year;
    if (p.head === f.id) p.head = NONE;
    const m = f.mark!;
    f.mark = null;
    const years = this.year - f.office[1];
    const taken = p.tally[TALLY.taken]! - m[1]!;
    const lost = p.tally[TALLY.lost]! - m[2]!;
    const wars = p.tally[TALLY.warsStarted]! - m[3]!;
    f.epithet ??=
      taken >= 8 && taken > 2 * lost
        ? "the Conqueror"
        : lost >= 8 && lost > 2 * taken
          ? "the Unlucky"
          : wars >= 5
            ? "the Warlike"
            : p.members >= 2 * m[0]! && p.members >= 20
              ? "the Great"
              : years >= 45
                ? "the Long-Reigning"
                : years <= 1 && !natural
                  ? "the Brief"
                  : null;
  }

  /** A figure dies; a head of state is succeeded. */
  private die(f: Figure, fate: string, now: string): void {
    if (f.died !== null) return;
    f.died = this.year;
    f.fate = fate;
    const p = f.office && f.office[2] === null ? this.polities[f.office[0]]! : null;
    if (!p) return;
    this.leaveOffice(f, fate === "died of age");
    if (p.extinct === null) this.succession(p, f, now);
  }

  /** Deaths of age (and the successions they bring). */
  private figuresStep(): void {
    const list = this.livingFigures;
    this.livingFigures = [];
    for (const id of list) {
      const f = this.figures[id]!;
      if (f.died !== null) continue;
      if (f.span > this.year) this.livingFigures.push(id);
      else this.die(f, "died of age", "dies");
    }
  }

  private succession(p: Polity, late: Figure, now: string): void {
    const cap = p.capital >= 0 && this.polity[p.capital] === p.id ? p.capital : late.home;
    const hered = HEREDITARY[p.gov];
    const heir = this.newFigure("head", cap, p.id, 25, 55, hered ? familyOf(late.name) : undefined);
    this.install(p, heir, late.id);
    const title = HEAD_TITLE[p.gov];
    const lateName = `${title} ${late.name}${late.epithet ? ` ${late.epithet}` : ""}`;
    // A weak claim in a weary or restless state: a rival far from the capital may contest the office.
    const contested =
      p.members >= P.crisisMinMembers &&
      this.rng.next() < P.crisisChance * (1 + p.weariness) * (hered ? 1.3 : 0.8) &&
      this.contest(p, late, heir, lateName, now);
    if (contested || p.members < P.successionLogMembers) return;
    this.log(
      "succession",
      `${lateName} of the ${p.name} ${now}; ${heir.name}${hered ? ", of the same house," : ""} succeeds`,
      cap >= 0 ? [cap] : [],
      [p.id],
      p.members >= 4 * P.successionLogMembers,
      [late.id, heir.id],
    );
  }

  /**
   * A succession crisis: a claimant in the most restless habitat of the polity contests the office.
   * The claim stirs the restless within one flight of the claimant, who raise a faction (§6).
   */
  private contest(p: Polity, late: Figure, heir: Figure, lateName: string, now: string): boolean {
    let seat = NONE;
    let best = 0;
    for (let i = 0; i < this.n; i++) {
      if (this.polity[i] !== p.id || i === p.capital || this.faction[i] !== NONE) continue;
      const sc = (1.05 - this.loyalty[i]!) * Math.sqrt(this.pop[i]!) * (0.5 + this.rng.next());
      if (sc > best) {
        best = sc;
        seat = i;
      }
    }
    if (seat < 0) return false;
    const kin = HEREDITARY[p.gov] && this.rng.next() < 0.6;
    const claimant = this.newFigure("claimant", seat, p.id, 25, 60, kin ? familyOf(late.name) : undefined);
    claimant.kin = late.id;
    for (const j of this.reachable(seat, p.id))
      this.aggrieve(j, P.crisisGrievance * (1.2 - this.loyalty[j]!), G_SUCCESSION, claimant.id);
    const f = this.foundFaction(seat, G_SUCCESSION, claimant.id);
    const title = HEAD_TITLE[p.gov];
    if (!f) {
      this.deed(claimant, `claimed the office of ${title} of the ${p.name}, and found no following`);
      return false;
    }
    this.log(
      "succession",
      `${lateName} of the ${p.name} ${now}; ${heir.name} succeeds, but ${claimant.name}${kin ? ", of the same house," : ""} claims the office on ${this.name(seat)} and raises the ${f.name}`,
      [seat],
      [p.id],
      true,
      [late.id, heir.id, claimant.id],
    );
    return true;
  }

  /** Habitats of a polity within one sunjammer flight of a seat (sorted). */
  private reachable(seat: number, polity: number): number[] {
    this.buildCells();
    const accel = (0.5 + 1.5 * this.culture[seat]!) * 1e-3;
    const reach = (accel * (P.flightYears * YEAR) ** 2) / 4;
    const r = Math.ceil(reach / (CELL_AU * AU));
    const found: number[] = [];
    for (let dx = -r; dx <= r; dx++)
      for (let dy = -r; dy <= r; dy++)
        for (let dz = -r; dz <= r; dz++) {
          const list = this.cells.get(this.cellOf(seat, dx, dy, dz));
          if (!list) continue;
          for (const j of list)
            if (j !== seat && this.polity[j] === polity && this.voyageYears(seat, j) <= P.flightYears)
              found.push(j);
        }
    return found.sort((x, y) => x - y);
  }

  /** Remember a wrong done to polity a by another. */
  private grudge(a: number, against: number, kind: WrongKind, ref: number, weight: number): void {
    if (a === against || a < 0 || against < 0) return;
    let list = this.grudges.get(a);
    if (!list) this.grudges.set(a, (list = []));
    const same = list.find((g) => g.against === against && g.kind === kind && g.ref === ref);
    if (same) {
      same.weight = Math.min(1, same.weight + weight);
      return;
    }
    list.push({ year: this.year, against, kind, ref, weight: Math.min(1, weight) });
    list.sort((x, y) => y.weight - x.weight || x.year - y.year);
    if (list.length > 5) list.length = 5;
  }

  /** Wrongs a polity remembers, strongest first. */
  grudgesOf(p: number): Grudge[] {
    return this.grudges.get(p) ?? [];
  }

  private grudgeAgainst(a: number, b: number): Grudge | null {
    for (const g of this.grudges.get(a) ?? []) if (g.against === b) return g;
    return null;
  }

  /** A wrong is avenged: forget it. */
  private avenge(a: number, g: Grudge): void {
    const list = this.grudges.get(a);
    if (!list) return;
    const k = list.indexOf(g);
    if (k >= 0) list.splice(k, 1);
    this.polities[a]!.tally[TALLY.avenged]!++;
  }

  private fadeGrudges(): void {
    for (const [p, list] of this.grudges) {
      for (const g of list) g.weight *= 1 - P.grudgeDecay;
      const keep = list.filter((g) => g.weight >= 0.05 && this.polities[g.against]!.extinct === null);
      if (keep.length === 0 || this.polities[p]!.extinct !== null) this.grudges.delete(p);
      else if (keep.length !== list.length) this.grudges.set(p, keep);
    }
  }

  /** What a remembered wrong was, in words. */
  grudgeText(g: Grudge): string {
    switch (g.kind) {
      case "ramming":
        return `the ramming of ${this.name(g.ref)} in ${g.year}`;
      case "taking":
        return `the taking of ${this.name(g.ref)} in ${g.year}`;
      case "capital":
        return `the fall of ${this.name(g.ref)} in ${g.year}`;
      case "theft":
        return `the theft of ${this.artifacts[g.ref]?.name ?? "a treasure"} in ${g.year}`;
      case "plague":
        return `the ${this.epidemics[g.ref]?.name ?? "plague"} their ships brought in ${g.year}`;
      case "betrayal":
        return `the broken alliance of ${g.year}`;
      case "rebellion":
        return `the rebellion of ${this.name(g.ref)} in ${g.year}`;
      case "plot": {
        const f = this.factions.find((x) => x.id === g.ref);
        return f ? `their hand in the rising of the ${f.name}` : `their plots of ${g.year}`;
      }
      case "defeat":
        return `defeat in the ${this.wars[g.ref]?.name ?? "war"}`;
    }
  }

  /** The wrong behind a grievance, in words (grievance code, its reference, year). */
  wrongText(cause: number, ref: number, year: number): string {
    switch (cause) {
      case G_FAMINE:
        return ref >= 0 ? this.episodes[ref]!.name : `the hunger of ${year}`;
      case G_PLAGUE:
        return ref >= 0 ? `the ${this.epidemics[ref]!.name}` : `the sickness of ${year}`;
      case G_WAR:
        return ref >= 0 ? `the ${this.wars[ref]!.name}` : `the war of ${year}`;
      case G_NEGLECT:
        return `the unpunished wreck of ${year}`;
      case G_FLARE:
        return ref >= 0 ? this.episodes[ref]!.name : `the flare of ${year}`;
      case G_SUCCESSION:
        return ref >= 0 ? `the claim of ${this.figures[ref]!.name}` : "a disputed succession";
      default:
        return "neglect by a distant capital";
    }
  }

  /** Why one polity makes war on another, when no remembered wrong drives it. */
  private casusBelli(A: Polity, B: Polity): string {
    const dI = Math.hypot(A.ideology[0] - B.ideology[0], A.ideology[1] - B.ideology[1]);
    if (B.infamy > 1.2) return `to humble the infamous ${B.name}`;
    if (A.gov === "creed" && dI > 0.8) return `against the heresies of the ${B.name}`;
    if (B.power > A.power) return `in fear of the ${B.name}'s growing power`;
    if (dI > 1.4) return "over irreconcilable ideals";
    if (A.gov === "hegemony") return "for dominion over the lanes";
    if (A.gov === "syndicate" || A.gov === "league") return `to break the ${B.name}'s hold on the markets`;
    if (B.gov === "hegemony" || B.gov === "creed") return `against the pretensions of the ${B.name}`;
    return "over contested sunjammer lanes";
  }

  /** A polity's epithet, earned by its deeds. */
  polityEpithet(p: Polity): string | null {
    const t = p.tally;
    if (t[TALLY.taken]! >= 40 && t[TALLY.taken]! > 2 * t[TALLY.lost]!) return "the Conquering";
    if (t[TALLY.broken]! >= 3) return "the Faithless";
    if (t[TALLY.warsStarted]! >= 8) return "the Warlike";
    if (t[TALLY.fed]! >= 1000) return "the Bountiful";
    if (t[TALLY.lost]! >= 30) return "the Diminished";
    if (t[TALLY.avenged]! >= 3) return "the Unforgiving";
    if (this.year - p.founded >= 400) return "the Ancient";
    return null;
  }

  // Famines.

  /**
   * People starve on a habitat: it joins the famine of a starving neighbour, or a new one begins. A
   * famine is a collection of events (docs: DF event collections): its habitats, dead and helpers.
   */
  private hunger(i: number, dead: number): number {
    let id = this.famineOf[i]!;
    if (id < 0) {
      for (let s = this.adjStart[i]!; s < this.adjStart[i + 1]! && id < 0; s++) {
        const k = this.adjLink[s]!;
        const j = this.linkA[k] === i ? this.linkB[k]! : this.linkA[k]!;
        if (this.famineOf[j]! >= 0) id = this.famineOf[j]!;
      }
      if (id < 0) id = this.startFamine(i);
      const e = this.episodes[id]!;
      this.famineOf[i] = id;
      e.habitats++;
      e.open.push(i, 0, this.year);
    }
    const e = this.episodes[id]!;
    e.dead += dead;
    e.last = this.year;
    for (let k = 0; k < e.open.length; k += 3)
      if (e.open[k] === i) {
        e.open[k + 1]! += dead;
        break;
      }
    return id;
  }

  private startFamine(i: number): number {
    const cause =
      this.blight[i]! >= this.year - 2
        ? "after its gardens failed"
        : this.front[i]
          ? "in the wake of war"
          : this.sick[i]! > 0
            ? `amid the ${this.epidemics[this.strain[i]!]!.name}`
            : null;
    const e: Episode = {
      id: this.episodes.length,
      kind: "famine",
      name: `the famine of ${this.year} on ${this.name(i)}`,
      origin: i,
      start: this.year,
      end: null,
      habitats: 0,
      dead: 0,
      helpers: [],
      fed: [],
      cause,
      open: [],
      last: this.year,
    };
    this.episodes.push(e);
    this.openFamines.push(e.id);
    return e.id;
  }

  /** Famines end when no one has starved for two years; great ones are named and chronicled. */
  private faminesStep(): void {
    const still: number[] = [];
    for (const id of this.openFamines) {
      const e = this.episodes[id]!;
      if (e.last >= this.year - 1 && this.year - e.start < 40) {
        still.push(id);
        continue;
      }
      e.end = this.year;
      for (let k = 0; k < e.open.length; k += 3) {
        const h = e.open[k]!;
        const dead = e.open[k + 1]!;
        if (this.famineOf[h] === id) this.famineOf[h] = NONE;
        const share = dead / Math.max(1, dead + this.pop[h]!);
        this.incidents.push(e.open[k + 2]!, h, I_FAMINE, Math.round(dead), id, Math.round(share * 1000));
      }
      e.open = [];
      e.dead = Math.round(e.dead);
      if (e.dead < P.greatFamine && e.habitats < 4) continue;
      e.name = famineName(this.name(e.origin).split(" ")[0]!, this.rng.next());
      const helpers = e.helpers.slice(0, 3).map((p) => `the ${this.polities[p]!.name}`);
      this.log(
        "famine",
        `${cap(e.name)} end ${duration(this.year - e.start)}: ${plural(e.habitats, "habitat")} starved, ${fmtCount(e.dead)} dead${helpers.length ? `; the railguns of ${list(helpers)} fed the hungry` : "; no one fed them"}`,
        [e.origin],
        [],
        true,
      );
    }
    this.openFamines = still;
  }

  // Records, significance and epithets.

  /** Every tenth year, a record of each settled habitat (for its rise and fall). */
  private recordDecade(): void {
    // Called at the end of a year's step: the record is of the habitat at the start of the next year.
    const year = this.year + 1;
    if (year % 10 !== 0) return;
    let count = 0;
    for (let i = 0; i < this.n; i++) if (this.polity[i] !== NONE) count++;
    const need = this.recordLength + count * RECORD_BYTES;
    if (need > this.recordBytes.length) {
      const grown = new Uint8Array(Math.max(need, this.recordBytes.length * 2));
      grown.set(this.recordBytes.subarray(0, this.recordLength));
      this.recordBytes = grown;
    }
    this.recordYears.push(year);
    this.recordStart.push(this.recordLength);
    const b = this.recordBytes;
    let o = this.recordLength;
    for (let i = 0; i < this.n; i++) {
      if (this.polity[i] === NONE) continue;
      const x = this.indices(i);
      b[o] = i & 255;
      b[o + 1] = (i >> 8) & 255;
      b[o + 2] = (i >> 16) & 255;
      b[o + 3] = popCode(this.pop[i]!);
      b[o + 4] = unitCode(this.integrity[i]!);
      b[o + 5] = unitCode(this.prosperity(i));
      b[o + 6] = unitCode(x.agriculture);
      b[o + 7] = unitCode(x.industry);
      o += RECORD_BYTES;
    }
    this.recordLength = o;
  }

  /** A habitat's decadal records (settled decades only), ending with the present. */
  recordOf(i: number): DecadeRecord[] {
    const out: DecadeRecord[] = [];
    const b = this.recordBytes;
    for (let d = 0; d < this.recordYears.length; d++) {
      let lo = this.recordStart[d]! / RECORD_BYTES;
      let hi =
        (d + 1 < this.recordStart.length ? this.recordStart[d + 1]! : this.recordLength) / RECORD_BYTES;
      while (lo < hi) {
        const m = (lo + hi) >> 1;
        const o = m * RECORD_BYTES;
        const h = b[o]! | (b[o + 1]! << 8) | (b[o + 2]! << 16);
        if (h < i) lo = m + 1;
        else hi = m;
      }
      const o = lo * RECORD_BYTES;
      const end = d + 1 < this.recordStart.length ? this.recordStart[d + 1]! : this.recordLength;
      if (o >= end || (b[o]! | (b[o + 1]! << 8) | (b[o + 2]! << 16)) !== i) continue;
      out.push({
        year: this.recordYears[d]!,
        pop: popOf(b[o + 3]!),
        integrity: b[o + 4]! / 255,
        prosperity: b[o + 5]! / 255,
        agriculture: b[o + 6]! / 255,
        industry: b[o + 7]! / 255,
      });
    }
    if (this.isSettled(i) && this.recordYears.at(-1) !== this.year) {
      const x = this.indices(i);
      out.push({
        year: this.year,
        pop: this.pop[i]!,
        integrity: this.integrity[i]!,
        prosperity: this.prosperity(i),
        agriculture: x.agriculture,
        industry: x.industry,
      });
    }
    return out;
  }

  /** How much an event changed a habitat (about 0–2): a conquest, a secession, a share of its dead. */
  significance(e: SocietyEvent, i: number): number {
    const first = e.habitats[0] === i;
    const share = e.share ?? 0;
    switch (e.kind) {
      case "cradle":
        return 2;
      case "capture":
        return first ? 1.2 : 0.3;
      case "secession":
        return first ? 1.3 : 0.7;
      case "independence":
        return first ? 1.1 : 0.4;
      case "catastrophe":
        return 0.6 + 2 * share;
      case "bauble":
        return first ? 0.9 : 0.5;
      case "artifact":
        return 0.8;
      case "rename":
        return 0.6;
      case "succession":
        return first ? 0.7 : 0.3;
      case "famine":
      case "flare":
      case "plague":
      case "collision":
        return 0.1 + 3 * share;
      case "settle":
        return first ? 0.5 : 0.15;
      default:
        return 0.3;
    }
  }

  /** The few events that most changed a habitat, in time order. */
  notableOf(i: number, count = 3): SocietyEvent[] {
    return this.eventsOf(i)
      .map((e) => ({ e, s: this.significance(e, i) }))
      .filter((x) => x.s >= 0.6)
      .sort((a, b) => b.s - a.s || a.e.year - b.e.year)
      .slice(0, count)
      .map((x) => x.e)
      .sort((a, b) => a.year - b.year);
  }

  /** The epithet a habitat's history has earned it ("the Twice-Taken"), or null. */
  epithetOf(i: number): string | null {
    const events = this.eventsOf(i);
    let taken = 0;
    let cracked = 0;
    let rebel = 0;
    let wrecks = 0;
    let disasters = 0;
    let renamed = 0;
    let cradle = false;
    const worst = { flare: 0, famine: 0, plague: 0 };
    for (const e of events) {
      const first = e.habitats[0] === i;
      if (e.kind === "capture" && first) taken++;
      else if (e.kind === "bauble" && first) cracked++;
      else if (e.kind === "secession" && first) rebel++;
      else if (e.kind === "collision") wrecks++;
      else if (e.kind === "catastrophe") disasters++;
      else if (e.kind === "rename") renamed++;
      else if (e.kind === "cradle") cradle = true;
      if (e.kind === "flare" || e.kind === "famine" || e.kind === "plague")
        worst[e.kind] = Math.max(worst[e.kind], e.share ?? 0);
    }
    let colonies = 0;
    for (let j = 0; j < this.n; j++) if (this.founder[j] === i) colonies++;
    const plagueHome = this.epidemics.some((e) => e.origin === i && e.deaths >= 1e5);
    const cands: [number, string][] = [];
    if (cradle) cands.push([1.4, "the Cradle"]);
    if (taken >= 4) cands.push([1.5, "the Much-Conquered"]);
    else if (taken === 3) cands.push([1.3, "the Thrice-Taken"]);
    else if (taken === 2) cands.push([1.1, "the Twice-Taken"]);
    if (colonies >= 25) cands.push([1.3, "Mother of Worlds"]);
    else if (colonies >= 12) cands.push([0.9, "the Fruitful"]);
    if (worst.flare >= 0.25) cands.push([1.2, "the Scorched"]);
    if (worst.famine >= 0.2) cands.push([1.1, "the Starveling"]);
    if (plagueHome) cands.push([1.0, "the Plague Port"]);
    else if (worst.plague >= 0.15) cands.push([0.8, "the Fevered"]);
    if (cracked >= 2) cands.push([1.0, "Bauble-breaker"]);
    if (this.artifactsAt(i).length >= 2) cands.push([0.9, "the Reliquary"]);
    if (rebel) cands.push([0.95, "the Rebel"]);
    if (renamed >= 2) cands.push([0.8, "of Many Names"]);
    if (wrecks >= 4) cands.push([0.7, "the Wreck-Scarred"]);
    if (disasters && this.isSettled(i)) cands.push([0.85, "the Unbroken"]);
    cands.sort((a, b) => b[0] - a[0]);
    return cands[0]?.[1] ?? null;
  }

  // ---------------------------------------------------------------------------------------------
  // Persistence.

  /** Everything needed to continue this society later, as plain JSON. */
  toSnapshot(): SocietySnapshot {
    const arrays: Record<string, string> = {};
    for (const name of SNAPSHOT_ARRAYS)
      arrays[name] = toB64((this as unknown as Record<string, ArrayBufferView>)[name]!);
    return {
      format: 3,
      worldCheck: worldCheck(this.world),
      config: this.config,
      year: this.year,
      arrays,
      polities: this.polities,
      wars: this.wars,
      events: this.events,
      traffic: this.traffic,
      expeditions: this.expeditions,
      trust: [...this.trust].map(([k, v]) => [k, Math.round(v * 1000) / 1000]),
      suspicion: [...this.suspicion].map(([k, v]) => [k, Math.round(v * 1000) / 1000]),
      alliances: [...this.alliances],
      truce: [...this.truce],
      warNames: [...this.warNames],
      rng: this.rng.getState(),
      ownership: toB64(Int32Array.from(this.ownership)),
      stats: this.stats,
      politySeries: toB64(Int32Array.from(this.politySeries)),
      epidemics: this.epidemics.map((e) => ({ ...e, deaths: Math.round(e.deaths) })),
      factions: this.factions,
      nextFaction: this.nextFaction,
      artifacts: this.artifacts,
      incidents: toB64(Int32Array.from(this.incidents)),
      railFlows: this.railFlows,
      figures: this.figures,
      episodes: this.episodes,
      grudges: [...this.grudges],
      renames: this.renames,
      recordYears: this.recordYears,
      recordStart: this.recordStart,
      records: toB64(this.recordBytes.subarray(0, this.recordLength)),
    };
  }

  /** Rebuild a society from a snapshot of the same world. Throws if it belongs to another world. */
  static restore(world: World, eph: Ephemeris, snap: SocietySnapshot): Society {
    if (snap.format !== 3 || snap.worldCheck !== worldCheck(world))
      throw new Error("History does not match this world");
    const s = new Society(world, eph, snap.config);
    for (const name of SNAPSHOT_ARRAYS) {
      const target = (s as unknown as Record<string, Float64Array | Int32Array | Uint8Array>)[name]!;
      const bytes = fromB64(snap.arrays[name]!);
      new Uint8Array(target.buffer, target.byteOffset, target.byteLength).set(bytes);
    }
    s.year = snap.year;
    s.polities.length = 0;
    s.polities.push(...snap.polities);
    s.wars.push(...snap.wars);
    s.openWars = s.wars.filter((w) => w.end === null);
    s.events.length = 0;
    s.events.push(...snap.events);
    s.traffic = snap.traffic;
    s.expeditions = snap.expeditions;
    for (const [k, v] of snap.trust) s.trust.set(k, v);
    for (const [k, v] of snap.suspicion) s.suspicion.set(k, v);
    for (const k of snap.alliances) s.setAlliance(Math.floor(k / 1_000_003), k % 1_000_003, true);
    for (const [k, v] of snap.truce) s.truce.set(k, v);
    for (const [k, v] of snap.warNames) s.warNames.set(k, v);
    s.rng.setState(snap.rng);
    const own = fromB64(snap.ownership);
    s.ownership = Array.from(new Int32Array(own.buffer, own.byteOffset, own.byteLength / 4));
    s.stats.push(...snap.stats);
    const ser = fromB64(snap.politySeries);
    s.politySeries = Array.from(new Int32Array(ser.buffer, ser.byteOffset, ser.byteLength / 4));
    s.epidemics.push(...snap.epidemics);
    s.factions.push(...snap.factions);
    s.nextFaction = snap.nextFaction;
    s.artifacts.push(...snap.artifacts);
    const inc = fromB64(snap.incidents);
    s.incidents = Array.from(new Int32Array(inc.buffer, inc.byteOffset, inc.byteLength / 4));
    s.railFlows = snap.railFlows;
    // The constructor founded the cradles anew: replace its people with the stored ones.
    s.figures.length = 0;
    s.figures.push(...snap.figures);
    s.livingFigures = s.figures.filter((f) => f.died === null).map((f) => f.id);
    s.episodes.push(...snap.episodes);
    s.openFamines = s.episodes.filter((e) => e.kind === "famine" && e.end === null).map((e) => e.id);
    for (const [p, gs] of snap.grudges) s.grudges.set(p, gs);
    for (const r of snap.renames) {
      s.renames.push(r);
      s.names[r[0]] = r[2];
    }
    s.recordYears = snap.recordYears;
    s.recordStart = snap.recordStart;
    s.recordBytes = fromB64(snap.records);
    s.recordLength = s.recordBytes.length;
    s.refreshWarSets();
    s.version++;
    return s;
  }
}
