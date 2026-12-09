import type { Game } from "../game";
import { TRAFFIC_COLOR } from "../render/TrafficLayer";
import { DAY } from "../sim/constants";
import { formatDuration, formatSimTime } from "../sim/time";
import { CATEGORY_LABEL, GOODS } from "../sim/society/goods";
import type { Standing } from "../sim/society/reputation";
import { useTicker } from "./App";
import type { UiState } from "./store";

const money = (x: number) => `${x < 0 ? "−" : ""}${Math.round(Math.abs(x) / 1000).toLocaleString()} k`;

/** The player's standing with a polity, as a compact line with trust and suspicion. */
export function StandingLine({ standing, testId }: { standing: Standing; testId?: string }) {
  return (
    <span className={`standing standing-${standing.label.toLowerCase()}`} data-testid={testId}>
      <b>{standing.label}</b> · trust {Math.round(standing.trust * 100)} % · suspicion{" "}
      {Math.round(standing.suspicion * 100)} %
    </span>
  );
}

/** Merchant ships docked at or bound for a habitat. */
export function MerchantsSection({ game, id }: { game: Game; id: number }) {
  const fleet = game.fleet;
  if (!fleet) return null;
  const docked = fleet.ships.filter((s) => s.at === id);
  const inbound = fleet.ships.filter((s) => s.voyage?.to === id);
  if (docked.length === 0 && inbound.length === 0) return null;
  const pick = (ship: number) => game.store.set({ selectedShip: ship, selected: null });
  const list = (ships: typeof docked) =>
    ships.slice(0, 4).map((s, k) => (
      <span key={s.id}>
        {k > 0 && ", "}
        <button className="link" onClick={() => pick(s.id)}>
          {s.name}
        </button>
      </span>
    ));
  return (
    <div className="merchants" data-testid="merchants">
      {docked.length > 0 && (
        <div>
          In port: {list(docked)}
          {docked.length > 4 && ` and ${docked.length - 4} more`}
        </div>
      )}
      {inbound.length > 0 && (
        <div>
          Inbound: {list(inbound)}
          {inbound.length > 4 && ` and ${inbound.length - 4} more`}
        </div>
      )}
    </div>
  );
}

/** Info panel of a selected merchant sunjammer. */
export function ShipInfoPanel({
  game,
  ui,
  onFocus,
}: {
  game: Game;
  ui: UiState;
  onFocus: (id: number) => void;
}) {
  useTicker(4);
  const ship = game.fleet?.ships[ui.selectedShip!];
  if (!ship) return null;
  const soc = game.society;
  const hs = game.world.habitats;
  const pol = ship.polity >= 0 ? soc.polities[ship.polity] : undefined;
  const v = ship.voyage;
  const t = game.clock.t;
  const place = (id: number) => (
    <button className="link" onClick={() => onFocus(id)}>
      {hs[id]!.name}
    </button>
  );
  const standing = pol ? game.reputation.standing(soc, pol.id, t) : null;
  return (
    <div className="habitatpanel panel" data-testid="ship-panel">
      <div className="title">
        <span className="dot big" style={{ background: TRAFFIC_COLOR.trade, borderRadius: 2 }} />
        <div>
          <h2 data-testid="ship-name">{ship.name}</h2>
          <div className="subtitle">Merchant sunjammer · {ship.hold.toLocaleString()} t hold</div>
        </div>
      </div>
      <div className="actions">
        {v && <button onClick={() => onFocus(v.to)}>⌖ Destination</button>}
        <button onClick={() => game.store.set({ selectedShip: null })}>✕</button>
      </div>
      <section>
        <dl>
          <dt>Master</dt>
          <dd data-testid="ship-captain">Captain {ship.captain}</dd>
          <dt>Flag</dt>
          <dd>{pol ? pol.name : "none"}</dd>
          <dt>Home port</dt>
          <dd>{place(ship.home)}</dd>
          {v ? (
            <>
              <dt>Sailing</dt>
              <dd>
                {place(v.from)} → {place(v.to)}
              </dd>
              <dt>Arrives</dt>
              <dd>
                {formatSimTime(v.arrive)} (in {formatDuration(Math.max(0, v.arrive - t))})
              </dd>
              <dt>Voyage</dt>
              <dd>{((v.arrive - v.depart) / DAY).toFixed(0)} days</dd>
            </>
          ) : (
            <>
              <dt>Docked at</dt>
              <dd>{ship.at >= 0 ? place(ship.at) : "—"}</dd>
              <dt>Sails</dt>
              <dd>in {formatDuration(Math.max(0, ship.next - t))}</dd>
            </>
          )}
          <dt>Cargo</dt>
          <dd data-testid="ship-cargo">
            {ship.cargo !== null
              ? `${ship.units.toLocaleString()} t of ${GOODS[ship.cargo]!.name} (${CATEGORY_LABEL[GOODS[ship.cargo]!.category].toLowerCase()})`
              : "in ballast"}
          </dd>
          <dt>Accel.</dt>
          <dd>{(ship.accel * 1000).toFixed(2)} mm/s²</dd>
          <dt>Voyages</dt>
          <dd>{ship.voyages}</dd>
          <dt>Rigging</dt>
          <dd
            data-testid="ship-wear"
            title="Sails, rigging and launch wear as the ship flies; it refits with ship parts in port"
          >
            {Math.round((1 - ship.wear) * 100)} % sound · {money(ship.repairs)} spent on parts
          </dd>
          <dt>Ledger</dt>
          <dd>{money(ship.profit)}</dd>
        </dl>
        {ship.plague >= 0 && soc.epidemics[ship.plague] && (
          <p className="warn">☣ Carries the {soc.epidemics[ship.plague]!.name} from a sick port</p>
        )}
        {standing && (
          <p className="hint">
            Its flag regards you: <StandingLine standing={standing} />
          </p>
        )}
      </section>
    </div>
  );
}
