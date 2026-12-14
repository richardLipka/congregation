import { AU, SUN_GM } from "./sim/constants";
import { ShipController } from "./sim/ship/controller";
import { STARTER_SHIP } from "./sim/ship/spec";
import { Ephemeris } from "./sim/ephemeris";
import { generateWorld, type World, type WorldConfig } from "./sim/generator";
import type { Reach } from "./sim/nav/reach";
import type { HistoryReplay } from "./hist/replay";
import type { LiveHistory } from "./hist/live";
import { welcomeIn } from "./hist/liveState";
import { HISTORY_YEARS, dayOfYear, tOfDay } from "./hist/calendar";
import { createUiStore, type Clock, type Store, type UiState } from "./ui/store";

/** Everything the UI and renderer share: the generated world, its ephemeris, UI state and the clock. */
export interface Game {
  world: World;
  eph: Ephemeris;
  store: Store<UiState>;
  clock: Clock;
  ship: ShipController;
  /** Where the ship can go from here, and through which refuelling stops (computed in the nav worker). */
  reach: Reach | null;
  /** Recorded history of this world (history engine), loaded when the replay is first opened. */
  replay: HistoryReplay | null;
  /**
   * The world of this game: the history engine running live from the start year (in a worker), with
   * its society, markets, merchants and the captain's standing. Null until the record is loaded.
   */
  live: LiveHistory | null;
  /** Where and when the game began: an Occupation year, and the player's home habitat. */
  start: { year: number; home: number };
}

/** Where a new game begins (history-engine-design.md §13): a year of the Occupation and a home habitat. */
export interface GameStart {
  year: number;
  /** Home habitat (−1: the spun cylinder whose orbit is closest to 1 AU). */
  home: number;
}

/** The default home: the spun cylinder whose orbit is closest to 1 AU. */
export function defaultHome(world: World): number {
  let home = 0;
  let bestDa = Infinity;
  world.habitats.forEach((h) => {
    const da = Math.abs(h.elements.a - AU);
    if (h.type === "cylinder" && da < bestDa) {
      bestDa = da;
      home = h.id;
    }
  });
  return home;
}

export function createGame(
  config: Partial<WorldConfig>,
  start: GameStart = { year: HISTORY_YEARS, home: -1 },
  made?: { world: World; eph: Ephemeris },
): Game {
  const world = made?.world ?? generateWorld(config);
  const eph =
    made?.eph ??
    new Ephemeris(
      world.habitats.map((h) => h.elements),
      SUN_GM,
    );
  const home = start.home >= 0 && start.home < world.habitats.length ? start.home : defaultHome(world);
  // The game clock counts from the end of the recorded history: earlier years are negative times.
  const year = Math.min(Math.max(Math.round(start.year), 0), HISTORY_YEARS);
  const t0 = tOfDay(dayOfYear(year));
  const ship = new ShipController(STARTER_SHIP, eph, home, t0);
  const game: Game = {
    world,
    eph,
    store: createUiStore(),
    clock: { t: t0 },
    ship,
    reach: null,
    replay: null,
    live: null,
    start: { year, home },
  };
  // Ports of realms that deeply suspect the captain refuse docking.
  ship.dockGuard = (id) => {
    const s = game.live?.state;
    if (!s || welcomeIn(s, id)) return null;
    return `refused by the ${game.live!.polity(s.owner[id]!)?.name ?? "realm"}`;
  };
  ship.onDocked = (id) => game.live?.act({ kind: "dock", habitat: id });
  // Debug / e2e hook.
  (window as unknown as { __congregation: Game }).__congregation = game;
  return game;
}
