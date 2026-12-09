import type { Game } from "../game";
import { DEG, DAY, SUN_GM } from "../sim/constants";
import { HABITAT_TYPE_LABEL } from "../sim/habitat";
import { orbitalPeriod } from "../sim/kepler";
import { formatDuration } from "../sim/time";
import { TYPE_COLOR } from "../render/colors";
import { useTicker } from "./App";
import { fmtAU, fmtG, fmtKm, fmtLight, fmtSci } from "./format";
import type { UiState } from "./store";
import { bump } from "./shipActions";
import { SocietySection } from "./SocietyViews";
import { ReachLine } from "./ReachViews";

const LANE_LABEL = {
  disc: "Main disc",
  inclined: "Inclined (exotic)",
  retrograde: "Retrograde (exotic)",
  eccentric: "Eccentric (exotic)",
};

export function HabitatPanel({
  game,
  ui,
  onFocus,
}: {
  game: Game;
  ui: UiState;
  onFocus: (id: number) => void;
}) {
  useTicker(5);
  const { world, eph, clock, store } = game;
  const h = world.habitats[ui.selected!]!;
  const lane = world.lanes[h.laneId]!;
  const s = eph.stateAt(h.id, clock.t);
  const r = Math.hypot(s.x, s.y, s.z);
  const v = Math.hypot(s.vx, s.vy, s.vz);
  const p = h.physics;
  const el = h.elements;

  let ruler: { d: number; name: string } | null = null;
  if (ui.rulerTarget !== null && ui.rulerTarget !== h.id) {
    const o = eph.stateAt(ui.rulerTarget, clock.t);
    ruler = { d: Math.hypot(o.x - s.x, o.y - s.y, o.z - s.z), name: world.habitats[ui.rulerTarget]!.name };
  }

  return (
    <div className="habitatpanel panel" data-testid="habitat-panel">
      <div className="title">
        <span className="dot big" style={{ background: TYPE_COLOR[h.type] }} />
        <div>
          <h2 data-testid="habitat-name">{h.name}</h2>
          <div className="subtitle">{HABITAT_TYPE_LABEL[h.type]}</div>
        </div>
      </div>
      <div className="actions">
        <button className={ui.follow ? "active" : ""} onClick={() => onFocus(h.id)}>
          ⌖ Follow
        </button>
        <button
          className={game.ship.target === h.id ? "active" : ""}
          onClick={() => {
            game.ship.setTarget(game.ship.target === h.id ? null : h.id);
            bump(game);
          }}
          title="Set as navigation target (T)"
          data-testid="set-target"
        >
          ◎ {game.ship.target === h.id ? "Target" : "Set as target"}
        </button>
        <button onClick={() => store.set({ selected: null, follow: false })}>✕</button>
      </div>
      <DockRow game={game} id={h.id} />
      <ReachLine game={game} ui={ui} id={h.id} onFocus={onFocus} />
      <SocietySection game={game} id={h.id} onFocus={onFocus} />

      <section>
        <h3>Orbit</h3>
        <dl>
          <dt>Lane</dt>
          <dd>{LANE_LABEL[lane.cls]}</dd>
          <dt>Semi-major axis</dt>
          <dd>{fmtAU(el.a)}</dd>
          <dt>Eccentricity</dt>
          <dd>{el.e.toFixed(5)}</dd>
          <dt>Inclination</dt>
          <dd>{(el.i / DEG).toFixed(2)}°</dd>
          <dt>Period</dt>
          <dd>{(orbitalPeriod(el.a, SUN_GM) / DAY).toFixed(1)} d</dd>
          <dt>Sun distance</dt>
          <dd>{fmtAU(r)}</dd>
          <dt>Light from Sun</dt>
          <dd>{fmtLight(r)}</dd>
          <dt>Orbital speed</dt>
          <dd>{(v / 1000).toFixed(2)} km/s</dd>
        </dl>
      </section>

      <section>
        <h3>Habitat</h3>
        <dl>
          <dt>{h.type === "cylinder" ? "Radius" : h.type === "bauble" ? "Field radius" : "Radius"}</dt>
          <dd>{fmtKm(p.radius)}</dd>
          {p.length !== undefined && (
            <>
              <dt>Length</dt>
              <dd>{fmtKm(p.length)}</dd>
            </>
          )}
          {h.type !== "bauble" && (
            <>
              <dt>Surface gravity</dt>
              <dd>{fmtG(p.surfaceGravity)}</dd>
            </>
          )}
          {p.spinPeriod !== undefined && (
            <>
              <dt>Spin period</dt>
              <dd>{p.spinPeriod.toFixed(1)} s</dd>
            </>
          )}
          {p.holeMass !== undefined && (
            <>
              <dt>Swallower mass</dt>
              <dd>{fmtSci(p.holeMass, "kg")}</dd>
              <dt>Event horizon</dt>
              <dd>{fmtSci(p.holeRadius!, "m")}</dd>
            </>
          )}
          <dt>Mass</dt>
          <dd>{fmtSci(p.mass, "kg")}</dd>
          {h.type !== "bauble" && (
            <>
              <dt>Room for</dt>
              <dd>{h.capacity.toLocaleString()} people</dd>
            </>
          )}
        </dl>
      </section>

      <section>
        <h3>Distance</h3>
        {ruler ? (
          <dl data-testid="ruler">
            <dt>To {ruler.name}</dt>
            <dd>{fmtAU(ruler.d)}</dd>
            <dt>Light delay</dt>
            <dd>{formatDuration(ruler.d / 299_792_458)}</dd>
            <dt />
            <dd>
              <button onClick={() => store.set({ rulerTarget: null })}>clear</button>
            </dd>
          </dl>
        ) : (
          <p className="hint">Shift+click another habitat to measure distance and light delay.</p>
        )}
      </section>

      {lane.habitats.length > 1 && (
        <section>
          <h3>Lane mates ({lane.habitats.length - 1})</h3>
          <ul className="results">
            {lane.habitats
              .filter((id) => id !== h.id)
              .map((id) => (
                <li key={id}>
                  <button onClick={() => onFocus(id)}>
                    <span className="dot" style={{ background: TYPE_COLOR[world.habitats[id]!.type] }} />
                    {world.habitats[id]!.name}
                  </button>
                </li>
              ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function DockRow({ game, id }: { game: Game; id: number }) {
  const { ship } = game;
  if (ship.dockedAt === id) return <p className="hint">Your ship is docked here.</p>;
  const check = ship.checkDock(id);
  return (
    <div className="dock-row">
      <span>
        Ship distance {fmtKm(check.distance)} · signal {fmtLight(check.distance)}
      </span>
      <button
        disabled={!check.ok}
        title={check.ok ? "Match velocity and dock" : (check.reason ?? "")}
        onClick={() => {
          ship.dock(id);
          bump(game);
        }}
        data-testid="dock"
      >
        ⚓ Dock{check.ok ? ` (${(check.propellant / 1000).toFixed(1)} t)` : ""}
      </button>
    </div>
  );
}
