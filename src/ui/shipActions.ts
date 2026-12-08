import type { Game } from "../game";
import type { FlightPlan } from "../sim/ship/plan";

/** Apply a plan change to the ship and make React re-render. */
export function updatePlan(game: Game, fn: (plan: FlightPlan) => FlightPlan): void {
  game.ship.setPlan(fn(game.ship.plan));
  bump(game);
}

export function bump(game: Game): void {
  game.store.set({ shipVersion: game.store.get().shipVersion + 1 });
}
