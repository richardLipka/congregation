import { AU, SUN_GM } from "./sim/constants";
import { ShipController } from "./sim/ship/controller";
import { STARTER_SHIP } from "./sim/ship/spec";
import { Ephemeris } from "./sim/ephemeris";
import { generateWorld, type World, type WorldConfig } from "./sim/generator";
import { createUiStore, type Clock, type Store, type UiState } from "./ui/store";

/** Everything the UI and renderer share: the generated world, its ephemeris, UI state and the clock. */
export interface Game {
  world: World;
  eph: Ephemeris;
  store: Store<UiState>;
  clock: Clock;
  ship: ShipController;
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
  const game: Game = { world, eph, store: createUiStore(), clock: { t: 0 }, ship };
  // Debug / e2e hook.
  (window as unknown as { __congregation: Game }).__congregation = game;
  return game;
}
