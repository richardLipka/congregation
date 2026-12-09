import { YEAR } from "../constants";
import type { Society } from "./society";

/**
 * The player's reputation with each polity: trust and suspicion, 0–1, like the polities' regard for
 * each other (docs/society-model.md §6).
 *
 * The baseline is how the polity regards the player's flag (the polity of the home port): its own
 * people are trusted; others pass on half of their trust and suspicion of the flag, and treat the ship
 * as an enemy while at war with it. Deeds add offsets that fade
 * over a few years. Docking at a habitat earns a little of its polity's trust, but polities at war with
 * that host grow suspicious of a ship that trades with their enemy. Ports refuse a ship they suspect
 * much more than they trust.
 */

export type StandingLabel = "Honoured" | "Trusted" | "Tolerated" | "Suspected" | "Unwelcome";

export interface Standing {
  trust: number;
  suspicion: number;
  label: StandingLabel;
  /** Whether its ports let the player dock. */
  welcome: boolean;
}

interface Offset {
  value: number;
  t: number;
}

/** Offsets fade with this time constant. */
const FADE = 3 * YEAR;
/** A port refuses a ship when suspicion exceeds trust by this much (as for merchant ships). */
export const REFUSE_MARGIN = 0.45;

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);

export class Reputation {
  private readonly trust = new Map<number, Offset>();
  private readonly suspicion = new Map<number, Offset>();
  /** Bumped on every change (for the UI). */
  version = 0;

  /** @param homePort the habitat whose polity is the player's flag */
  constructor(readonly homePort: number) {}

  /** The player's flag: the polity governing the home port now (−1 if it is uninhabited). */
  flag(society: Society): number {
    return society.polity[this.homePort]!;
  }

  standing(society: Society, polity: number, t: number): Standing {
    const flag = this.flag(society);
    let trust: number;
    let suspicion: number;
    if (polity === flag) {
      trust = 0.7;
      suspicion = 0.05;
    } else if (flag < 0) {
      trust = 0.3;
      suspicion = 0.3;
    } else {
      // A lone ship carries half of its flag's reputation; at war, it is an enemy ship.
      trust = 0.25 + 0.5 * society.trustOf(polity, flag);
      suspicion = 0.1 + 0.5 * society.suspicionOf(polity, flag);
      if (society.atWar(polity, flag)) suspicion = Math.max(suspicion, 0.8);
    }
    trust = clamp01(trust + this.offset(this.trust, polity, t));
    suspicion = clamp01(suspicion + this.offset(this.suspicion, polity, t));
    const score = trust - suspicion;
    const welcome = suspicion - trust < REFUSE_MARGIN;
    const label: StandingLabel = !welcome
      ? "Unwelcome"
      : score > 0.4
        ? "Honoured"
        : score > 0.15
          ? "Trusted"
          : score > -0.15
            ? "Tolerated"
            : "Suspected";
    return { trust, suspicion, label, welcome };
  }

  /** Whether the ports of the habitat's polity let the player in (uninhabited habitats always do). */
  canDock(society: Society, habitat: number, t: number): boolean {
    const host = society.polity[habitat]!;
    return host < 0 || this.standing(society, host, t).welcome;
  }

  /** The player docked at a habitat. */
  onDock(society: Society, habitat: number, t: number): void {
    const host = society.polity[habitat]!;
    if (host < 0) return;
    this.add(this.trust, host, 0.04, t);
    for (const w of society.warsOf(host)) {
      const enemies = w.attackers.includes(host) ? w.defenders : w.attackers;
      for (const e of enemies) this.add(this.suspicion, e, 0.06, t);
    }
    this.version++;
  }

  private offset(map: Map<number, Offset>, polity: number, t: number): number {
    const o = map.get(polity);
    return o ? o.value * Math.exp(-Math.max(0, t - o.t) / FADE) : 0;
  }

  private add(map: Map<number, Offset>, polity: number, d: number, t: number): void {
    map.set(polity, { value: Math.max(-1, Math.min(1, this.offset(map, polity, t) + d)), t });
  }
}
