import type { Game } from "../game";
import { controlAt } from "../sim/ship/plan";
import { characteristicAcceleration, deltaVRemaining, ionPower, sailAcceleration } from "../sim/ship/spec";
import { norm } from "../sim/ship/vec";
import { useTicker } from "./App";
import { fmtAU, fmtLight } from "./format";
import { bump } from "./shipActions";
import type { UiState } from "./store";

export function ShipStatus({ game, ui, onFollow }: { game: Game; ui: UiState; onFollow: () => void }) {
  useTicker(5);
  const { ship, world, clock } = game;
  const s = ship.state;
  const spec = ship.spec;
  const r = norm(s.r);
  const prop = ship.propellant;
  const control = ship.dockedAt === null ? controlAt(ship.plan, clock.t) : { ion: null, sail: null };
  const target = ship.target !== null ? game.eph.stateAt(ship.target, clock.t) : null;
  const targetDist = target ? Math.hypot(s.r[0] - target.x, s.r[1] - target.y, s.r[2] - target.z) : null;

  return (
    <section data-testid="ship-status">
      <h3>Ship · {spec.name}</h3>
      <div className="ship-state">
        {ship.dockedAt !== null ? (
          <>
            Docked at <b>{world.habitats[ship.dockedAt]!.name}</b>
          </>
        ) : (
          <>In flight</>
        )}
        {control.ion && <span className="badge ion">ION {Math.round(control.ion.throttle * 100)}%</span>}
        {control.sail && <span className="badge sail">SAIL</span>}
        {ship.depleted && <span className="badge warn">NO PROPELLANT</span>}
      </div>
      <div className="propbar" title="Propellant">
        <div style={{ width: `${(prop / spec.propellantCapacity) * 100}%` }} />
      </div>
      <dl>
        <dt>Propellant</dt>
        <dd>
          {(prop / 1000).toFixed(1)} / {(spec.propellantCapacity / 1000).toFixed(0)} t
        </dd>
        <dt>Ion Δv left</dt>
        <dd>{(deltaVRemaining(spec, s.mass) / 1000).toFixed(2)} km/s</dd>
        <dt>Ion accel.</dt>
        <dd>{((spec.ion.thrust / s.mass) * 1000).toFixed(2)} mm/s²</dd>
        <dt>Ion power</dt>
        <dd>{(ionPower(spec.ion) / 1e6).toFixed(0)} MW</dd>
        <dt>Sail a꜀ (1 AU)</dt>
        <dd>{(characteristicAcceleration(spec, s.mass) * 1000).toFixed(2)} mm/s²</dd>
        <dt>Sail here</dt>
        <dd>{(sailAcceleration(spec.sail, s.mass, r) * 1000).toFixed(2)} mm/s²</dd>
        <dt>Sun distance</dt>
        <dd>{fmtAU(r)}</dd>
        <dt>Speed</dt>
        <dd>{(norm(s.v) / 1000).toFixed(2)} km/s</dd>
        {ship.target !== null && targetDist !== null && (
          <>
            <dt>Target</dt>
            <dd>{world.habitats[ship.target]!.name}</dd>
            <dt>Distance</dt>
            <dd>{fmtAU(targetDist)}</dd>
            <dt>Signal delay</dt>
            <dd>{fmtLight(targetDist)}</dd>
          </>
        )}
      </dl>
      <div className="actions">
        <button className={ui.followShip ? "active" : ""} onClick={onFollow} title="Follow ship (G)">
          ⌖ Follow ship
        </button>
        {ship.dockedAt !== null && (
          <button
            onClick={() => {
              ship.refuel();
              bump(game);
            }}
            title="Free until the economy exists (Phase 4)"
          >
            ⛽ Refuel
          </button>
        )}
      </div>
    </section>
  );
}
