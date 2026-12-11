/**
 * The recorded history: what the engine writes and the game replays (history-engine-design.md §11).
 *
 * Stored as two files in public/history/w{seed}-{count}/: `index.json` (metadata, polities, events,
 * yearly statistics, and a table of the binary sections) and `history.bin` (typed arrays, each section
 * aligned to 4 bytes):
 *
 * | Section       | Type | Content                                                                 |
 * |---------------|------|-------------------------------------------------------------------------|
 * | voyage.kind   | u8   | 0 colony ship                                                           |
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
 */

export const HISTORY_FORMAT = 1;

export const VOYAGE_KIND = ["colony"] as const;
export type VoyageKind = (typeof VOYAGE_KIND)[number];

export interface PolityRecord {
  id: number;
  name: string;
  /** Habitat it was founded at. */
  capital: number;
  /** Day it was founded. */
  founded: number;
  /** Polity it broke away from, if any. */
  parent: number | null;
}

export type HistoryEventKind = "cradle" | "independence" | "milestone";

export interface HistoryEvent {
  day: number;
  kind: HistoryEventKind;
  text: string;
  habitats: number[];
  polities: number[];
}

export interface YearStats {
  year: number;
  settled: number;
  population: number;
  polities: number;
  /** Voyages launched during the year before, and ships in flight at the start of this year. */
  launched: number;
  inFlight: number;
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
  historyDays: number;
  polities: PolityRecord[];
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
];

const CTOR = { u8: Uint8Array, u16: Uint16Array, i32: Int32Array, f32: Float32Array } as const;

/** Population ↔ the compact u16 code of pop.year. */
export const encodePop = (p: number): number =>
  Math.min(65535, Math.round(8000 * Math.log10(1 + Math.max(0, p))));
export const decodePop = (c: number): number => 10 ** (c / 8000) - 1;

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
