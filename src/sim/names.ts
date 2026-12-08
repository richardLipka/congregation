import type { Rng } from "./rng";

const START = [
  "Ma",
  "Tre",
  "Ha",
  "Vel",
  "Sar",
  "Or",
  "Ka",
  "Lu",
  "Mor",
  "Quel",
  "Bra",
  "Ise",
  "Dun",
  "Fa",
  "Gil",
  "Ner",
  "Ost",
  "Pel",
  "Ru",
  "Sil",
  "Tor",
  "Ul",
  "Vor",
  "Wen",
  "Zan",
  "Cal",
  "Ea",
  "Hes",
  "Jor",
  "Ly",
];
const MID = [
  "zek",
  "ven",
  "dra",
  "ri",
  "lo",
  "ma",
  "the",
  "gra",
  "si",
  "ne",
  "ku",
  "ta",
  "ro",
  "li",
  "va",
  "",
];
const END = [
  "rion",
  "zek",
  "mund",
  "nost",
  "reach",
  "holm",
  "ine",
  "ax",
  "ora",
  "et",
  "gard",
  "is",
  "on",
  "ul",
  "ar",
  "wick",
  "mere",
  "dell",
  "ith",
  "ane",
];
const SUFFIX = ["", "", "", "", "", " Reach", " Major", " Minor", " Spindle", " Wheel", " Hollow", " Deep"];

/** Generates unique pronounceable names. */
export class NameGenerator {
  private readonly used = new Set<string>();

  constructor(private readonly rng: Rng) {}

  next(): string {
    for (let attempt = 0; attempt < 50; attempt++) {
      const base = this.rng.pick(START) + this.rng.pick(MID) + this.rng.pick(END);
      const name = base + this.rng.pick(SUFFIX);
      if (!this.used.has(name)) {
        this.used.add(name);
        return name;
      }
    }
    const fallback = `${this.rng.pick(START)}${this.rng.pick(END)}-${this.used.size}`;
    this.used.add(fallback);
    return fallback;
  }
}
