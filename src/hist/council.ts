import { HEAD_TITLE, HEREDITARY } from "./govern";
import { DAYS_PER_YEAR } from "./calendar";
import { NONE, type HistoryEngine, type Polity } from "./engine";
import { HIST } from "./params";
import { COUNCIL_SEATS, EP, F, O, S, SEAT_SKILL, T } from "./people";
import { COURT, DIPLO } from "./record";
import { G, aggrieve, foundFaction } from "./factions";
import { declareWar, warCouncil } from "./war";
import { newsMonth, rumourOptions } from "./news";
import { expeditionOptions } from "./baubles";
import { stricken } from "./plague";
import { guildOptions } from "./guilds";
import { outlawOptions } from "./outlaws";
import { aiOptions } from "./scholars";
import { courtOptions } from "./court";

/**
 * People and their polities (history-engine-design.md §5, milestone 3): courts, succession, plots, and
 * the monthly council where a ruler chooses what the polity does. Choices are a softmax over
 * utilities shaped by the ruler's traits, goals and opinions, so rulers act in character rather than
 * optimally. War comes with milestone 4; until then rivalry shows as insults, embargoes and demands.
 */

export type Goal = "expand" | "enrich" | "build" | "learn" | "dynasty" | "unite" | "avenge" | "secure";

const YEAR = DAYS_PER_YEAR;

/** Title of a polity's ruler, for the chronicle. */
function title(p: Polity): string {
  return HEAD_TITLE[p.gov];
}

function who(e: HistoryEngine, x: number): string {
  return e.people.name(x);
}

// ------------------------------------------------------------------ founding and offices

/** Found a polity's court: a ruler (with family), council seats and goals. */
export function foundCourt(e: HistoryEngine, p: Polity, home: number): void {
  const P = e.people;
  const r = e.rng;
  const ruler = P.create(e.day, 25 + 30 * r.next(), home, p.id);
  e.living.push(ruler);
  if (r.next() < 0.75) {
    const spouse = marryLocal(e, ruler);
    const kids = Math.floor(r.next() * 4);
    const room = P.age(ruler, e.day) - 18;
    for (let k = 0; k < kids && room > 0; k++) {
      const c = P.create(e.day, room * r.next(), home, p.id, ruler);
      e.living.push(c);
      if (spouse >= 0 && r.next() < 0.5) P.remember(c, spouse, "helped", e.day);
    }
  }
  install(e, p, ruler, 0.65);
  fillSeats(e, p);
}

function marryLocal(e: HistoryEngine, x: number): number {
  const P = e.people;
  const s = P.create(e.day, Math.max(16, P.age(x, e.day) + 6 * e.rng.normal()), P.home[x]!, P.polity[x]!);
  e.living.push(s);
  P.spouse[x] = s;
  P.spouse[s] = x;
  P.office[s] = O.consort;
  return s;
}

/** A person takes the throne. */
function install(e: HistoryEngine, p: Polity, x: number, legitimacy: number): void {
  const P = e.people;
  if (p.regent >= 0) endRegency(e, p, x === p.regent ? COURT.usurped : COURT.regencyEnded);
  p.ruler = x;
  P.office[x] = O.ruler;
  P.polity[x] = p.id;
  for (let k = 0; k < p.seats.length; k++) if (p.seats[k] === x) p.seats[k] = NONE;
  p.legitimacy = legitimacy;
  p.exposed = NONE;
  e.openReign(p, x);
  p.mark = { members: p.members.length, colonies: 0, built: 0, purges: 0, pacts: 0, lost: 0 };
  chooseGoals(e, p);
  p.heir = chooseHeir(e, p);
  if (p.heir >= 0) P.office[p.heir] = O.heir;
  // A union of crowns: the new ruler's consort already rules a hereditary realm.
  const s = P.spouse[x]!;
  if (s >= 0 && HEREDITARY[p.gov]) {
    const q = e.polities.find((o) => o.ended < 0 && o.ruler === s && o.id !== p.id);
    if (q && HEREDITARY[q.gov] && e.rng.next() < 0.5) {
      const n = q.members.length;
      e.closeReign(q, 5);
      for (const h of [...q.members]) e.setOwner(h, p.id);
      P.office[s] = O.consort;
      P.polity[s] = p.id;
      e.diplo.push(e.day, DIPLO.union, p.id, q.id);
      e.event(
        "diplomacy",
        `The crowns are joined: ${who(e, x)} of the ${p.name} and ${who(e, s)} of the ${q.name} unite their realms (${n} habitats)`,
        [p.capital],
        [p.id, q.id],
        [x, s],
      );
    }
  }
}

function chooseGoals(e: HistoryEngine, p: Polity): void {
  const P = e.people;
  const x = p.ruler;
  const has = (t: number) => (P.has(x, t) ? 1 : 0);
  let integ = 0;
  for (const h of p.members) integ += e.integrity[h]!;
  integ /= Math.max(1, p.members.length);
  const grudges = P.grudges(x, e.day);
  const enemy = grudges
    .map((g) => P.polity[g]!)
    .find((q) => q >= 0 && q !== p.id && e.polities[q]!.ended < 0);
  const w: [Goal, number][] = [
    ["expand", 0.3 + 0.6 * has(T.ambitious) + 0.3 * has(T.bold)],
    ["enrich", 0.3 + 0.7 * has(T.greedy)],
    ["build", 0.3 + 0.3 * has(T.generous) + 0.3 * has(T.content) + (1 - integ)],
    ["learn", 0.2 + 0.8 * has(T.curious)],
    ["dynasty", 0.2 + (HEREDITARY[p.gov] ? 0.6 : 0) + 0.2 * has(T.ambitious)],
    ["unite", 0.15 + 0.5 * has(T.charismatic) + 0.3 * has(T.ambitious)],
    ["secure", 0.2 + 0.5 * has(T.cautious) + 0.3 * has(T.paranoid)],
  ];
  if (enemy !== undefined) w.push(["avenge", 0.8 + 0.6 * has(T.wrathful)]);
  p.goals = [];
  for (let k = 0; k < 2; k++) {
    const tot = w.reduce((s, [, v]) => s + v, 0);
    let u = e.rng.next() * tot;
    const i = w.findIndex(([, v]) => (u -= v) < 0);
    const [g] = w.splice(i < 0 ? w.length - 1 : i, 1)[0]!;
    p.goals.push(g);
  }
  p.goalTarget = p.goals.includes("avenge") && enemy !== undefined ? enemy : NONE;
}

/** The heir: in hereditary realms the eldest living child, else the ablest councillor. */
function chooseHeir(e: HistoryEngine, p: Polity): number {
  const P = e.people;
  const x = p.ruler;
  if (x < 0) return NONE;
  if (HEREDITARY[p.gov]) {
    const kids = P.children[x]!.filter((c) => P.alive(c));
    if (kids.length) return kids.reduce((a, b) => (P.born[a]! <= P.born[b]! ? a : b));
    const par = P.parent[x]!;
    if (par >= 0) {
      const sib = P.children[par]!.filter((c) => c !== x && P.alive(c));
      if (sib.length) return sib.reduce((a, b) => (P.born[a]! <= P.born[b]! ? a : b));
    }
    return NONE;
  }
  let best = NONE;
  let bestScore = -Infinity;
  for (const c of p.seats) {
    if (c < 0) continue;
    let s = 0;
    for (let k = 0; k < 5; k++) s += P.skill(c, k);
    s += P.opinion(x, c, e.day) / 5;
    if (s > bestScore) {
      bestScore = s;
      best = c;
    }
  }
  return best;
}

function fillSeats(e: HistoryEngine, p: Polity): void {
  const P = e.people;
  COUNCIL_SEATS.forEach((office, k) => {
    const c = p.seats[k]!;
    if (c >= 0 && P.alive(c) && P.office[c] === office) return;
    // A capable child of the ruler, if of age; otherwise someone new from the capital.
    const skill = SEAT_SKILL[office]!;
    let best = NONE;
    let bestScore = 9;
    const kids = p.ruler >= 0 ? P.children[p.ruler]! : [];
    for (const x of kids) {
      if (!P.alive(x) || P.office[x] !== O.none || P.age(x, e.day) < 18) continue;
      const s = P.skill(x, skill) + P.opinion(p.ruler, x, e.day) / 10;
      if (s > bestScore) {
        bestScore = s;
        best = x;
      }
    }
    if (best < 0) {
      best = P.create(e.day, 28 + 25 * e.rng.next(), p.capital, p.id);
      P.train(best, skill, 5);
      e.living.push(best);
    }
    p.seats[k] = best;
    P.office[best] = office;
    P.polity[best] = p.id;
    if (p.ruler >= 0) P.remember(best, p.ruler, "appointed", e.day);
  });
}

/** Crown a person: a new realm's first ruler (a faction's leader), with a council. */
export function crown(e: HistoryEngine, p: Polity, x: number, legitimacy: number): void {
  install(e, p, x, legitimacy);
  fillSeats(e, p);
}

// ------------------------------------------------------------------ deaths and succession

function epithetFor(e: HistoryEngine, p: Polity, x: number, how: number): void {
  const P = e.people;
  if (P.epithet[x]) return;
  const m = p.mark;
  const reign = (e.day - P.born[x]!) / YEAR;
  const years = p.reignRow >= 0 ? (e.day - e.reigns[p.reignRow + 2]!) / YEAR : 0;
  const grew = p.members.length - m.members;
  let ep = 0;
  if (grew >= Math.max(6, m.members)) ep = EP.great!;
  else if (m.colonies >= 15) ep = EP.sower!;
  else if (m.built >= 2) ep = e.rng.next() < 0.5 ? EP.builder! : EP.restorer!;
  else if (m.purges >= 3) ep = EP.cruel!;
  else if (m.lost >= Math.max(4, 0.4 * m.members) && grew < 0) ep = how === 4 ? EP.lost! : EP.unlucky!;
  else if (m.pacts >= 3) ep = EP.peacemaker!;
  else if (years >= 35) ep = EP.old!;
  else if (reign < 30 && how === 1) ep = EP.young!;
  else if (P.has(x, T.curious) && P.skill(x, S.learning) >= 14) ep = EP.wise!;
  else if (P.has(x, T.honourable) && P.has(x, T.merciful)) ep = EP.just!;
  if (ep && e.rng.next() < 0.7) P.epithet[x] = ep;
}

/** Someone died: their office falls vacant; a ruler's death brings a succession. */
export function death(e: HistoryEngine, x: number, fate: number): void {
  const P = e.people;
  const pol = P.polity[x]!;
  const office = P.office[x]!;
  const p = pol >= 0 ? e.polities[pol]! : null;
  // A ruler may hold more than one crown (a union): every throne falls vacant.
  const thrones = office !== O.none ? e.polities.filter((q) => q.ended < 0 && q.ruler === x) : [];
  {
    if (thrones.length) {
      epithetFor(e, thrones[0]!, x, 1);
      P.kill(x, e.day, fate);
      for (const q of thrones) succession(e, q, fate === F.assassinated ? 3 : 1);
      return;
    }
  }
  P.kill(x, e.day, fate);
  if (p && p.ended < 0) {
    if (p.heir === x) {
      p.heir = chooseHeir(e, p);
      if (p.heir >= 0) P.office[p.heir] = O.heir;
    }
    const k = p.seats.indexOf(x);
    if (k >= 0 && office !== O.none) p.seats[k] = NONE;
  }
}

/** The throne is empty: the heir or the council's choice takes it, unless the court splits. */
function succession(e: HistoryEngine, p: Polity, how: number): void {
  const P = e.people;
  const old = p.ruler;
  e.closeReign(p, how);
  p.ruler = NONE;
  e.noteYear("successions");
  let next = p.heir >= 0 && P.alive(p.heir) ? p.heir : NONE;
  const hereditary = HEREDITARY[p.gov];
  if (!hereditary || next < 0) {
    // Election by the council (or, in a realm with no heir, the strongest councillor takes it).
    let bestScore = -Infinity;
    const cands = [...p.seats.filter((c) => c >= 0 && P.alive(c)), ...(next >= 0 ? [next] : [])];
    for (const c of cands) {
      let s = 0;
      for (let k = 0; k < 5; k++) s += P.skill(c, k);
      for (const v of p.seats) if (v >= 0 && v !== c && P.alive(v)) s += P.opinion(v, c, e.day) / 10;
      if (c === next) s += 8;
      if (s > bestScore) {
        bestScore = s;
        next = c;
      }
    }
  }
  if (next < 0) {
    next = P.create(e.day, 30 + 20 * e.rng.next(), p.capital, p.id);
    e.living.push(next);
  }
  // A rival claimant: an ambitious, able councillor who dislikes the successor.
  let rival = NONE;
  for (const c of p.seats) {
    if (c < 0 || c === next || !P.alive(c)) continue;
    if (!P.has(c, T.ambitious) || P.opinion(c, next, e.day) > -10) continue;
    if (P.skill(c, S.martial) + P.skill(c, S.intrigue) < 16) continue;
    rival = c;
    break;
  }
  const minor = P.age(next, e.day) < 16;
  install(e, p, next, hereditary ? (minor ? 0.45 : 0.7) : 0.6);
  const regent = minor ? appointRegent(e, p, old) : NONE;
  fillSeats(e, p);
  const notable = p.members.length >= 5;
  if (notable) {
    const prev = old >= 0 ? `${who(e, old)} ${how === 3 ? "is assassinated" : "dies"}; ` : "";
    e.event(
      "succession",
      `${prev}${who(e, next)} becomes ${title(p)} of the ${p.name}${regent >= 0 ? `, a child; ${who(e, regent)} rules as regent` : ""}`,
      [p.capital],
      [p.id],
      [next, ...(old >= 0 ? [old] : []), ...(regent >= 0 ? [regent] : [])],
    );
  }
  if (
    rival >= 0 &&
    p.members.length >= HIST.civilMinMembers &&
    e.rng.next() < HIST.civilChance * (minor ? 1.5 : 1) * (1 - p.legitimacy + 0.3)
  )
    civilSplit(e, p, rival);
  // A claimant who does not split the realm may gather partisans at home.
  else if (
    rival >= 0 &&
    P.home[rival]! !== p.capital &&
    e.owner[P.home[rival]!] === p.id &&
    e.rng.next() < 0.3
  ) {
    for (const h of p.members)
      if (e.dvEstimate(P.home[rival]!, h) < HIST.factionDv) aggrieve(e, h, 0.25, G.succession);
    const k = p.seats.indexOf(rival);
    if (foundFaction(e, P.home[rival]!, G.succession, rival) && k >= 0) p.seats[k] = NONE;
  }
}

/**
 * A child takes the throne: the other parent rules for them if of age and at court, otherwise the
 * ablest councillor. Returns the regent.
 */
function appointRegent(e: HistoryEngine, p: Polity, old: number): number {
  const P = e.people;
  const child = p.ruler;
  let regent = NONE;
  const parent = P.parent[child]!;
  const other = parent >= 0 ? (parent === old ? P.spouse[old]! : parent) : NONE;
  // Never someone who holds an office already elsewhere (a ruler of another realm stays its ruler).
  const free = (c: number) => P.office[c] === O.none || (P.polity[c] === p.id && P.office[c] !== O.ruler);
  if (other >= 0 && P.alive(other) && P.age(other, e.day) >= 20 && other !== child && free(other))
    regent = other;
  if (regent < 0) {
    let best = -Infinity;
    for (const c of p.seats) {
      if (c < 0 || !P.alive(c) || !free(c)) continue;
      const s = P.skill(c, S.stewardship) + P.skill(c, S.diplomacy) + P.opinion(c, child, e.day) / 10;
      if (s > best) {
        best = s;
        regent = c;
      }
    }
  }
  if (regent < 0) {
    regent = P.create(e.day, 35 + 20 * e.rng.next(), p.capital, p.id);
    e.living.push(regent);
  }
  const k = p.seats.indexOf(regent);
  if (k >= 0) p.seats[k] = NONE;
  p.regent = regent;
  P.office[regent] = O.regent;
  P.polity[regent] = p.id;
  e.courtLog.push(e.day, COURT.regency, p.id, child, regent, 0);
  return regent;
}

function endRegency(e: HistoryEngine, p: Polity, how: number): void {
  const P = e.people;
  const r = p.regent;
  e.courtLog.push(e.day, how, p.id, p.ruler, r, 0);
  p.regent = NONE;
  if (r >= 0 && P.alive(r) && P.office[r] === O.regent) P.office[r] = O.none;
}

/** Monthly while a regent rules: the child comes of age, or the regent dies and another is named. */
function regencyMonth(e: HistoryEngine, p: Polity): void {
  const P = e.people;
  const x = p.ruler;
  const r = p.regent;
  if (!P.alive(r)) {
    e.courtLog.push(e.day, COURT.regentDied, p.id, x, r, 0);
    p.regent = NONE;
    if (P.age(x, e.day) < 16) appointRegent(e, p, NONE);
    return;
  }
  if (P.age(x, e.day) < 16) return;
  endRegency(e, p, COURT.ofAge);
  if (P.has(r, T.ambitious)) P.remember(r, x, "dismissed", e.day);
  else P.remember(x, r, "helped", e.day);
  if (p.members.length >= 5)
    e.event(
      "regency",
      `${who(e, x)} comes of age and takes the rule of the ${p.name} from the regent ${who(e, r)}`,
      [p.capital],
      [p.id],
      [x, r],
    );
}

/** A claimant takes the far half of the realm and crowns themself. */
function civilSplit(e: HistoryEngine, p: Polity, claimant: number): void {
  const P = e.people;
  const far = [...p.members]
    .filter((h) => h !== p.capital)
    .sort((a, b) => e.dvEstimate(p.capital, b) - e.dvEstimate(p.capital, a));
  const take = far.slice(0, Math.max(1, Math.floor(far.length * (0.3 + 0.3 * e.rng.next()))));
  if (!take.length) return;
  const seat = take.reduce((a, b) => (e.pop[a]! > e.pop[b]! ? a : b));
  const q = e.newPolity(seat, p.id, p.gov);
  for (const h of take) e.setOwner(h, q.id);
  const k = p.seats.indexOf(claimant);
  if (k >= 0) p.seats[k] = NONE;
  install(e, q, claimant, 0.4);
  fillSeats(e, q);
  P.remember(p.ruler, claimant, "insulted", e.day);
  P.remember(claimant, p.ruler, "insulted", e.day);
  p.embargo.add(q.id);
  e.diplo.push(e.day, DIPLO.civilWar, p.id, q.id);
  e.event(
    "secession",
    `${who(e, claimant)} refuses the succession and takes ${take.length} habitats of the ${p.name} as the ${q.name}`,
    take.slice(0, 8),
    [q.id, p.id],
    [claimant, p.ruler],
  );
  if (e.rng.next() < HIST.successionWar) declareWar(e, p, q, "succession");
}

// ------------------------------------------------------------------ the yearly round of lives

export function peopleYear(e: HistoryEngine): void {
  const P = e.people;
  const r = e.rng;
  const day = e.day;
  // Drop the dead from the living list.
  let w = 0;
  for (let k = 0; k < e.living.length; k++) {
    const x = e.living[k]!;
    if (P.alive(x)) e.living[w++] = x;
  }
  e.living.length = w;
  const n = e.living.length;
  // Courts with the long leaf live longer.
  const longLife = new Set<number>();
  for (const a of e.baubles.artifacts) if (a.kind === "long leaf" && a.holder >= 0) longLife.add(a.holder);
  for (let k = 0; k < n; k++) {
    const x = e.living[k]!;
    if (!P.alive(x)) continue;
    if (r.next() < P.mortality(x, day) * (longLife.has(P.polity[x]!) ? 0.5 : 1)) {
      death(e, x, P.age(x, day) > 60 || r.next() < 0.5 ? F.age : F.illness);
      continue;
    }
    const office = P.office[x]!;
    if (office === O.none) {
      // People without office and without close kin in power are no longer followed.
      continue;
    }
    if (SEAT_SKILL[office] !== undefined && r.next() < 0.3) P.train(x, SEAT_SKILL[office]!);
    if ((office === O.ruler || office === O.heir) && P.age(x, day) >= 18) {
      if (P.spouse[x]! < 0 && r.next() < 0.3) marryLocal(e, x);
      const s = P.spouse[x]!;
      const young = Math.min(P.age(x, day), s >= 0 ? P.age(s, day) : 99);
      if (s >= 0 && young <= 45 && r.next() < HIST.fertility) {
        const c = P.create(day, 0, P.home[x]!, P.polity[x]!, x);
        e.living.push(c);
      }
    }
  }
}

// ------------------------------------------------------------------ the council

interface Option {
  u: number;
  run: () => void;
}

/** Monthly council of a polity: offices, plots, and the ruler's one major decision. */
export function council(e: HistoryEngine, p: Polity): void {
  const P = e.people;
  const r = e.rng;
  const day = e.day;
  if (p.ruler < 0 || !P.alive(p.ruler)) {
    succession(e, p, 1);
    if (p.ended >= 0) return;
  }
  if (p.regent >= 0) regencyMonth(e, p);
  // A regent decides for a child ruler.
  const x = p.regent >= 0 ? p.regent : p.ruler;
  const has = (t: number) => (P.has(x, t) ? 1 : 0);
  const goal = (g: Goal) => (p.goals.includes(g) ? 1 : 0);
  newsMonth(e, p);

  // Aggregates.
  let pop = 0;
  let income = 0;
  let integ = 0;
  let loyal = 0;
  let unrest = 0;
  let worst = NONE;
  for (const h of p.members) {
    const n = e.pop[h]!;
    pop += n;
    income += p.tax * n * e.yieldOf(h);
    integ += e.integrity[h]!;
    loyal += e.loyalty[h]!;
    unrest += e.unrest[h]!;
    if (h !== p.capital && (worst < 0 || e.loyalty[h]! < e.loyalty[worst]!)) worst = h;
  }
  const m = Math.max(1, p.members.length);
  p.population = pop;
  p.income = income;
  integ /= m;
  loyal /= m;
  unrest /= m;
  p.treasury = Math.min(p.treasury, 5 * income + 1);
  p.legitimacy += 0.01 * (0.7 + 0.15 * has(T.charismatic) - 0.4 * unrest - p.legitimacy);
  if (p.heir < 0 || !P.alive(p.heir)) {
    p.heir = chooseHeir(e, p);
    if (p.heir >= 0) P.office[p.heir] = O.heir;
  }
  fillSeats(e, p);

  // A financial crash, more likely the more the realm lives by trade.
  if (p.crashUntil <= day && r.next() < (HIST.crashChance / 12) * Math.min(2, p.members.length / 10)) {
    const hit = crash(e, p, NONE);
    if (hit.length >= 3)
      e.event(
        "crash",
        `The markets of the ${p.name} crash, and panic spreads along the trade lanes to ${hit.length - 1} more realms`,
        [p.capital],
        hit.slice(0, 12),
      );
    else if (p.members.length >= 5)
      e.event(
        "crash",
        `The markets of the ${p.name} crash; its merchant houses fail one after another`,
        [p.capital],
        [p.id],
      );
  }

  if (plots(e, p)) return;

  // The ruler's options.
  const opts: Option[] = [{ u: 0.6, run: () => {} }];
  const yearIncome = Math.max(income, 1e-6);
  if (p.driveUntil <= day && p.treasury >= 0.8 * yearIncome)
    opts.push({
      u: 0.2 + 0.35 * has(T.ambitious) - 0.15 * has(T.content) + 0.5 * goal("expand"),
      run: () => {
        p.treasury -= 0.8 * yearIncome;
        p.driveUntil = day + Math.round(10 * YEAR);
      },
    });
  if (p.buildUntil <= day && p.treasury >= yearIncome)
    opts.push({
      u: 0.1 + 1.2 * (1 - integ) + 0.5 * goal("build") + 0.1 * has(T.generous),
      run: () => {
        p.treasury -= yearIncome;
        p.buildUntil = day + Math.round(8 * YEAR);
        p.mark.built++;
      },
    });
  if (p.academyUntil <= day && p.treasury >= yearIncome)
    opts.push({
      u:
        0.05 +
        0.35 * has(T.curious) -
        0.2 * has(T.traditional) +
        0.5 * goal("learn") +
        seatSkill(e, p, O.scholar) / 40,
      run: () => {
        p.treasury -= yearIncome;
        p.academyUntil = day + Math.round(10 * YEAR);
      },
    });
  if (p.reliefUntil <= day && unrest > 0.15 && p.treasury >= 0.5 * yearIncome)
    opts.push({
      u:
        2.5 * unrest +
        0.3 * has(T.merciful) +
        0.2 * has(T.generous) -
        0.3 * has(T.cruel) -
        0.2 * has(T.greedy),
      run: () => {
        p.treasury -= 0.5 * yearIncome;
        p.reliefUntil = day + Math.round(2 * YEAR);
        for (const h of p.members) e.unrest[h] = e.unrest[h]! * 0.7;
      },
    });
  if (p.tax < 0.3)
    opts.push({
      u:
        0.05 +
        0.35 * has(T.greedy) +
        (p.treasury < yearIncome ? 0.2 : 0) -
        1.5 * unrest -
        0.2 * has(T.generous),
      run: () => (p.tax = Math.min(0.3, p.tax + 0.03)),
    });
  if (p.tax > 0.04)
    opts.push({
      u: 2 * unrest + 0.5 * (1 - loyal) + 0.25 * has(T.generous) - 0.3 * has(T.greedy) - 0.15,
      run: () => (p.tax = Math.max(0.02, p.tax - 0.03)),
    });
  // Let a restless far habitat go in peace.
  if (worst >= 0 && e.loyalty[worst]! < 0.3)
    opts.push({
      u:
        0.05 +
        0.3 * has(T.merciful) +
        0.2 * has(T.content) -
        0.4 * has(T.ambitious) +
        (0.3 - e.loyalty[worst]!),
      run: () => grantFreedom(e, p, worst),
    });
  // Purge a plotter the spymaster found, or (if paranoid) the least loyal councillor.
  const suspect = p.exposed >= 0 && P.alive(p.exposed) ? p.exposed : leastLoyal(e, p);
  if (suspect >= 0)
    opts.push({
      u:
        (p.exposed === suspect ? 1.2 : 0) +
        0.3 * has(T.paranoid) +
        0.2 * has(T.cruel) -
        0.3 * has(T.merciful) -
        0.15,
      run: () => purge(e, p, suspect),
    });
  diplomacyOptions(e, p, opts, has, goal);
  warCouncil(e, p, opts, has, p.goalTarget, yearIncome);
  rumourOptions(e, p, opts, has);
  expeditionOptions(e, p, opts, has, yearIncome);
  guildOptions(e, p, opts, has, yearIncome);
  outlawOptions(e, p, opts, has, yearIncome);
  aiOptions(e, p, opts, has, yearIncome);
  courtOptions(e, p, opts, has, goal, yearIncome);
  // Quarantine the stricken habitats: no trade in or out, and angry people.
  const sick = stricken(e, p);
  if (sick > 0 && p.quarantineUntil < day)
    opts.push({
      u: -0.2 + (3 * sick) / m + 0.3 * has(T.paranoid) + 0.2 * has(T.cautious) - 0.2 * has(T.greedy),
      run: () => {
        p.quarantineUntil = day + 365;
        for (const h of p.members) if (e.plagues.active.has(h)) e.unrest[h] = e.unrest[h]! + 0.1;
      },
    });
  if (p.ended >= 0) return;

  // Softmax: cautious rulers choose sharply, bold ones more on a whim.
  const temp = HIST.temperature * (has(T.cautious) ? 0.6 : 1) * (has(T.bold) ? 1.5 : 1);
  let tot = 0;
  const wts = opts.map((o) => {
    const v = Math.exp(o.u / temp);
    tot += v;
    return v;
  });
  let u = r.next() * tot;
  for (let k = 0; k < opts.length; k++) {
    u -= wts[k]!;
    if (u < 0) {
      opts[k]!.run();
      return;
    }
  }
}

/**
 * A crash: wealth halves and trade slumps for years. Partners that lived by trade with the crashed
 * realm may crash in turn, so a crash can become a depression across the system. Returns the realms hit.
 */
function crash(e: HistoryEngine, first: Polity, from: number): number[] {
  const day = e.day;
  const hit: number[] = [];
  const queue: [Polity, number][] = [[first, from]];
  while (queue.length && hit.length < 400) {
    const [p] = queue.shift()!;
    if (p.crashUntil > day || p.ended >= 0) continue;
    p.crashUntil = day + Math.round(HIST.crashYears * (0.5 + e.rng.next()) * YEAR);
    hit.push(p.id);
    for (const h of p.members) {
      e.wealth[h] = e.wealth[h]! * 0.5;
      e.unrest[h] = e.unrest[h]! + 0.1;
    }
    const partners = partnersOf(e, p.id);
    let total = 0;
    for (const [, v] of partners) total += v;
    for (const [q, v] of partners) {
      const o = e.polities[q]!;
      if (o.ended >= 0 || o.crashUntil > day) continue;
      let theirs = 0;
      for (const [, w] of partnersOf(e, q)) theirs += w;
      // The more of its trade went to the crashed realm, the likelier the panic spreads.
      if (e.rng.next() < HIST.crashContagion * Math.min(1, v / Math.max(theirs, 1e-9)) * (total > 0 ? 1 : 0))
        queue.push([o, p.id]);
    }
  }
  return hit;
}

function seatSkill(e: HistoryEngine, p: Polity, office: number): number {
  const k = COUNCIL_SEATS.indexOf(office as (typeof COUNCIL_SEATS)[number]);
  const c = k >= 0 ? p.seats[k]! : NONE;
  return c >= 0 ? e.people.skill(c, SEAT_SKILL[office]!) : 0;
}

function leastLoyal(e: HistoryEngine, p: Polity): number {
  const P = e.people;
  let worst = NONE;
  let low = -20;
  for (const c of p.seats) {
    if (c < 0 || !P.alive(c)) continue;
    const o = P.opinion(c, p.ruler, e.day);
    if (o < low) {
      low = o;
      worst = c;
    }
  }
  return worst;
}

/** Plots against the ruler grow in the dark; the spymaster may find them. Returns true on a coup. */
function plots(e: HistoryEngine, p: Polity): boolean {
  const P = e.people;
  const r = e.rng;
  const spy = seatSkill(e, p, O.spymaster);
  for (const c of [...p.seats, p.heir, p.regent]) {
    if (c < 0 || !P.alive(c) || c === p.ruler) continue;
    const o = P.opinion(c, p.ruler, e.day);
    const schemer = P.has(c, T.ambitious) || P.has(c, T.treacherous);
    if (o < 0 && schemer)
      P.plot[c] = P.plot[c]! + HIST.plotGrowth * ((10 - o) / 40) * (0.5 + P.skill(c, S.intrigue) / 10);
    else P.plot[c] = P.plot[c]! * 0.9;
    if (P.plot[c]! > 0.2 && p.exposed !== c && r.next() < HIST.plotDiscovery * (spy / 10)) {
      p.exposed = c;
      if (p.members.length >= 5)
        e.event(
          "plot",
          `The spymaster of the ${p.name} uncovers a plot by ${who(e, c)}`,
          [p.capital],
          [p.id],
          [c, p.ruler],
        );
    }
    if (P.plot[c]! >= 1) {
      P.plot[c] = 0;
      strike(e, p, c, spy);
      return true;
    }
  }
  return false;
}

/** A plotter strikes: a coup if ambitious, otherwise an assassination for the heir's sake. */
function strike(e: HistoryEngine, p: Polity, c: number, spy: number): void {
  const P = e.people;
  const r = e.rng;
  const ruler = p.ruler;
  const odds = 0.5 + (P.skill(c, S.intrigue) - spy) / 40 - (p.exposed === c ? 0.3 : 0);
  const notable = p.members.length >= 3;
  if (r.next() > odds) {
    death(e, c, F.executed);
    if (notable)
      e.event(
        "plot",
        `${who(e, c)} moves against ${who(e, ruler)} of the ${p.name}, fails and is executed`,
        [p.capital],
        [p.id],
        [c, ruler],
      );
    return;
  }
  e.noteYear("coups");
  if (!P.has(c, T.ambitious)) {
    if (notable)
      e.event(
        "coup",
        `${who(e, ruler)} of the ${p.name} is assassinated in a plot led by ${who(e, c)}`,
        [p.capital],
        [p.id],
        [ruler, c],
      );
    for (const k of P.children[ruler]!) P.remember(k, c, "killedKin", e.day);
    death(e, ruler, F.assassinated);
    return;
  }
  // Coup: the ruler is killed or exiled, the plotter takes the throne.
  epithetFor(e, p, ruler, 2);
  const killed = P.has(c, T.cruel) || r.next() < 0.5;
  e.closeReign(p, 2);
  for (const k of P.children[ruler]!) P.remember(k, c, killed ? "killedKin" : "purgedKin", e.day);
  if (killed) P.kill(ruler, e.day, F.coup);
  else {
    p.ruler = NONE;
    e.vacate(ruler);
  }
  const k = p.seats.indexOf(c);
  if (k >= 0) p.seats[k] = NONE;
  if (p.heir === c) p.heir = NONE;
  install(e, p, c, 0.3);
  P.epithet[c] = r.next() < 0.5 ? EP.usurper! : 0;
  fillSeats(e, p);
  if (notable)
    e.event(
      "coup",
      `${who(e, c)} seizes the ${p.name} in a coup; ${who(e, ruler)} is ${killed ? "killed" : "driven into exile"}`,
      [p.capital],
      [p.id],
      [c, ruler],
    );
}

function purge(e: HistoryEngine, p: Polity, c: number): void {
  const P = e.people;
  const cruel = P.has(p.ruler, T.cruel) || e.rng.next() < 0.3;
  p.mark.purges++;
  const kin = [...P.children[c]!, P.spouse[c]!].filter((k) => k >= 0 && P.alive(k));
  for (const k of kin) P.remember(k, p.ruler, "purgedKin", e.day);
  if (p.exposed === c) p.exposed = NONE;
  if (cruel) {
    if (p.members.length >= 5)
      e.event(
        "plot",
        `${who(e, p.ruler)} of the ${p.name} has ${who(e, c)} executed`,
        [p.capital],
        [p.id],
        [p.ruler, c],
      );
    death(e, c, F.executed);
  } else {
    P.remember(c, p.ruler, "dismissed", e.day);
    const k = p.seats.indexOf(c);
    if (k >= 0) p.seats[k] = NONE;
    if (p.heir === c) p.heir = NONE;
    P.office[c] = O.none;
    P.plot[c] = 0;
  }
}

function grantFreedom(e: HistoryEngine, p: Polity, h: number): void {
  const before = e.polities.length;
  e.secede(h, true);
  const q = e.polities[before];
  if (!q) return;
  // Parted in peace: allies, and grateful.
  e.events[e.events.length - 1]!.text = `The ${p.name} grants ${e.hname(h)} its freedom as the ${q.name}`;
  e.events[e.events.length - 1]!.kind = "diplomacy";
  p.embargo.delete(q.id);
  if (q.ruler >= 0) e.people.remember(q.ruler, p.ruler, "gaveFreedom", e.day);
  p.deals.set(q.id, e.day);
  q.deals.set(p.id, e.day);
  e.diplo[e.diplo.length - 3] = DIPLO.freed;
  if (p.allies.size < HIST.maxAllies) {
    p.allies.add(q.id);
    q.allies.add(p.id);
    e.diplo.push(e.day, DIPLO.alliance, p.id, q.id);
  }
}

// ------------------------------------------------------------------ diplomacy

let partnerCache: { src: Map<number, number>; by: Map<number, [number, number][]> } | null = null;

/** The polities a polity traded with last year, most trade first. */
export function partnersOf(e: HistoryEngine, p: number): [number, number][] {
  if (!partnerCache || partnerCache.src !== e.lastContacts) {
    const by = new Map<number, [number, number][]>();
    for (const [key, v] of e.lastContacts) {
      const a = Math.floor(key / 1048576);
      const b = key % 1048576;
      if (!by.has(a)) by.set(a, []);
      if (!by.has(b)) by.set(b, []);
      by.get(a)!.push([b, v]);
      by.get(b)!.push([a, v]);
    }
    for (const l of by.values()) l.sort((x, y) => y[1] - x[1]);
    partnerCache = { src: e.lastContacts, by };
  }
  return partnerCache.by.get(p) ?? [];
}

function diplomacyOptions(
  e: HistoryEngine,
  p: Polity,
  opts: Option[],
  has: (t: number) => number,
  goal: (g: Goal) => number,
): void {
  const P = e.people;
  const r = e.rng;
  const x = p.ruler;
  const day = e.day;
  let total = 0;
  const partners = partnersOf(e, p.id).filter(([q]) => e.polities[q]!.ended < 0 && e.polities[q]!.ruler >= 0);
  for (const [, v] of partners) total += v;
  const near = partners.slice(0, 4);
  if (p.goalTarget >= 0 && e.polities[p.goalTarget]!.ended < 0 && !near.some(([q]) => q === p.goalTarget))
    near.push([p.goalTarget, 0]);
  for (const [qi, v] of near) {
    const q = e.polities[qi]!;
    if (q.ended >= 0 || q.ruler < 0) continue;
    const y = q.ruler;
    const op = P.opinion(x, y, day);
    const back = P.opinion(y, x, day);
    const share = total > 0 ? v / total : 0;
    const dip = P.skill(x, S.diplomacy) / 50;
    const hasY = (t: number) => (P.has(y, t) ? 1 : 0);
    const enemy = p.goalTarget === qi ? 1 : 0;
    // Years pass between dealings with the same polity.
    if (day - (p.deals.get(qi) ?? -1e9) < HIST.dealYears * YEAR) continue;
    const notable = p.members.length + q.members.length >= 20;
    const dealt = () => {
      p.deals.set(qi, day);
      q.deals.set(p.id, day);
    };
    const log = (kind: number) => {
      e.diplo.push(day, kind, p.id, q.id);
      dealt();
    };
    if (
      !p.allies.has(qi) &&
      !p.embargo.has(qi) &&
      !q.embargo.has(p.id) &&
      p.allies.size < HIST.maxAllies &&
      q.allies.size < HIST.maxAllies
    )
      opts.push({
        u:
          op / 100 +
          0.2 * has(T.trusting) -
          0.2 * has(T.paranoid) +
          0.4 * goal("unite") +
          dip -
          0.6 * enemy -
          0.1,
        run: () => {
          if (back / 100 + 0.15 * hasY(T.trusting) - 0.2 * hasY(T.paranoid) + 0.3 * r.next() < 0.3) {
            P.remember(x, y, "insulted", day);
            dealt();
            return;
          }
          p.allies.add(qi);
          q.allies.add(p.id);
          p.pacts.add(qi);
          q.pacts.add(p.id);
          p.mark.pacts++;
          P.remember(x, y, "allied", day);
          P.remember(y, x, "allied", day);
          log(DIPLO.alliance);
          if (notable)
            e.event(
              "diplomacy",
              `The ${p.name} and the ${q.name} swear an alliance`,
              [p.capital, q.capital],
              [p.id, qi],
              [x, y],
            );
        },
      });
    if (!p.pacts.has(qi) && !p.embargo.has(qi))
      opts.push({
        u: 0.05 + share + 0.3 * has(T.greedy) + 0.4 * goal("enrich") + op / 200 - 0.6 * enemy,
        run: () => {
          if (back / 150 + 0.25 * hasY(T.greedy) + 0.4 * r.next() < 0.2) return dealt();
          p.pacts.add(qi);
          q.pacts.add(p.id);
          p.mark.pacts++;
          P.remember(y, x, "helped", day);
          log(DIPLO.pact);
        },
      });
    // A dynastic marriage between the rulers' children.
    const mine = P.children[x]!.find((c) => P.alive(c) && P.spouse[c]! < 0 && P.age(c, day) >= 16);
    const theirs = P.children[y]!.find((c) => P.alive(c) && P.spouse[c]! < 0 && P.age(c, day) >= 16);
    if (mine !== undefined && theirs !== undefined)
      opts.push({
        u: 0.05 + 0.5 * goal("dynasty") + 0.2 * goal("unite") + op / 150 - 0.6 * enemy,
        run: () => {
          if (back < -10 || r.next() < 0.3) return dealt();
          P.spouse[mine] = theirs;
          P.spouse[theirs] = mine;
          P.remember(x, y, "married", day);
          P.remember(y, x, "married", day);
          // The marriage seals an alliance if both have room for one.
          if (p.allies.size < HIST.maxAllies && q.allies.size < HIST.maxAllies) {
            p.allies.add(qi);
            q.allies.add(p.id);
            log(DIPLO.marriage);
          } else log(DIPLO.marriageOnly);
          if (notable)
            e.event(
              "diplomacy",
              `${who(e, mine)} of the ${p.name} marries ${who(e, theirs)} of the ${q.name}`,
              [p.capital, q.capital],
              [p.id, qi],
              [mine, theirs],
            );
        },
      });
    if (!p.embargo.has(qi) && (op < -15 || enemy || has(T.wrathful)))
      opts.push({
        u: -op / 150 + 0.3 * has(T.wrathful) + 0.6 * enemy - 0.2 * has(T.patient) - 0.5 * share - 0.15,
        run: () => {
          const broke = p.allies.has(qi) || p.pacts.has(qi);
          for (const [a, b] of [
            [p, q],
            [q, p],
          ] as const) {
            a.allies.delete(b.id);
            a.pacts.delete(b.id);
          }
          p.embargo.add(qi);
          P.remember(y, x, broke ? "brokePact" : "insulted", day);
          if (broke) {
            p.legitimacy -= P.has(x, T.honourable) ? 0.1 : 0.03;
            log(DIPLO.allianceBroken);
          }
          log(DIPLO.embargo);
          if (notable)
            e.event(
              "diplomacy",
              `${who(e, x)} of the ${p.name} ${broke ? "breaks with" : "closes the ports to"} the ${q.name}${broke ? " and closes the ports to its ships" : ""}`,
              [p.capital, q.capital],
              [p.id, qi],
              [x, y],
            );
        },
      });
    else if (p.embargo.has(qi))
      opts.push({
        u: op / 100 + 0.2 * has(T.patient) + 0.2 * has(T.greedy) - 0.4 * enemy - 0.1,
        run: () => {
          p.embargo.delete(qi);
          log(DIPLO.embargoLifted);
        },
      });
    // Demand that a small neighbour submits.
    if (q.members.length <= 3 && q.population * 5 < p.population && p.members.length >= 3)
      opts.push({
        u:
          0.35 * has(T.ambitious) +
          0.2 * has(T.bold) -
          0.25 * has(T.honourable) +
          0.3 * (goal("expand") + goal("unite")) -
          (p.allies.has(qi) ? 0.25 : 0) -
          0.2,
        run: () => demand(e, p, q),
      });
  }
}

/** A strong polity demands that a small one submits; it may yield or refuse. */
function demand(e: HistoryEngine, p: Polity, q: Polity): void {
  const P = e.people;
  const x = p.ruler;
  const y = q.ruler;
  const day = e.day;
  const hasY = (t: number) => (P.has(y, t) ? 1 : 0);
  const weak = Math.min(1, p.population / Math.max(1, 20 * q.population));
  p.deals.set(q.id, day);
  q.deals.set(p.id, day);
  const yields =
    0.3 * hasY(T.cautious) +
    0.2 * hasY(T.content) -
    0.3 * hasY(T.bold) -
    0.2 * hasY(T.ambitious) +
    P.opinion(y, x, day) / 150 +
    0.4 * weak +
    0.3 * e.rng.next();
  if (yields < 0.45) {
    P.remember(y, x, "insulted", day);
    P.remember(x, y, "insulted", day);
    e.diplo.push(day, DIPLO.embargo, q.id, p.id);
    q.embargo.add(p.id);
    if (p.members.length >= 5)
      e.event(
        "diplomacy",
        `${who(e, y)} of the ${q.name} refuses to submit to the ${p.name}`,
        [q.capital, p.capital],
        [q.id, p.id],
        [y, x],
      );
    return;
  }
  const n = q.members.length;
  e.closeReign(q, 5);
  for (const h of [...q.members]) {
    e.setOwner(h, p.id);
    e.loyalty[h] = 0.5;
  }
  e.diplo.push(day, DIPLO.annexed, p.id, q.id);
  P.remember(y, x, "annexed", day);
  e.event(
    "annexation",
    `The ${q.name} submits to the ${p.name}${n > 1 ? ` with its ${n} habitats` : ""}; ${who(e, y)} kneels to ${who(e, x)}`,
    [q.capital, p.capital],
    [p.id, q.id],
    [x, y],
  );
  P.polity[y] = p.id;
}
