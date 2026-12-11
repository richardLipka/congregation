import { AU, SUN_GM } from "./sim/constants";
import { ShipController } from "./sim/ship/controller";
import { Society } from "./sim/society/society";
import type { Fleet } from "./sim/society/fleet";
import { Reputation } from "./sim/society/reputation";
import { STARTER_SHIP } from "./sim/ship/spec";
import { Ephemeris } from "./sim/ephemeris";
import { generateWorld, type World, type WorldConfig } from "./sim/generator";
import type { Reach } from "./sim/nav/reach";
import type { HistoryReplay } from "./hist/replay";
import { createUiStore, type Clock, type Store, type UiState } from "./ui/store";

/** Everything the UI and renderer share: the generated world, its ephemeris, UI state and the clock. */
export interface Game {
  world: World;
  eph: Ephemeris;
  store: Store<UiState>;
  clock: Clock;
  ship: ShipController;
  /**
   * Society of the Congregation. Replaced at startup by the stored history of this world when one is
   * shipped (public/worlds), otherwise its history is simulated in slices (see useHistory).
   */
  society: Society;
  /** Merchant sunjammers, launched once the history is known. */
  fleet: Fleet | null;
  /** The player's trust and suspicion with each polity. */
  reputation: Reputation;
  /** Where the ship can go from here, and through which refuelling stops (computed in the nav worker). */
  reach: Reach | null;
  /** Recorded history of this world (history engine), loaded when the replay is first opened. */
  replay: HistoryReplay | null;
}

export function createGame(config: Partial<WorldConfig>): Game {
  const world = generateWorld(config);
  const eph = new Ephemeris(
    world.habitats.map((h) => h.elements),
    SUN_GM,
  );
  // Start docked at the spun cylinder whose orbit is closest to 1 AU.
  let home = 0;
  let bestDa = Infinity;
  world.habitats.forEach((h) => {
    const da = Math.abs(h.elements.a - AU);
    if (h.type === "cylinder" && da < bestDa) {
      bestDa = da;
      home = h.id;
    }
  });
  const ship = new ShipController(STARTER_SHIP, eph, home, 0);
  const society = new Society(world, eph);
  const game: Game = {
    world,
    eph,
    store: createUiStore(),
    clock: { t: 0 },
    ship,
    society,
    fleet: null,
    reputation: new Reputation(home),
    reach: null,
    replay: null,
  };
  // Ports of polities that deeply suspect the player refuse docking once the history is known.
  ship.dockGuard = (id, t) => {
    const s = game.society;
    if (s.year < s.config.historyYears || game.reputation.canDock(s, id, t)) return null;
    return `refused by the ${s.polities[s.polity[id]!]!.name}`;
  };
  ship.onDocked = (id, t) => {
    if (game.society.year >= game.society.config.historyYears) game.reputation.onDock(game.society, id, t);
  };
  // Debug / e2e hook.
  (window as unknown as { __congregation: Game }).__congregation = game;
  return game;
}
