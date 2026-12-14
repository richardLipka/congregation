/**
 * The recorded history: what the engine writes and the game replays (history-engine-design.md §11).
 *
 * Stored as two files in public/history/w{seed}-{count}/: `index.json` (metadata, polities, events,
 * yearly statistics, and a table of the binary sections) and `history.bin.gz` (gzipped typed arrays, each section
 * aligned to 4 bytes):
 *
 * | Section       | Type | Content                                                                 |
 * |---------------|------|-------------------------------------------------------------------------|
 * | voyage.kind   | u8   | 0 colony ship, 1 merchant convoy                                        |
 * | voyage.from   | i32  | habitat of departure                                                    |
 * | voyage.to     | i32  | habitat of arrival                                                      |
 * | voyage.polity | i32  | polity that sent it                                                     |
 * | voyage.dep    | i32  | departure day                                                           |
 * | voyage.arr    | i32  | arrival day                                                             |
 * | voyage.r      | f32  | position on the transfer conic at departure, 3 per voyage (km)          |
 * | voyage.v      | f32  | velocity on the conic at departure, 3 per voyage (m/s)                  |
 * | voyage.sail   | u8   | sail share of the Δv (0–255)                                            |
 * | owner.log     | i32  | ownership changes: day, habitat, polity (−1: abandoned), in day order   |
 * | pop.year      | u16  | population at the start of each year, n per year: round(8000·log10(1+p)) |
 * | lane.a, lane.b | i32 | trade lanes: the two habitats                                            |
 * | lane.year     | u8   | trade along each lane during the year before, lanes per year (encodeLane) |
 * | person.*      |      | notable people: given and family name (u16 indices into GIVEN, FAMILY),   |
 * |               |      | born, died (day, −1 alive), fate (u8, FATES), polity, parent, spouse,     |
 * |               |      | traits (bits of TRAITS), skills (5 × 5 bits), epithet (u8, EPITHETS)      |
 * | reign         | i32  | reigns: polity, person, first day, last day (−1: reigns on), end (REIGN_END) |
 * | diplo         | i32  | diplomacy: day, kind (DIPLO), polity a, polity b                          |
 * | battle        | i32  | battles: day, habitat, war, attacker, defender, ships of each, losses of   |
 * |               |      | each, admiral of each, winner (0 attacker, 1 defender): 12 per battle     |
 * | radio         | i32  | transmitters: day, polity, 1 gained or 0 lost (capitals that hear radio)  |
 * | bauble.open   | i32  | openings of bauble fields: bauble, first day, day it closed                |
 * | bauble.conf   | u8   | best confidence of any living realm's map of each bauble, per year (×250)  |
 * | plague        | i32  | outbreaks: day, habitat, strain, 1 began or 0 ended, deaths (ended)        |
 * | artifact      | i32  | artifacts changing hands: day, artifact, polity (−1: lost)                 |
 * | map.log       | i32  | pattern maps: day, kind (MAP_LOG), from polity, to polity, bauble          |
 * | blight        | i32  | blights: day, habitat, day it ends                                         |
 * | faith.log     | i32  | faith of habitats: day, habitat, faith, in day order                       |
 * | faith.realm   | i32  | official faith of realms: day, polity, faith                               |
 * | guild.log     | i32  | guilds: day, guild, kind (GUILD_LOG), polity                               |
 * | raid.log      | i32  | outlaws: day, band, kind (RAID_LOG), habitat, people (or loot × 1000)      |
 * | scholar.log   | i32  | academies and AIs: day, kind (SCHOLAR_LOG), academy or AI, habitat, polity |
 * | court.log     | i32  | court acts: day, kind (COURT_LOG), polity, a, b, c (see COURT_LOG)         |
 */
import type { World } from "../sim/generator";

export const HISTORY_FORMAT = 6;

/** Wrongs that aggrieve a habitat (factions.ts). */
export const GRIEVANCES = [
  "",
  "famine",
  "plague",
  "war",
  "neglect",
  "distance",
  "flare",
  "succession",
  "taxes",
] as const;

/** How a faction ended. */
export const FACTION_END = [
  "goes on",
  "reconciled",
  "dwindled away",
  "dissolved as its seat changed hands",
  "rose and seceded",
  "was crushed",
  "outlived its realm",
] as const;

/** How a war ended (war.ts). */
export const WAR_OUTCOMES = [
  "goes on",
  "the attackers prevailed",
  "the defenders prevailed",
  "white peace",
  "a side was destroyed",
] as const;

export const VOYAGE_KIND = ["colony", "merchant", "fleet", "expedition"] as const;

/** How a reign ended. */
export const REIGN_END = [
  "reigns on",
  "died",
  "was overthrown",
  "was assassinated",
  "lost the realm",
  "gave up the throne",
] as const;

/** Kinds of the diplomacy log. */
export const DIPLO = {
  alliance: 0,
  allianceBroken: 1,
  pact: 2,
  pactBroken: 3,
  embargo: 4,
  embargoLifted: 5,
  marriage: 6,
  annexed: 7,
  joined: 8,
  freed: 9,
  secession: 10,
  civilWar: 11,
  independence: 12,
  union: 13,
  marriageOnly: 14,
  rumour: 15,
  rumourFound: 16,
  company: 17,
  vassal: 18,
  vassalFreed: 19,
} as const;
export const DIPLO_LABEL = [
  "alliance",
  "alliance broken",
  "trade pact",
  "trade pact broken",
  "embargo",
  "embargo lifted",
  "marriage",
  "annexed",
  "joined",
  "granted freedom",
  "secession",
  "succession split",
  "independence",
  "union of crowns",
  "marriage",
  "planted a rumour with",
  "caught rumours planted by",
  "lost habitats to the company",
  "took as vassal",
  "lost its vassal",
];
export type VoyageKind = (typeof VOYAGE_KIND)[number];

// Labels of the other actors (milestone 7).

export const DOCTRINES = {
  baubles: ["gifts to be mined", "sacred, to be left alone"],
  ai: ["tools", "gods", "demons"],
  slavery: ["allowed", "abhorred"],
  leaf: ["blessed", "forbidden"],
  others: ["tolerated", "to be converted"],
} as const;

export const GUILD_KINDS = [
  "mining consortium",
  "shipping house",
  "shipyard",
  "bone-readers' guild",
  "cartel",
] as const;

export const GUILD_LOG = [
  "founded",
  "chartered by",
  "lent to",
  "defaulted on by",
  "bought a map for",
  "backed a pretender in",
  "became a company state, breaking from",
  "failed",
] as const;

export const BAND_KINDS = ["pirates", "slavers"] as const;

export const RAID_LOG = [
  "made its base at",
  "raided the convoys of",
  "plundered",
  "carried off people from",
  "was hunted down near",
  "took a letter of marque against",
  "joined a confederacy at",
  "took the haul of an expedition home to",
  "was broken by the defenders of",
] as const;

export const AI_GOALS = [
  "preserve its bauble",
  "rebuild a lost network",
  "study humans",
  "sleep again",
] as const;

export const AI_TEMPERS = ["benign", "indifferent", "hostile"] as const;

export const AI_STATES = ["dormant", "awake", "asleep", "sealed", "destroyed"] as const;

export const SCHOLAR_LOG = [
  "academy founded",
  "academy burned",
  "academy sold a map",
  "core found",
  "core woke",
  "AI bargained",
  "AI stewards",
  "AI sabotage",
  "AI plague",
  "AI slept",
  "AI sealed",
  "AI destroyed",
  "AI worshipped",
  "sealing failed",
] as const;

/**
 * Acts of courts, in court.log rows of six: day, kind, polity, a, b, c.
 * Regencies: a the child ruler, b the regent. Research: a the subject (RESEARCH), and b 1 if it succeeded.
 * Bought: a the seller, b the habitat. Blockade: a the owner, b the habitat. Reform: a the old and b the
 * new government (GOVERNMENTS index). Bribe: a the bribed realm, b 1 if to lift an embargo (else a pact).
 * Sabotage: a the victim, b the habitat, c 1 if done + 2 if caught.
 */
export const COURT_LOG = [
  "regency began",
  "ruler came of age",
  "regent seized the throne",
  "regency ended with the reign",
  "regent died",
  "commissioned research",
  "research ended",
  "bought a habitat",
  "blockaded a habitat",
  "reformed the government",
  "outlawed slavery",
  "allowed slavery",
  "bribed",
  "sabotaged",
] as const;
export const COURT = {
  regency: 0,
  ofAge: 1,
  usurped: 2,
  regencyEnded: 3,
  regentDied: 4,
  research: 5,
  researched: 6,
  bought: 7,
  blockade: 8,
  reform: 9,
  abolished: 10,
  allowedSlavery: 11,
  bribe: 12,
  sabotage: 13,
} as const;

export interface FactionRecord {
  id: number;
  name: string;
  polity: number;
  seat: number;
  /** GRIEVANCES index, FACTION_END index. */
  cause: number;
  founded: number;
  ended: number;
  outcome: number;
  peak: number;
  sponsor: number;
  leader: number;
  became: number;
}

export interface PolityRecord {
  id: number;
  name: string;
  /** Habitat it was founded at. */
  capital: number;
  /** Day it was founded. */
  founded: number;
  /** Polity it broke away from, if any. */
  parent: number | null;
  /** Government (GOVERNMENTS of the society model). */
  gov: string;
  /** Day it ended (−1: lasts to the present). */
  ended: number;
}

export type HistoryEventKind =
  | "cradle"
  | "independence"
  | "milestone"
  | "abandoned"
  | "resettled"
  | "crisis"
  | "storm"
  | "crash"
  | "capital"
  | "secession"
  | "succession"
  | "coup"
  | "plot"
  | "diplomacy"
  | "annexation"
  | "reign"
  | "war"
  | "battle"
  | "siege"
  | "peace"
  | "rumour"
  | "bauble"
  | "find"
  | "plague"
  | "blight"
  | "faith"
  | "guild"
  | "outlaws"
  | "slavery"
  | "scholars"
  | "ai"
  | "faction"
  | "regency"
  | "collision"
  | "relief"
  | "reform"
  | "captain";

export interface HistoryEvent {
  day: number;
  kind: HistoryEventKind;
  text: string;
  habitats: number[];
  polities: number[];
  /** People the event is about (person ids). */
  people: number[];
}

export interface YearStats {
  year: number;
  /** Habitats held now, and settled at least once. */
  settled: number;
  everSettled: number;
  population: number;
  polities: number;
  /** Voyages launched during the year before, and ships in flight at the start of this year. */
  launched: number;
  inFlight: number;
  /** Convoys recorded, habitats abandoned, trade and famine deaths during the year before. */
  convoys: number;
  abandoned: number;
  trade: number;
  famine: number;
  /** Notable people living, successions and coups during the year before. */
  people: number;
  successions: number;
  coups: number;
  /** Wars going on, battles fought and habitats conquered during the year before. */
  wars: number;
  battles: number;
  conquests: number;
  /** Expedition hauls landed, people killed by plague, habitats with an outbreak, baubles mapped. */
  hauls: number;
  plagueDeaths: number;
  sick: number;
  mapped: number;
  /** Merchant ships, their voyages in the year and the food they landed (t). */
  merchants?: number;
  merchantVoyages?: number;
  merchantFood?: number;
}

/** A bauble, as recorded in index.json (its hidden schedule is not; its openings are, in bauble.open). */
export interface BaubleRecord {
  habitat: number;
  layers: number;
  /** Share of days its field is open. */
  openFrac: number;
  /** Day it was first mapped (−1: never), expeditions sent to it, days mined. */
  mappedDay: number;
  expeditions: number;
  mined: number;
}

export interface ArtifactRecord {
  id: number;
  name: string;
  kind: string;
  bauble: number;
  day: number;
  /** The other bone of a pair (−1: none). */
  pair: number;
}

export interface StrainRecord {
  id: number;
  name: string;
  bauble: number;
  origin: number;
  parent: number;
  day: number;
  deaths: number;
  habitats: number;
  lethality: number;
}

/** A faith: doctrines index DOCTRINES of faith.ts, in the order baubles, ai, slavery, leaf, others. */
export interface FaithRecord {
  id: number;
  name: string;
  founded: number;
  founder: number;
  parent: number;
  origin: number;
  doctrine: number[];
  /** Bauble of a cult (−1: none). */
  bauble: number;
}

export interface GuildRecord {
  id: number;
  name: string;
  /** GUILD_KINDS index. */
  kind: number;
  home: number;
  founded: number;
  ended: number;
  /** Company state it became (−1: none). */
  company: number;
}

export interface BandRecord {
  id: number;
  name: string;
  /** BAND_KINDS index: 0 pirates, 1 slavers. */
  kind: number;
  base: number;
  origin: number;
  founded: number;
  ended: number;
  raids: number;
  captives: number;
}

export interface AcademyRecord {
  id: number;
  name: string;
  habitat: number;
  founded: number;
  ended: number;
  burned: number;
}

export interface AiRecord {
  id: number;
  name: string;
  bauble: number;
  habitat: number;
  found: number;
  woke: number;
  ended: number;
  /** AI_STATES, AI_GOALS and AI_TEMPERS indices; state at the end of the record. */
  state: number;
  goal: number;
  temper: number;
  cult: number;
}

/** A war, as recorded in index.json. */
export interface WarRecord {
  id: number;
  name: string;
  /** Leaders of the two sides, and all members. */
  a: number;
  d: number;
  sideA: number[];
  sideD: number[];
  start: number;
  /** Day it ended (−1: goes on at the end of the record). */
  end: number;
  cause: string;
  /** WAR_OUTCOMES index. */
  outcome: number;
  battles: number;
  takenA: number;
  takenD: number;
  /** Whether the attacker went to war on false news: 0 no, 1 on old news, 2 on a planted rumour. */
  misled: number;
  /** Who planted the rumour (−1: nobody). */
  misledBy: number;
}

type SectionType = "u8" | "u16" | "i32" | "f32";

export interface SectionInfo {
  name: string;
  type: SectionType;
  /** Byte offset in history.bin and number of elements. */
  offset: number;
  length: number;
}

export interface HistoryIndex {
  format: number;
  seed: number;
  count: number;
  /** World fingerprint (worldCheck), so a history is only replayed on its own world. */
  check: number;
  years: number;
  /** Days of the full history (game time 0 is its end), and the last day recorded (a live game's today). */
  historyDays: number;
  until?: number;
  /**
   * A live engine restored from a keyframe writes only what came after it: how many entries of each
   * log (by section name, and "events", "stats") and how many voyages the record before it holds.
   */
  base?: { logs: Record<string, number>; voyages: number };
  /** The player's captain (a person id), in a live game. */
  captain?: number;
  polities: PolityRecord[];
  wars: WarRecord[];
  baubles: BaubleRecord[];
  artifacts: ArtifactRecord[];
  strains: StrainRecord[];
  faiths: FaithRecord[];
  guilds: GuildRecord[];
  bands: BandRecord[];
  academies: AcademyRecord[];
  ais: AiRecord[];
  factions: FactionRecord[];
  events: HistoryEvent[];
  stats: YearStats[];
  sections: SectionInfo[];
  run: { seconds: number; lambert: number };
}

/** The binary sections, decoded. */
export interface HistoryArrays {
  voyageKind: Uint8Array;
  voyageFrom: Int32Array;
  voyageTo: Int32Array;
  voyagePolity: Int32Array;
  voyageDep: Int32Array;
  voyageArr: Int32Array;
  voyageR: Float32Array;
  voyageV: Float32Array;
  voyageSail: Uint8Array;
  ownerLog: Int32Array;
  popYear: Uint16Array;
  laneA: Int32Array;
  laneB: Int32Array;
  laneYear: Uint8Array;
  personGiven: Uint16Array;
  personFamily: Uint16Array;
  personBorn: Int32Array;
  personDied: Int32Array;
  personFate: Uint8Array;
  personPolity: Int32Array;
  personParent: Int32Array;
  personSpouse: Int32Array;
  personTraits: Int32Array;
  personSkills: Int32Array;
  personEpithet: Uint8Array;
  reign: Int32Array;
  diplo: Int32Array;
  battle: Int32Array;
  radio: Int32Array;
  baubleOpen: Int32Array;
  baubleConf: Uint8Array;
  plague: Int32Array;
  artifact: Int32Array;
  mapLog: Int32Array;
  blight: Int32Array;
  faithLog: Int32Array;
  faithRealm: Int32Array;
  guildLog: Int32Array;
  raidLog: Int32Array;
  scholarLog: Int32Array;
  courtLog: Int32Array;
}

export interface HistoryData {
  index: HistoryIndex;
  arrays: HistoryArrays;
}

const SECTIONS: [keyof HistoryArrays, string, SectionType][] = [
  ["voyageKind", "voyage.kind", "u8"],
  ["voyageFrom", "voyage.from", "i32"],
  ["voyageTo", "voyage.to", "i32"],
  ["voyagePolity", "voyage.polity", "i32"],
  ["voyageDep", "voyage.dep", "i32"],
  ["voyageArr", "voyage.arr", "i32"],
  ["voyageR", "voyage.r", "f32"],
  ["voyageV", "voyage.v", "f32"],
  ["voyageSail", "voyage.sail", "u8"],
  ["ownerLog", "owner.log", "i32"],
  ["popYear", "pop.year", "u16"],
  ["laneA", "lane.a", "i32"],
  ["laneB", "lane.b", "i32"],
  ["laneYear", "lane.year", "u8"],
  ["personGiven", "person.given", "u16"],
  ["personFamily", "person.family", "u16"],
  ["personBorn", "person.born", "i32"],
  ["personDied", "person.died", "i32"],
  ["personFate", "person.fate", "u8"],
  ["personPolity", "person.polity", "i32"],
  ["personParent", "person.parent", "i32"],
  ["personSpouse", "person.spouse", "i32"],
  ["personTraits", "person.traits", "i32"],
  ["personSkills", "person.skills", "i32"],
  ["personEpithet", "person.epithet", "u8"],
  ["reign", "reign", "i32"],
  ["diplo", "diplo", "i32"],
  ["battle", "battle", "i32"],
  ["radio", "radio", "i32"],
  ["baubleOpen", "bauble.open", "i32"],
  ["baubleConf", "bauble.conf", "u8"],
  ["plague", "plague", "i32"],
  ["artifact", "artifact", "i32"],
  ["mapLog", "map.log", "i32"],
  ["blight", "blight", "i32"],
  ["faithLog", "faith.log", "i32"],
  ["faithRealm", "faith.realm", "i32"],
  ["guildLog", "guild.log", "i32"],
  ["raidLog", "raid.log", "i32"],
  ["scholarLog", "scholar.log", "i32"],
  ["courtLog", "court.log", "i32"],
];

const CTOR = { u8: Uint8Array, u16: Uint16Array, i32: Int32Array, f32: Float32Array } as const;

/**
 * Join a recorded history and the output of a live engine restored from one of its keyframes: the
 * record up to the keyframe, then what the engine wrote since. Lists the engine keeps whole (polities,
 * wars, people…) come from the live output.
 */
export function mergeHistory(rec: HistoryData, live: HistoryData): HistoryData {
  const base = live.index.base;
  if (!base) return live;
  const arrays = { ...live.arrays } as Record<keyof HistoryArrays, ArrayLike<number> & { subarray: unknown }>;
  for (const [key, name] of SECTIONS) {
    const head = name.startsWith("voyage.")
      ? base.voyages * (name === "voyage.r" || name === "voyage.v" ? 3 : 1)
      : base.logs[name];
    if (head === undefined) continue;
    const a = rec.arrays[key] as unknown as { subarray(a: number, b: number): ArrayLike<number> };
    const b = live.arrays[key] as unknown as ArrayLike<number>;
    const pre = a.subarray(0, head);
    const C = (live.arrays[key] as object).constructor as new (n: number) => {
      set(x: ArrayLike<number>, o?: number): void;
    } & ArrayLike<number>;
    const out = new C(pre.length + b.length);
    out.set(pre, 0);
    out.set(b, pre.length);
    arrays[key] = out as never;
  }
  const index: HistoryIndex = {
    ...live.index,
    events: [...rec.index.events.slice(0, base.logs.events ?? 0), ...live.index.events],
    stats: [...rec.index.stats.slice(0, base.logs.stats ?? 0), ...live.index.stats],
  };
  delete index.base;
  return { index, arrays: arrays as unknown as HistoryArrays };
}

/** Population ↔ the compact u16 code of pop.year. */
export const encodePop = (p: number): number =>
  Math.min(65535, Math.round(8000 * Math.log10(1 + Math.max(0, p))));
export const decodePop = (c: number): number => 10 ** (c / 8000) - 1;

/** Yearly trade of a lane ↔ its u8 code (log scale, 0: none). */
export const encodeLane = (v: number): number =>
  Math.min(255, Math.round(24 * Math.log10(1 + Math.max(0, v))));
export const decodeLane = (c: number): number => 10 ** (c / 24) - 1;

/** Pack the arrays into one buffer; returns the section table and the bytes. */
export function packArrays(arrays: HistoryArrays): { sections: SectionInfo[]; bytes: Uint8Array } {
  const sections: SectionInfo[] = [];
  let offset = 0;
  for (const [key, name, type] of SECTIONS) {
    const a = arrays[key];
    sections.push({ name, type, offset, length: a.length });
    offset += Math.ceil(a.byteLength / 4) * 4;
  }
  const bytes = new Uint8Array(offset);
  SECTIONS.forEach(([key], k) => {
    const a = arrays[key];
    bytes.set(new Uint8Array(a.buffer, a.byteOffset, a.byteLength), sections[k]!.offset);
  });
  return { sections, bytes };
}

/** Decode history.bin with the section table of its index. */
export function unpackArrays(sections: SectionInfo[], buffer: ArrayBuffer): HistoryArrays {
  const out: Partial<Record<keyof HistoryArrays, unknown>> = {};
  for (const [key, name] of SECTIONS) {
    const s = sections.find((x) => x.name === name);
    if (!s) throw new Error(`history.bin: missing section ${name}`);
    // Copy so every array is aligned to its element size whatever the buffer's origin.
    const ctor = CTOR[s.type];
    const bytes = new Uint8Array(buffer, s.offset, s.length * ctor.BYTES_PER_ELEMENT).slice();
    out[key] = new ctor(bytes.buffer);
  }
  return out as HistoryArrays;
}

/** Folder of a world's recorded history, relative to the site root. */
export const historyDir = (seed: number, count: number): string => `history/w${seed}-${count}`;

/** World fingerprint: a history is only replayed on the world it was made for. */
export function worldCheck(world: World): number {
  let h = world.habitats.length;
  for (const x of world.habitats)
    h = (h * 31 + Math.floor(x.elements.a / 1e6) + Math.floor(x.capacity)) % 2_147_483_647;
  return h;
}
