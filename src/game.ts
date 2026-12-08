import { SUN_GM } from "./sim/constants";
import { Ephemeris } from "./sim/ephemeris";
import { generateWorld, type World, type WorldConfig } from "./sim/generator";
import { createUiStore, type Clock, type Store, type UiState } from "./ui/store";

/** Everything the UI and renderer share: the generated world, its ephemeris, UI state and the clock. */
export interface Game {
  world: World;
  eph: Ephemeris;
  store: Store<UiState>;
  clock: Clock;
}

export function createGame(config: Partial<WorldConfig>): Game {
  const world = generateWorld(config);
  const eph = new Ephemeris(
    world.habitats.map((h) => h.elements),
    SUN_GM,
  );
  const game: Game = { world, eph, store: createUiStore(), clock: { t: 0 } };
  // Debug / e2e hook.
  (window as unknown as { __congregation: Game }).__congregation = game;
  return game;
}
