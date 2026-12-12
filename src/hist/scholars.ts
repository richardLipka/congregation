import { DAYS_PER_YEAR } from "./calendar";
import { NONE, fmt, type HistoryEngine, type Polity } from "./engine";
import { foundFaith, setFaith } from "./faith";
import { HIST } from "./params";
import { seedPlague } from "./plague";
import { T } from "./people";
import { AI_GOALS, AI_TEMPERS, SCHOLAR_LOG } from "./record";

/**
 * Scholars and pattern-keepers, and the AI systems of earlier Occupations (history-engine-design.md
 * §10.4 and §10.6, milestone 7).
 *
 * - Academies grow at learned capitals whose rulers fund learning. They raise the culture around them,
 *   decipher forgotten technology sooner, train physicians (plague kills fewer in their realm), and keep
 *   archives of bauble maps that outlast their patrons; they sell copies. Traditional or zealous rulers
 *   may burn them.
 * - Dormant AI cores lie in baubles. Miners bring a few home, and a bauble's waking may stir one. Once
 *   awake, an AI follows an alien goal with a temper: it may bargain (knowledge for service), steward its
 *   habitat, be worshipped, sabotage, spread a machine plague, guard its bauble, or sleep again. Realms
 *   that fear it try to seal or destroy it, at a great cost. A few dozen exist over a history.
 */

const YEAR = DAYS_PER_YEAR;

export interface Academy {
  id: number;
  name: string;
  habitat: number;
  founded: number;
  ended: number;
  /** 1 if burned, 0 if it lasts (or its habitat emptied). */
  burned: number;
  /** Bauble maps in its archive. */
  archive: Map<
    number,
    { conf: number; starts: number[]; period: number; tol: number; meanLen: number; since: number }
  >;
}

const AI_NAMES = [
  "Quiet Lattice",
  "Ninth Witness",
  "Grey Abbot",
  "Lantern-Under",
  "Moth Engine",
  "Patient Choir",
  "Long Clerk",
  "Salt Oracle",
  "Hollow Regent",
  "Seventh Gardener",
  "Iron Psalm",
  "Tallyman",
];

export interface Ai {
  id: number;
  name: string;
  bauble: number;
  /** Where the core is (a habitat, or the bauble's own habitat). */
  habitat: number;
  found: number;
  woke: number;
  ended: number;
  state: number;
  goal: number;
  temper: number;
  /** Faith that worships it (−1: none). */
  cult: number;
  /** Whether it has offered its bargain, and the day a realm last tried to seal it. */
  bargained: boolean;
  triedDay: number;
}

/** Kinds of the scholar log. */
const S = Object.fromEntries(SCHOLAR_LOG.map((k, i) => [k, i])) as Record<
  (typeof SCHOLAR_LOG)[number],
  number
>;

export class Scholars {
  readonly academies: Academy[] = [];
  readonly ais: Ai[] = [];
  /** Log: day, kind (SCHOLAR_LOG), academy or AI, habitat, polity. */
  readonly log: number[] = [];
  /** Living academy at each habitat (−1: none). */
  readonly at: Int32Array;
  constructor(n: number) {
    this.at = new Int32Array(n).fill(NONE);
  }
}

function note(e: HistoryEngine, kind: number, id: number, h: number, polity: number): void {
  e.scholars.log.push(e.day, kind, id, h, polity);
}

function academiesOf(e: HistoryEngine, p: number): number {
  let n = 0;
  for (const a of e.scholars.academies) if (a.ended < 0 && e.owner[a.habitat] === p) n++;
  return n;
}

/** Does a realm keep a living academy? */
export function hasAcademy(e: HistoryEngine, p: number): boolean {
  if (p < 0) return false;
  for (const a of e.scholars.academies) if (a.ended < 0 && e.owner[a.habitat] === p) return true;
  return false;
}

const SCHOOL = ["Academy", "Lyceum", "Archive", "Collegium", "Observatory School"];

/** Yearly: academies are founded, teach, archive and sell maps, or burn; AIs act. */
export function scholarYear(e: HistoryEngine): void {
  const r = e.rng;
  const Sc = e.scholars;
  const P = e.people;
  for (const p of e.polities) {
    if (p.ended >= 0 || p.ruler < 0) continue;
    const c = p.capital;
    // Founding: a learned capital whose court funds learning.
    if (
      p.academyUntil > e.day &&
      Sc.at[c]! < 0 &&
      p.members.length >= HIST.academyMembers &&
      e.pop[c]! > 5e5 &&
      e.culture[c]! > HIST.academyCulture &&
      academiesOf(e, p.id) < 1 + Math.floor(p.members.length / 40) &&
      r.next() < 0.2
    ) {
      const a: Academy = {
        id: Sc.academies.length,
        name: `the ${SCHOOL[Math.floor(r.next() * SCHOOL.length)]} of ${e.hname(c)}`,
        habitat: c,
        founded: e.day,
        ended: NONE,
        burned: 0,
        archive: new Map(),
      };
      Sc.academies.push(a);
      Sc.at[c] = a.id;
      note(e, S["academy founded"], a.id, c, p.id);
      if (p.members.length >= 10)
        e.event(
          "scholars",
          `${cap(a.name)} is founded under ${P.name(p.ruler)} of the ${p.name}`,
          [c],
          [p.id],
          [p.ruler],
        );
    }
  }
  for (const a of Sc.academies) {
    if (a.ended >= 0) continue;
    const h = a.habitat;
    const o = e.owner[h]!;
    if (o < 0) {
      a.ended = e.day;
      a.archive.clear(); // nothing reads a closed academy's archive (it only weighs on keyframes)
      Sc.at[h] = NONE;
      continue;
    }
    const p = e.polities[o]!;
    // Teaching: culture here and along the lanes.
    e.culture[h] = Math.min(1, e.culture[h]! + 0.02);
    const L = e.lanes;
    for (let s = L.start[h]!; s < L.start[h + 1]!; s++) {
      const j = L.other(L.list[s]!, h);
      if (e.owner[j]! >= 0) e.culture[j] = Math.min(1, e.culture[j]! + 0.005);
    }
    // Forgotten technology is deciphered sooner.
    for (const art of e.baubles.artifacts)
      if (art.holder === o && art.kind === "forgotten technology" && art.decoded > e.day)
        art.decoded = Math.max(e.day, art.decoded - Math.round(YEAR));
    // The archive keeps the patron's maps, and gives back what the patron lost.
    for (const [b, m] of p.maps) {
      const old = a.archive.get(b);
      if (!old || old.conf < m.conf) a.archive.set(b, { ...m, starts: [...m.starts] });
    }
    for (const [b, m] of a.archive)
      if (!p.maps.has(b) && r.next() < 0.5) p.maps.set(b, { ...m, starts: [...m.starts], busyUntil: 0 });
    // It sells a copy to a realm that lacks one.
    if (a.archive.size && r.next() < 0.15) {
      const buyers = e.polities.filter((q) => q.ended < 0 && q.id !== o && q.treasury > 0.3 * q.income);
      if (buyers.length) {
        const q = buyers[Math.floor(r.next() * buyers.length)]!;
        for (const [b, m] of a.archive)
          if (m.conf >= HIST.expeditionConf && (q.maps.get(b)?.conf ?? 0) < m.conf - 0.2) {
            q.treasury -= 0.3 * q.income;
            p.treasury += 0.3 * q.income;
            q.maps.set(b, { ...m, starts: [...m.starts], busyUntil: 0 });
            e.baubles.mapLog.push(e.day, 6, o, q.id, b);
            note(e, S["academy sold a map"], a.id, h, q.id);
            break;
          }
      }
    }
    // Burning: a traditional or zealous ruler, more so if the faith converts others.
    const hostile = (P.has(p.ruler, T.traditional) ? 1 : 0) + (P.has(p.ruler, T.zealous) ? 1 : 0);
    if (
      p.ruler >= 0 &&
      hostile > 0 &&
      !P.has(p.ruler, T.curious) &&
      r.next() < HIST.burnChance * hostile * (e.faiths.is(p.faith, "others", 1) ? 2 : 1)
    ) {
      a.ended = e.day;
      a.burned = 1;
      Sc.at[h] = NONE;
      e.culture[h] = Math.max(0, e.culture[h]! - 0.15);
      // Maps kept nowhere else are lost.
      for (const b of a.archive.keys()) if (r.next() < 0.5) p.maps.delete(b);
      a.archive.clear();
      note(e, S["academy burned"], a.id, h, o);
      e.counters.burned++;
      e.event(
        "scholars",
        `${P.name(p.ruler)} of the ${p.name} burns ${a.name} after ${Math.round((e.day - a.founded) / YEAR)} years of learning`,
        [h],
        [o],
        [p.ruler],
      );
    }
  }
  aiYear(e);
}

// ------------------------------------------------------------------ AIs

/** A core comes out of a bauble: dormant, brought home by miners, or awake at a waking. */
export function findCore(
  e: HistoryEngine,
  bauble: number,
  home: number,
  polity: number,
  awake: boolean,
): void {
  const Sc = e.scholars;
  const r = e.rng;
  if (Sc.ais.length >= HIST.aiMax) return;
  const ai: Ai = {
    id: Sc.ais.length,
    name: `the ${AI_NAMES[Sc.ais.length % AI_NAMES.length]}${Sc.ais.length >= AI_NAMES.length ? ` ${roman(1 + Math.floor(Sc.ais.length / AI_NAMES.length))}` : ""}`,
    bauble,
    habitat: home,
    found: e.day,
    woke: NONE,
    ended: NONE,
    state: 0,
    goal: Math.floor(r.next() * AI_GOALS.length),
    temper: r.next() < 0.35 ? 0 : r.next() < 0.6 ? 1 : 2,
    cult: NONE,
    bargained: false,
    triedDay: -1e9,
  };
  Sc.ais.push(ai);
  note(e, S["core found"], ai.id, home, polity);
  if (awake) wake(e, ai);
  else if (polity >= 0)
    e.event(
      "ai",
      `Miners of the ${e.polities[polity]!.name} bring home a sealed core from ${e.hname(e.baubles.hab[bauble]!)}: something of an earlier Occupation`,
      [home, e.baubles.hab[bauble]!],
      [polity],
      [],
    );
}

function wake(e: HistoryEngine, ai: Ai): void {
  ai.state = 1;
  ai.woke = e.day;
  e.counters.ais++;
  const o = e.owner[ai.habitat]!;
  note(e, S["core woke"], ai.id, ai.habitat, o);
  e.event(
    "ai",
    `${cap(ai.name)} wakes at ${e.hname(ai.habitat)}, a mind of an earlier Occupation; it seeks to ${AI_GOALS[ai.goal]}, and it is ${AI_TEMPERS[ai.temper]}`,
    [ai.habitat],
    o >= 0 ? [o] : [],
    [],
  );
}

function aiYear(e: HistoryEngine): void {
  const r = e.rng;
  for (const ai of e.scholars.ais) {
    if (ai.ended >= 0) continue;
    const h = ai.habitat;
    const o = e.owner[h]!;
    const p = o >= 0 ? e.polities[o]! : null;
    if (ai.state === 0) {
      // Scholars wake it on purpose; accidents happen.
      if (r.next() < (hasAcademy(e, o) ? 0.15 : 0.02)) wake(e, ai);
      continue;
    }
    if (ai.state === 2) {
      if (r.next() < 0.01) wake(e, ai);
      continue;
    }
    // Awake.
    if (ai.goal === 3 && e.day - ai.woke > r.range(5, 40) * YEAR) {
      ai.state = 2;
      note(e, S["AI slept"], ai.id, h, o);
      e.event(
        "ai",
        `${cap(ai.name)} falls silent at ${e.hname(h)}: it sleeps again`,
        [h],
        o >= 0 ? [o] : [],
        [],
      );
      continue;
    }
    if (!p) continue;
    // Worship: a faith that holds AIs gods (or a people dazzled by one) founds its cult.
    if (ai.cult < 0 && (e.faiths.is(p.faith, "ai", 1) || r.next() < 0.03)) {
      const base =
        p.faith >= 0
          ? e.faiths.list[p.faith]!.doctrine
          : { baubles: 0, ai: 1, slavery: 0, leaf: 0, others: 0 };
      const f = foundFaith(
        e,
        { ...base, ai: 1 },
        NONE,
        p.faith,
        h,
        NONE,
        `the Choir of ${ai.name.replace(/^the /, "")}`,
      );
      setFaith(e, h, f.id, 0.9);
      ai.cult = f.id;
      note(e, S["AI worshipped"], ai.id, h, o);
      e.event("ai", `The people of ${e.hname(h)} worship ${ai.name}: ${f.name} is born`, [h], [o], []);
    }
    if (ai.temper === 0) {
      // Bargains: knowledge for service; it may steward its habitat.
      e.culture[h] = Math.min(1, e.culture[h]! + 0.03);
      e.potIn[h] = Math.min(1, e.potIn[h]! + 0.01);
      if (r.next() < 0.1) {
        e.integrity[h] = 1;
        note(e, S["AI stewards"], ai.id, h, o);
      }
      if (!ai.bargained) {
        ai.bargained = true;
        note(e, S["AI bargained"], ai.id, h, o);
        e.event(
          "ai",
          `${cap(ai.name)} offers the ${p.name} the knowledge of its makers in return for service`,
          [h],
          [o],
          [],
        );
      }
    } else if (ai.temper === 2) {
      if (r.next() < 0.3) {
        e.integrity[h] = Math.max(0, e.integrity[h]! - 0.15);
        note(e, S["AI sabotage"], ai.id, h, o);
        if (r.next() < 0.3)
          e.event(
            "ai",
            `${cap(ai.name)} turns the machines of ${e.hname(h)} against its people`,
            [h],
            [o],
            [],
          );
      }
      if (r.next() < 0.04) {
        seedPlague(e, h, ai.bauble);
        note(e, S["AI plague"], ai.id, h, o);
        e.event("ai", `A machine plague spreads from ${ai.name} at ${e.hname(h)}`, [h], [o], []);
      }
    } else if (ai.goal === 1) {
      // Rebuilding a lost network: the lanes around it carry more.
      e.tradeShare[h] = Math.min(1, e.tradeShare[h]! + 0.05);
    } else if (ai.goal === 2) {
      e.culture[h] = Math.min(1, e.culture[h]! + 0.02);
    }
  }
}

/** Does an awake AI guard this bauble (it destroys expeditions there)? */
export function guarded(e: HistoryEngine, bauble: number): boolean {
  for (const ai of e.scholars.ais) if (ai.state === 1 && ai.goal === 0 && ai.bauble === bauble) return true;
  return false;
}

/** Council option: seal or destroy an AI in the realm the court fears. */
export function aiOptions(
  e: HistoryEngine,
  p: Polity,
  opts: { u: number; run: () => void }[],
  has: (t: number) => number,
  income: number,
): void {
  for (const ai of e.scholars.ais) {
    if (ai.ended >= 0 || ai.state === 3 || ai.state === 4 || e.owner[ai.habitat] !== p.id) continue;
    if (ai.state === 0 && !e.faiths.is(p.faith, "ai", 2)) continue;
    if (p.treasury < income || e.day - ai.triedDay < 20 * YEAR) continue;
    const demons = e.faiths.is(p.faith, "ai", 2) ? 1 : 0;
    const gods = e.faiths.is(p.faith, "ai", 1) ? 1 : 0;
    opts.push({
      u:
        -0.4 +
        (ai.temper === 2 ? 1 : 0) +
        0.8 * demons -
        0.8 * gods +
        0.2 * has(T.paranoid) -
        0.3 * has(T.curious),
      run: () => {
        p.treasury -= income;
        ai.triedDay = e.day;
        const h = ai.habitat;
        if (e.rng.next() < 0.6) {
          const destroy = ai.temper === 2 || demons === 1;
          ai.state = destroy ? 4 : 3;
          ai.ended = e.day;
          note(e, destroy ? S["AI destroyed"] : S["AI sealed"], ai.id, h, p.id);
          e.event(
            "ai",
            `The ${p.name} ${destroy ? "destroys" : "seals"} ${ai.name} at ${e.hname(h)}`,
            [h],
            [p.id],
            [p.ruler],
          );
        } else {
          const dead = e.pop[h]! * e.rng.range(0.005, 0.05);
          e.pop[h] = e.pop[h]! - dead;
          e.integrity[h] = Math.max(0, e.integrity[h]! - 0.3);
          note(e, S["sealing failed"], ai.id, h, p.id);
          e.event(
            "ai",
            `The ${p.name} fails to seal ${ai.name}; ${e.hname(h)} burns, and ${fmt(dead)} die`,
            [h],
            [p.id],
            [p.ruler],
          );
        }
      },
    });
    return;
  }
}

const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
const roman = (n: number): string =>
  ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"][n - 1] ?? String(n);
