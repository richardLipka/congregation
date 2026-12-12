/**
 * The material of the Congregation's legends (docs/dwarf-fortress-analysis.md, suggestions A and B):
 * notable people, collections of events (famines and flares), remembered wrongs, habitat names, decadal
 * records and epithets. The Society keeps the state; this module holds the types, the name tables and
 * the pure helpers.
 */
import type { Rng } from "../rng";
import type { Government } from "./params";

// -------------------------------------------------------------------------------------------------
// Notable people.

export type FigureRole =
  "head" | "claimant" | "agitator" | "captain" | "admiral" | "physician" | "breaker" | "restorer";

export const ROLE_LABEL: Record<FigureRole, string> = {
  head: "head of state",
  claimant: "claimant",
  agitator: "agitator",
  captain: "sunjammer captain",
  admiral: "admiral",
  physician: "physician",
  breaker: "bauble-breaker",
  restorer: "restorer",
};

/** How the head of each kind of polity is styled. */
export const HEAD_TITLE: Record<Government, string> = {
  league: "Factor-General",
  directorate: "Director",
  syndicate: "Principal",
  creed: "Hierarch",
  hegemony: "Hegemon",
  commonwealth: "First Speaker",
};

/** Governments whose office passes within a family (heirs keep the family name). */
export const HEREDITARY: Record<Government, boolean> = {
  league: false,
  directorate: false,
  syndicate: true,
  creed: false,
  hegemony: true,
  commonwealth: false,
};

/** A notable person of the Congregation's history. */
export interface Figure {
  id: number;
  name: string;
  /** Earned in life, e.g. "the Conqueror" (heads, at the end of their term). */
  epithet: string | null;
  role: FigureRole;
  born: number;
  /** Year of death (null while living), and how. */
  died: number | null;
  fate: string | null;
  /** The year they are fated to die of age (hidden in the UI until it comes). */
  span: number;
  home: number;
  polity: number;
  /** Office held as head of a polity: [polity, first year, last year or null]. */
  office: [number, number, number | null] | null;
  /** Predecessor in office, or parent (−1: none). */
  kin: number;
  /** Polity tallies when they took office (for the epithet when they leave it). */
  mark: number[] | null;
  /** What they did: [year, text] pairs. */
  deeds: [number, string][];
}

export const GIVEN = [
  "Adrastea",
  "Anselm",
  "Bryony",
  "Brannoc",
  "Cassia",
  "Corwin",
  "Delphine",
  "Doriel",
  "Edric",
  "Elowen",
  "Fennick",
  "Fiora",
  "Gideon",
  "Gisela",
  "Halloran",
  "Hesper",
  "Ilse",
  "Isidore",
  "Jessamy",
  "Jory",
  "Kester",
  "Kitterick",
  "Lenka",
  "Lucan",
  "Maddox",
  "Mirela",
  "Nerissa",
  "Nolan",
  "Oskar",
  "Ottilie",
  "Perpetua",
  "Pell",
  "Quillon",
  "Quenby",
  "Rosalind",
  "Rook",
  "Silvan",
  "Severine",
  "Tamsin",
  "Tobiah",
  "Ulric",
  "Una",
  "Verity",
  "Vesper",
  "Wystan",
  "Wren",
  "Xanthe",
  "Yorick",
  "Ysolde",
  "Zillah",
  "Ambrose",
  "Calloway",
  "Dace",
  "Emeric",
  "Faro",
  "Ines",
  "Lark",
  "Mabyn",
  "Orrin",
  "Prosper",
];
export const FAMILY = [
  "Marrow",
  "Vance",
  "Quist",
  "Harrowgate",
  "Clement",
  "Ashgrove",
  "Thrale",
  "Mordaunt",
  "Crane",
  "Lisle",
  "Pellucid",
  "Starke",
  "Holloway",
  "Garamond",
  "Fairweather",
  "Blackwood",
  "Voss",
  "Tallis",
  "Merriman",
  "Ormond",
  "Sallow",
  "Kestle",
  "Dunmore",
  "Aubade",
  "Ravel",
  "Coldharbour",
  "Inchcape",
  "Wexley",
  "Ferrand",
  "Penhallow",
  "Sorrel",
  "Tregear",
  "Umber",
  "Whitlock",
  "Yarrow",
  "Zennor",
  "Brightwater",
  "Carrow",
  "Delacorte",
  "Embry",
  "Glass",
  "Hawthorne",
  "Ironside",
  "Jessop",
  "Kell",
  "Lowry",
  "Moth",
  "Nightingale",
];

export function personName(rng: Rng, family?: string): string {
  const g = GIVEN[Math.floor(rng.next() * GIVEN.length)]!;
  return `${g} ${family ?? FAMILY[Math.floor(rng.next() * FAMILY.length)]!}`;
}

export const familyOf = (name: string) => name.slice(name.indexOf(" ") + 1);

/** Names of sunjammers (the merchant fleet and the ships of the chronicle). */
export const SHIP_ADJ = [
  "Patient",
  "Bright",
  "Far",
  "Quiet",
  "Iron",
  "Silver",
  "Wandering",
  "Lucky",
  "Grey",
  "Slow",
  "Last",
  "Burning",
  "Hollow",
  "Distant",
  "Faithful",
  "Restless",
  "Old",
  "Pale",
  "Thrifty",
  "Bold",
  "Gilded",
  "Silent",
  "Second",
  "Merry",
  "Stubborn",
  "Kind",
  "Errant",
  "Long",
  "Swift",
  "Honest",
];
export const SHIP_NOUN = [
  "Margin",
  "Heron",
  "Lantern",
  "Bargain",
  "Compass",
  "Promise",
  "Widow",
  "Sparrow",
  "Harvest",
  "Ledger",
  "Orchard",
  "Tide",
  "Mercy",
  "Fortune",
  "Kestrel",
  "Anchor",
  "Errand",
  "Thistle",
  "Covenant",
  "Ember",
  "Wake",
  "Shilling",
  "Gull",
  "Reckoning",
  "Sail",
  "Meridian",
  "Hearth",
  "Courier",
  "Pilgrim",
  "Venture",
];

/** A ship name fixed by two integers (for the unstored ships of the chronicle's minor incidents). */
export function shipNameOf(a: number, b: number): string {
  const h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x632be5ab, 0xc2b2ae35);
  const u = (h ^ (h >>> 15)) >>> 0;
  return `${SHIP_ADJ[u % SHIP_ADJ.length]} ${SHIP_NOUN[(u >>> 8) % SHIP_NOUN.length]}`;
}

// -------------------------------------------------------------------------------------------------
// Collections of events: famines and flares (wars, epidemics and factions have their own records).

export interface Episode {
  id: number;
  kind: "famine" | "flare";
  name: string;
  origin: number;
  start: number;
  end: number | null;
  /** Habitats struck, and the dead. */
  habitats: number;
  dead: number;
  /** Polities whose railguns fed the hungry, and the first [to, from] habitat pairs they linked. */
  helpers: number[];
  fed: number[];
  /** What set it off (famines: a failed garden, a war, a flare). */
  cause: string | null;
  /** While it lasts: [habitat, dead, share of its people lost (‰)] of each habitat struck. */
  open: number[];
  /** Last year anyone starved (famines). */
  last: number;
}

const FAMINE_NAMES = [
  "Lean Years",
  "Hungry Years",
  "Dark Gardens",
  "Empty Holds",
  "Thin Rations",
  "Long Fast",
  "Grey Harvest",
  "Silent Lamps",
];

export function famineName(root: string, u: number): string {
  return `the ${FAMINE_NAMES[Math.floor(u * FAMINE_NAMES.length)]} of ${root}`;
}

// -------------------------------------------------------------------------------------------------
// Remembered wrongs.

/** Kinds of wrong a polity remembers against another. */
export const WRONGS = [
  "ramming",
  "taking",
  "capital",
  "theft",
  "plague",
  "betrayal",
  "rebellion",
  "plot",
  "defeat",
] as const;
export type WrongKind = (typeof WRONGS)[number];

/** A wrong a polity holds against another; it fades, and may be avenged by war. */
export interface Grudge {
  year: number;
  against: number;
  kind: WrongKind;
  /** What it concerns: a habitat, an artifact, an epidemic, a war or a faction (by kind). */
  ref: number;
  weight: number;
}

// -------------------------------------------------------------------------------------------------
// Habitat names.

/**
 * A conquered habitat renamed in its new masters' style: the first syllable of their capital's name
 * grafted onto the rest of the old name, keeping its kind ("Wheel", "Deep"…).
 */
export function graftName(old: string, capital: string): string {
  const [root, ...rest] = old.split(" ");
  const cap = capital.split(" ")[0]!;
  const head = firstSyllable(cap);
  const tail = root!.slice(firstSyllable(root!).length) || root!.toLowerCase();
  const name = head + tail;
  return [name === root ? `New ${root}` : name, ...rest].join(" ");
}

function firstSyllable(w: string): string {
  const vowels = "aeiouyAEIOUY";
  let k = 0;
  while (k < w.length && !vowels.includes(w[k]!)) k++;
  while (k < w.length && vowels.includes(w[k]!)) k++;
  return w.slice(0, Math.max(1, k));
}

// -------------------------------------------------------------------------------------------------
// Decadal records of every settled habitat.

/** Bytes per habitat and decade: habitat (u16 × 2 for > 65 535), population, restored, prosperity,
 * agriculture, industry. */
export const RECORD_BYTES = 8;

export interface DecadeRecord {
  year: number;
  pop: number;
  integrity: number;
  prosperity: number;
  agriculture: number;
  industry: number;
}

/** Population on a log scale in one byte: 0 = none, 255 ≈ 3 bn, ~9 % per step. */
export const popCode = (p: number) => (p < 1 ? 0 : Math.min(255, 1 + Math.round(Math.log10(p) * 26)));
export const popOf = (c: number) => (c === 0 ? 0 : 10 ** ((c - 1) / 26));
export const unitCode = (x: number) => Math.round(Math.min(Math.max(x, 0), 1) * 255);
