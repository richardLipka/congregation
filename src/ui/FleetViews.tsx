import type { Game } from "../game";
import { TRAFFIC_COLOR } from "../render/TrafficLayer";
import { formatHistoryDate } from "../hist/calendar";
import { CATEGORY_LABEL, GOODS } from "../hist/goods";
import { standingIn, type LiveShip } from "../hist/liveState";
import type { Standing } from "../hist/reputation";
import { useTicker } from "./App";
import type { UiState } from "./store";

const money = (x: number) => `${x < 0 ? "−" : ""}${Math.round(Math.abs(x) / 1000).toLocaleString()} k`;

/** The captain's standing with a realm, as a compact line with trust and suspicion. */
export function StandingLine({ standing, testId }: { standing: Standing; testId?: string }) {
  return (
    <span className={`standing standing-${standing.label.toLowerCase()}`} data-testid={testId}>
      <b>{standing.label}</b> · trust {Math.round(standing.trust * 100)} % · suspicion{" "}
      {Math.round(standing.suspicion * 100)} %
    </span>
  );
}

/** Merchant ships of the live world docked at or bound for a habitat. */
export function MerchantsSection({ game, id }: { game: Game; id: number }) {
  const ships = game.live?.state?.ships;
  if (!ships) return null;
  const docked = ships.filter((s) => s.at === id);
  const inbound = ships.filter((s) => s.at < 0 && s.to === id);
  if (docked.length === 0 && inbound.length === 0) return null;
  const pick = (ship: number) => game.store.set({ selectedShip: ship, selected: null });
  const list = (xs: LiveShip[]) =>
    xs.slice(0, 4).map((s, k) => (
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
  useTicker(2);
  const st = game.live?.state;
  const ship = st?.ships.find((s) => s.id === ui.selectedShip);
  if (!st || !ship) return null;
  const hs = game.world.habitats;
  const pol = game.live!.polity(ship.polity);
  const sailing = ship.at < 0;
  const place = (id: number) => (
    <button className="link" onClick={() => onFocus(id)}>
      {hs[id]!.name}
    </button>
  );
  const standing = pol && st.captain >= 0 ? standingIn(st, pol.id) : null;
  const days = (d: number) => `${Math.max(0, Math.round(d))} days`;
  // A sail on the instruments, not yet named: only what the instruments give.
  const contact = game.contacts.of(ship.id);
  if (contact && !contact.named)
    return (
      <div className="habitatpanel panel" data-testid="ship-panel">
        <div className="title">
          <span className="dot big" style={{ background: TRAFFIC_COLOR.trade, borderRadius: 2 }} />
          <div>
            <h2 data-testid="ship-name">Unknown sunjammer</h2>
            <div className="subtitle">unidentified · ~{Math.round(contact.sailSeen / 1e6)} km² of sail</div>
          </div>
        </div>
        <div className="actions">
          <button onClick={() => game.store.set({ selectedShip: null })}>✕</button>
        </div>
        <section>
          <dl>
            <dt>Course</dt>
            <dd>
              {place(contact.from)} → {place(contact.to)}
            </dd>
            <dt>Makes port</dt>
            <dd>in {days((contact.arrive - game.clock.t) / 86400)}</dd>
          </dl>
          <p className="hint">Pass close to see her hull, or ask in port.</p>
        </section>
      </div>
    );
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
        {sailing && <button onClick={() => onFocus(ship.to)}>⌖ Destination</button>}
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
          {sailing ? (
            <>
              <dt>Sailing</dt>
              <dd>
                {place(ship.from)} → {place(ship.to)}
              </dd>
              <dt>Arrives</dt>
              <dd>
                {formatHistoryDate(ship.arr)} (in {days(ship.arr - st.day)})
              </dd>
              <dt>Voyage</dt>
              <dd>{days(ship.arr - ship.dep)}</dd>
            </>
          ) : (
            <>
              <dt>Docked at</dt>
              <dd>{place(ship.at)}</dd>
              <dt>Sails</dt>
              <dd>in {days(ship.next - st.day)}</dd>
            </>
          )}
          <dt>Cargo</dt>
          <dd data-testid="ship-cargo">
            {ship.cargo >= 0
              ? `${Math.round(ship.units).toLocaleString()} t of ${GOODS[ship.cargo]!.name} (${CATEGORY_LABEL[GOODS[ship.cargo]!.category].toLowerCase()})`
              : "in ballast"}
          </dd>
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
        {standing && (
          <p className="hint">
            Its flag regards you: <StandingLine standing={standing} />
          </p>
        )}
      </section>
    </div>
  );
}
