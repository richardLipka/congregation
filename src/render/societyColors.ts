import type { HabitatType } from "../sim/habitat";
import type { Reach } from "../sim/nav/reach";
import type { Reputation, StandingLabel } from "../sim/society/reputation";
import type { Society } from "../sim/society/society";
import type { HistoryReplay } from "../hist/replay";
import { TYPE_COLOR } from "./colors";

export type MapMode = "type" | "polity" | "prosperity" | "standing" | "plague" | "reach";

/**
 * Reach map: an ordinal blue ramp, brightest for habitats the ship reaches on the propellant aboard,
 * darker with each refuelling stop on the way; out of reach is the dark surface grey, and ports that
 * refuse the ship are muted orange (warning).
 */
export const REACH_COLOR = {
  direct: "#cce3fd",
  one: "#6aabf1",
  two: "#2370cd",
  more: "#1757ac",
  none: "#2c3542",
  refused: "#94552f",
} as const;

/** Plague map: sick (status orange), recovered (muted blue), untouched (grey). */
export const PLAGUE_COLOR = { sick: "#e76624", immune: "#2a5d96", healthy: "#6b7685" } as const;

/**
 * Diverging scale for the player's standing: suspicion (orange) ← neutral grey → trust (blue), with the
 * extremes the most saturated.
 */
export const STANDING_COLOR: Record<StandingLabel, string> = {
  Honoured: "#338ced",
  Trusted: "#2a5d96",
  Tolerated: "#6b7685",
  Suspected: "#94552f",
  Unwelcome: "#e76624",
};

export interface ColoringOptions {
  /** Show the political map as it was at the start of this Occupation year. */
  viewYear?: number | null;
  reputation?: Reputation;
  t?: number;
  /** Reach estimate for the reach map. */
  reach?: Reach | null;
  /** Ports that refuse the ship (reach map). */
  refused?: (habitat: number) => boolean;
}

/**
 * Categorical slots for the political map (dark-surface steps). The map is an all-pairs view, so it
 * uses at most three hues and folds every other polity into a neutral "other" grey.
 */
export const POLITY_SLOTS = ["#338ced", "#e76624", "#00a888"] as const;
export const OTHER_SETTLED = "#8593a6";
export const UNSETTLED = "#2c3542";

/** Sequential single-hue ramp for prosperity: dark (poor) → bright (prosperous) on the dark map. */
const RAMP = ["#0e3d7e", "#1757ac", "#2370cd", "#338ced", "#6aabf1", "#9dc8f7", "#cce3fd"];
export const PROSPERITY_RAMP = RAMP;

export function rampColor(f: number): string {
  const x = Math.min(Math.max(f, 0), 1) * (RAMP.length - 1);
  const i = Math.min(Math.floor(x), RAMP.length - 2);
  const u = x - i;
  const a = hex(RAMP[i]!);
  const b = hex(RAMP[i + 1]!);
  return `#${a
    .map((c, k) =>
      Math.round(c + (b[k]! - c) * u)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}

function hex(h: string): number[] {
  return [1, 3, 5].map((k) => parseInt(h.slice(k, k + 2), 16));
}

export interface LegendItem {
  label: string;
  color: string;
  polity?: number;
}

export interface MapColoring {
  legend: LegendItem[];
  colorOf: (habitat: number) => string;
}

/** Colours for the current map mode. Political colours are relative to the selected habitat's polity. */
export function mapColoring(
  mode: MapMode,
  society: Society | null,
  types: readonly HabitatType[],
  selected: number | null,
  opts: ColoringOptions = {},
): MapColoring {
  if (mode === "reach") {
    const r = opts.reach;
    const refused = opts.refused ?? (() => false);
    const count = [0, 0, 0, 0, 0];
    const colorOf = (i: number) => {
      if (refused(i)) return REACH_COLOR.refused;
      const k = r ? r.stops[i]! : -1;
      return k < 0
        ? REACH_COLOR.none
        : k === 0
          ? REACH_COLOR.direct
          : k === 1
            ? REACH_COLOR.one
            : k === 2
              ? REACH_COLOR.two
              : REACH_COLOR.more;
    };
    if (r) for (const k of r.stops) count[k < 0 ? 4 : Math.min(k, 3)]!++;
    const n = (k: number) => (r ? ` (${count[k]})` : "");
    return {
      legend: r
        ? [
            { label: `On the propellant aboard${n(0)}`, color: REACH_COLOR.direct },
            { label: `1 refuelling stop${n(1)}`, color: REACH_COLOR.one },
            { label: `2 stops${n(2)}`, color: REACH_COLOR.two },
            { label: `3 or more stops${n(3)}`, color: REACH_COLOR.more },
            { label: `Out of reach${n(4)}`, color: REACH_COLOR.none },
            { label: "Refuses you", color: REACH_COLOR.refused },
          ]
        : [{ label: "Estimating reach…", color: REACH_COLOR.none }],
      colorOf,
    };
  }
  if (mode === "type" || !society) return { legend: [], colorOf: (i) => TYPE_COLOR[types[i]!] };
  const s = society;

  if (mode === "standing" && opts.reputation) {
    const rep = opts.reputation;
    const cache = new Map<number, string>();
    const labels = Object.keys(STANDING_COLOR) as StandingLabel[];
    return {
      legend: [
        ...labels.map((l) => ({ label: l, color: STANDING_COLOR[l] })),
        { label: "Uninhabited", color: UNSETTLED },
      ],
      colorOf: (i) => {
        if (!s.isSettled(i)) return UNSETTLED;
        const p = s.polity[i]!;
        let c = cache.get(p);
        if (!c) cache.set(p, (c = STANDING_COLOR[rep.standing(s, p, opts.t ?? 0).label]));
        return c;
      },
    };
  }

  if (mode === "plague") {
    const names = s.activeEpidemics().map((e) => e.name);
    return {
      legend: [
        { label: names.length ? `Sick (${names.slice(0, 2).join(", ")})` : "Sick", color: PLAGUE_COLOR.sick },
        { label: "Recovered, immune", color: PLAGUE_COLOR.immune },
        { label: "Untouched", color: PLAGUE_COLOR.healthy },
        { label: "Uninhabited", color: UNSETTLED },
      ],
      colorOf: (i) =>
        !s.isSettled(i)
          ? UNSETTLED
          : s.sick[i]! > 0
            ? PLAGUE_COLOR.sick
            : s.immunity[i]! > 0.3
              ? PLAGUE_COLOR.immune
              : PLAGUE_COLOR.healthy,
    };
  }

  if (opts.viewYear !== undefined && opts.viewYear !== null) {
    // The past: who governed what at the start of that year (from the ownership log); the three
    // largest states of the time get colours.
    const owners = s.ownersAt(opts.viewYear);
    const count = new Map<number, number>();
    for (const o of owners) if (o >= 0) count.set(o, (count.get(o) ?? 0) + 1);
    const top = [...count].sort((a, b) => b[1] - a[1]).slice(0, 3);
    const role = new Map<number, string>();
    const legend: LegendItem[] = top.map(([p, n], k) => {
      role.set(p, POLITY_SLOTS[k]!);
      return { label: `${s.polities[p]!.name} (${n})`, color: POLITY_SLOTS[k]!, polity: p };
    });
    legend.push(
      { label: "Other polities", color: OTHER_SETTLED },
      { label: "Uninhabited", color: UNSETTLED },
    );
    return {
      legend,
      colorOf: (i) => (owners[i]! < 0 ? UNSETTLED : (role.get(owners[i]!) ?? OTHER_SETTLED)),
    };
  }

  if (mode === "prosperity") {
    return {
      legend: [
        { label: "Poor", color: RAMP[0]! },
        { label: "Prosperous", color: RAMP[RAMP.length - 1]! },
        { label: "Uninhabited", color: UNSETTLED },
      ],
      colorOf: (i) => (s.isSettled(i) ? rampColor((s.prosperity(i) - 0.2) / 0.65) : UNSETTLED),
    };
  }

  // Political: relative to the selected polity, else the three largest powers.
  const role = new Map<number, string>();
  const legend: LegendItem[] = [];
  const sel = selected !== null && s.isSettled(selected) ? s.polity[selected]! : -1;
  if (sel >= 0) {
    const p = s.polities[sel]!;
    role.set(sel, POLITY_SLOTS[0]);
    legend.push({ label: p.name, color: POLITY_SLOTS[0], polity: sel });
    const enemies = new Set<number>();
    for (const w of s.warsOf(sel))
      for (const q of w.attackers.includes(sel) ? w.defenders : w.attackers) enemies.add(q);
    const allies = s.alliesOf(sel);
    for (const a of allies) role.set(a, POLITY_SLOTS[2]);
    for (const e of enemies) role.set(e, POLITY_SLOTS[1]);
    if (allies.length) legend.push({ label: `Allies (${allies.length})`, color: POLITY_SLOTS[2] });
    if (enemies.size) legend.push({ label: `At war with (${enemies.size})`, color: POLITY_SLOTS[1] });
  } else {
    const top = s
      .livingPolities()
      .sort((a, b) => b.population - a.population)
      .slice(0, 3);
    top.forEach((p, k) => {
      role.set(p.id, POLITY_SLOTS[k]!);
      legend.push({ label: p.name, color: POLITY_SLOTS[k]!, polity: p.id });
    });
  }
  legend.push({ label: "Other polities", color: OTHER_SETTLED }, { label: "Uninhabited", color: UNSETTLED });
  return {
    legend,
    colorOf: (i) => {
      if (!s.isSettled(i)) return UNSETTLED;
      return role.get(s.polity[i]!) ?? OTHER_SETTLED;
    },
  };
}

/**
 * Colours of a recorded history on the replay day: the selected habitat's polity (or the three largest
 * by habitats) in the categorical slots, other polities grey, unsettled dark.
 */
/** Habitats that were settled and are empty again (collapse, famine, flight). */
export const EMPTIED = "#7a3b3b";

export function replayColoring(
  owners: Int32Array,
  names: (polity: number) => string,
  selected: number | null,
  once?: Uint8Array,
): MapColoring {
  const count = new Map<number, number>();
  for (const o of owners) if (o >= 0) count.set(o, (count.get(o) ?? 0) + 1);
  const role = new Map<number, string>();
  const legend: LegendItem[] = [];
  const sel = selected !== null ? owners[selected]! : -1;
  const ranked = [...count].sort((a, b) => b[1] - a[1]).map(([p]) => p);
  const shown = sel >= 0 ? [sel, ...ranked.filter((p) => p !== sel).slice(0, 2)] : ranked.slice(0, 3);
  shown.forEach((p, k) => {
    role.set(p, POLITY_SLOTS[k]!);
    legend.push({ label: `${names(p)} (${count.get(p)})`, color: POLITY_SLOTS[k]!, polity: p });
  });
  if (count.size > shown.length)
    legend.push({ label: `Other polities (${count.size - shown.length})`, color: OTHER_SETTLED });
  let emptied = 0;
  if (once) for (let i = 0; i < owners.length; i++) if (owners[i]! < 0 && once[i]) emptied++;
  if (emptied) legend.push({ label: `Emptied (${emptied})`, color: EMPTIED });
  legend.push({ label: "Unsettled", color: UNSETTLED });
  return {
    legend,
    colorOf: (i) =>
      owners[i]! >= 0 ? (role.get(owners[i]!) ?? OTHER_SETTLED) : once?.[i] ? EMPTIED : UNSETTLED,
  };
}

/** Habitats a realm had never heard of, in "their view" of the replay. */
export const UNHEARD = "#4b3d63";
const FADE_TO = [0x14, 0x1a, 0x24];

/** Mix a colour toward the map's background (0: as is, 1: background). */
function fade(hex: string, f: number): string {
  const v = parseInt(hex.slice(1), 16);
  const c = [(v >> 16) & 255, (v >> 8) & 255, v & 255].map((x, k) => Math.round(x + (FADE_TO[k]! - x) * f));
  return `#${((c[0]! << 16) | (c[1]! << 8) | c[2]!).toString(16).padStart(6, "0")}`;
}

/**
 * "Their view": the map as a realm believed it on the replay day. Habitats are coloured by the owner
 * it last heard of, faded by the age of that news; habitats of realms it had no news of are marked.
 */
export function beliefColoring(
  believed: Int32Array,
  age: Float32Array,
  names: (polity: number) => string,
  focus: number,
): MapColoring {
  const count = new Map<number, number>();
  let unheard = 0;
  let stale = 0;
  for (let i = 0; i < believed.length; i++) {
    const o = believed[i]!;
    if (o >= 0) count.set(o, (count.get(o) ?? 0) + 1);
    if (o === -2) unheard++;
    else if (o >= 0 && age[i]! > 365) stale++;
  }
  const role = new Map<number, string>();
  const legend: LegendItem[] = [];
  const ranked = [...count].sort((a, b) => b[1] - a[1]).map(([p]) => p);
  const shown = [focus, ...ranked.filter((p) => p !== focus).slice(0, 2)].filter((p) => count.has(p));
  shown.forEach((p, k) => {
    role.set(p, POLITY_SLOTS[k]!);
    legend.push({ label: `${names(p)} (${count.get(p)})`, color: POLITY_SLOTS[k]!, polity: p });
  });
  if (count.size > shown.length)
    legend.push({ label: `Other polities (${count.size - shown.length})`, color: OTHER_SETTLED });
  if (stale)
    legend.push({ label: `News over a year old (${stale}, faded)`, color: fade(OTHER_SETTLED, 0.55) });
  if (unheard) legend.push({ label: `Never heard of (${unheard})`, color: UNHEARD });
  legend.push({ label: "Unsettled", color: UNSETTLED });
  return {
    legend,
    colorOf: (i) => {
      const o = believed[i]!;
      if (o === -2) return UNHEARD;
      if (o < 0) return UNSETTLED;
      const c = role.get(o) ?? OTHER_SETTLED;
      const g = age[i]!;
      return g > 30 ? fade(c, Math.min(0.7, g / (5 * 365))) : c;
    },
  };
}

/** The replay map: the truth, or what one realm believed; optionally with plague marked. */
/**
 * Faiths on the replay day: the selected habitat's faith (or the largest three by habitats) in the
 * categorical slots, other faiths grey, unsettled dark.
 */
export function faithColoring(
  faiths: Int32Array,
  owners: Int32Array,
  names: (faith: number) => string,
  selected: number | null,
): MapColoring {
  const count = new Map<number, number>();
  for (let i = 0; i < faiths.length; i++)
    if (owners[i]! >= 0 && faiths[i]! >= 0) count.set(faiths[i]!, (count.get(faiths[i]!) ?? 0) + 1);
  const sel = selected !== null && owners[selected]! >= 0 ? faiths[selected]! : -1;
  const ranked = [...count].sort((a, b) => b[1] - a[1]).map(([f]) => f);
  const shown = sel >= 0 ? [sel, ...ranked.filter((f) => f !== sel).slice(0, 2)] : ranked.slice(0, 3);
  const role = new Map<number, string>();
  const legend: LegendItem[] = shown.map((f, k) => {
    role.set(f, POLITY_SLOTS[k]!);
    return { label: `${names(f)} (${count.get(f) ?? 0})`, color: POLITY_SLOTS[k]! };
  });
  if (count.size > shown.length)
    legend.push({ label: `Other faiths (${count.size - shown.length})`, color: OTHER_SETTLED });
  legend.push({ label: "Unsettled", color: UNSETTLED });
  return {
    legend,
    colorOf: (i) => (owners[i]! >= 0 ? (role.get(faiths[i]!) ?? OTHER_SETTLED) : UNSETTLED),
  };
}

export function replayMapColoring(
  rp: HistoryReplay,
  selected: number | null,
  view: number | null,
  plague = false,
  faith = false,
): MapColoring {
  const names = (p: number) => rp.index.polities[p]?.name ?? "?";
  let c: MapColoring;
  if (faith) {
    const fnames = (f: number) => {
      const n = rp.index.faiths?.[f]?.name ?? "?";
      return n.charAt(0).toUpperCase() + n.slice(1);
    };
    c = faithColoring(rp.faiths(), rp.owners, fnames, selected);
  } else if (view === null) c = replayColoring(rp.owners, names, selected, rp.once);
  else {
    const b = rp.belief(view);
    c = beliefColoring(b.owners, b.age, names, view);
  }
  if (!plague) return c;
  const sick = rp.sick();
  return {
    legend: [{ label: `Plague (${sick.size})`, color: PLAGUE_COLOR.sick }, ...c.legend],
    colorOf: (i) => (sick.has(i) ? PLAGUE_COLOR.sick : c.colorOf(i)),
  };
}
