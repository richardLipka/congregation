import type { Game } from "../game";
import { DAY } from "../sim/constants";
import { routeTo } from "../sim/nav/reach";
import { bump } from "./shipActions";
import type { UiState } from "./store";

/**
 * How the ship can reach a habitat: on the propellant aboard, through refuelling stops (with the stops
 * and a button to sail that voyage), or not at all. Uses the reach estimate kept in game.reach.
 */
export function ReachLine({
  game,
  ui,
  id,
  onFocus,
}: {
  game: Game;
  ui: UiState;
  id: number;
  onFocus?: (id: number) => void;
}) {
  void ui.reachVersion;
  void ui.shipVersion;
  const { ship, world, reach } = game;
  if (ship.dockedAt === id) return null;
  const name = (k: number) => world.habitats[k]!.name;
  const voyage = ship.target !== null && ship.voyage.length > 0 ? [ship.target, ...ship.voyage] : null;
  if (voyage && voyage.includes(id))
    return (
      <p className="reach" data-testid="reach-line">
        Voyage under way: <Stops stops={voyage} name={name} onFocus={onFocus} />
      </p>
    );
  if (!reach) return <p className="reach hint">Estimating reach…</p>;
  const n = reach.stops[id]!;
  const days = Math.round(reach.time[id]! / DAY);
  if (n < 0)
    return (
      <p className="reach warn" data-testid="reach-line">
        Out of reach, even with refuelling stops (or it refuses you).
      </p>
    );
  if (n === 0)
    return (
      <p className="reach" data-testid="reach-line">
        Within reach on the propellant aboard · about {days} d with the wait for a window.
      </p>
    );
  const route = routeTo(reach, id);
  return (
    <p className="reach" data-testid="reach-line">
      Needs {n} refuelling stop{n > 1 ? "s" : ""} · about {days} d:{" "}
      <Stops stops={route} name={name} onFocus={onFocus} />{" "}
      <button
        data-testid="voyage"
        onClick={() => {
          ship.setVoyage(route);
          bump(game);
        }}
        title="Target the first stop; on docking the ship refuels and targets the next"
      >
        Sail via stops
      </button>
    </p>
  );
}

function Stops({
  stops,
  name,
  onFocus,
}: {
  stops: number[];
  name: (k: number) => string;
  onFocus?: (id: number) => void;
}) {
  return (
    <span className="stops">
      {stops.map((k, n) => (
        <span key={k}>
          {n > 0 && " → "}
          {onFocus ? (
            <button className="link" onClick={() => onFocus(k)}>
              {name(k)}
            </button>
          ) : (
            name(k)
          )}
        </span>
      ))}
    </span>
  );
}
