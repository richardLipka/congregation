import { useMemo, useState } from "react";
import type { Game } from "../game";
import { HABITAT_TYPES, HABITAT_TYPE_LABEL, type HabitatType } from "../sim/habitat";
import { apoapsis } from "../sim/kepler";
import { TYPE_COLOR } from "../render/colors";
import { fmtAU, fmtLight } from "./format";
import type { UiState } from "./store";
import { ShipStatus } from "./ShipStatus";
import { MapModeSection } from "./SocietyViews";
import { useTicker } from "./App";

export function SidePanel({
  game,
  ui,
  onFocus,
  onFollowShip,
}: {
  game: Game;
  ui: UiState;
  onFocus: (id: number) => void;
  onFollowShip: () => void;
}) {
  const { world, store } = game;
  const [query, setQuery] = useState("");

  const stats = useMemo(() => {
    const counts = Object.fromEntries(HABITAT_TYPES.map((t) => [t, 0])) as Record<HabitatType, number>;
    world.habitats.forEach((h) => counts[h.type]++);
    const exotic = world.lanes.filter((l) => l.cls !== "disc").length;
    const maxApo = Math.max(...world.lanes.map((l) => apoapsis(l.elements)));
    return { counts, exotic, maxApo };
  }, [world]);
  useTicker(1);
  const st = game.live?.state;
  const population = st ? st.pop.reduce((a, p) => a + p, 0) : null;

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (q.length < 2) return [];
    return world.habitats.filter((h) => h.name.toLowerCase().includes(q)).slice(0, 12);
  }, [query, world]);

  const toggle = (t: HabitatType) =>
    store.set({ visibleTypes: { ...ui.visibleTypes, [t]: !ui.visibleTypes[t] } });

  return (
    <div className="sidepanel panel">
      <ShipStatus game={game} ui={ui} onFollow={onFollowShip} />
      <details className="system">
        <summary>System</summary>
        <dl>
          <dt>Habitats</dt>
          <dd>{world.habitats.length.toLocaleString()}</dd>
          <dt>Orbital lanes</dt>
          <dd>
            {world.lanes.length.toLocaleString()} ({stats.exotic} exotic)
          </dd>
          <dt>Population</dt>
          <dd>{population === null ? "…" : `${(population / 1e9).toFixed(2)} bn`}</dd>
          <dt>Outermost orbit</dt>
          <dd>{fmtAU(stats.maxApo, 2)}</dd>
          <dt>Max comm delay</dt>
          <dd>{fmtLight(stats.maxApo * 2)}</dd>
          <dt>Seed</dt>
          <dd>{world.config.seed}</dd>
        </dl>
      </details>
      <section>
        <h3>Filters</h3>
        {HABITAT_TYPES.map((t) => (
          <label key={t} className="filter">
            <input type="checkbox" checked={ui.visibleTypes[t]} onChange={() => toggle(t)} />
            <span className="dot" style={{ background: TYPE_COLOR[t] }} />
            {HABITAT_TYPE_LABEL[t]}
            <span className="count">{stats.counts[t].toLocaleString()}</span>
          </label>
        ))}
        <label className="filter">
          <input
            type="checkbox"
            checked={ui.showOrbits}
            onChange={() => store.set({ showOrbits: !ui.showOrbits })}
          />
          Orbit lines
        </label>
      </section>
      <MapModeSection game={game} ui={ui} />
      <section>
        <h3>Search</h3>
        <input
          className="search"
          placeholder="Habitat name…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          data-testid="search"
        />
        <ul className="results">
          {results.map((h) => (
            <li key={h.id}>
              <button
                onClick={(e) => (e.shiftKey ? store.set({ rulerTarget: h.id }) : onFocus(h.id))}
                title="Click: focus · Shift+click: measure to"
              >
                <span className="dot" style={{ background: TYPE_COLOR[h.type] }} />
                {h.name}
              </button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
