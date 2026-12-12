import { YEAR } from "../constants";
import type { Ephemeris } from "../ephemeris";
import type { World } from "../generator";
import { Fleet, type FleetSnapshot } from "./fleet";
import { Society, type SocietySnapshot } from "./society";

/**
 * A world's stored past: the society after its full history plus the merchant fleet at the start of
 * play. Pregenerated once per world (npm run pregen) and shipped as public/worlds/w{seed}-{count}.json;
 * the game loads it instead of simulating six centuries at startup.
 */
export interface WorldHistory {
  format: 3;
  seed: number;
  count: number;
  society: SocietySnapshot;
  fleet: FleetSnapshot;
}

export const FLEET_SIZE = 1500;

export function historyPath(seed: number, count: number): string {
  return `worlds/w${seed}-${count}.json`;
}

/** Start the merchant fleet half a year before play and sail it up to the start of play (t0). */
export function launchFleet(
  society: Society,
  eph: Ephemeris,
  seed: number,
  size = FLEET_SIZE,
  t0 = 0,
): Fleet {
  const fleet = new Fleet(society, eph, size, seed, t0 - 0.5 * YEAR);
  fleet.warmUp(t0);
  return fleet;
}

/** Run a world's whole history (slow: seconds to a minute) and package it. */
export function generateHistory(world: World, eph: Ephemeris): WorldHistory {
  const society = new Society(world, eph, { seed: world.config.seed });
  society.runHistory();
  const fleet = launchFleet(society, eph, world.config.seed);
  return {
    format: 3,
    seed: world.config.seed,
    count: world.habitats.length,
    society: society.toSnapshot(),
    fleet: fleet.toSnapshot(),
  };
}

/** Rebuild society and fleet from a stored history. Throws if it belongs to another world. */
export function restoreHistory(
  world: World,
  eph: Ephemeris,
  h: WorldHistory,
): { society: Society; fleet: Fleet } {
  if (h.format !== 3 || h.seed !== world.config.seed || h.count !== world.habitats.length)
    throw new Error("Stored history is for a different world");
  const society = Society.restore(world, eph, h.society);
  const fleet = Fleet.restore(society, eph, h.fleet);
  return { society, fleet };
}
