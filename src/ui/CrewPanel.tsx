import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import type { Game } from "../game";
import { dayOfT, formatHistoryDate } from "../hist/calendar";
import { boneReach, heardNews, shipNeeds, storesPrice } from "../crewLoop";
import { CREW_TRAITS, candidates, crewing, roleName, type Hand, type HabitatKind } from "../sim/ship/crew";
import { ROLES, ROLE_LABEL, comfortOf, lifeSupport } from "../sim/ship/parts";
import { useTicker } from "./App";
import { fmtAU } from "./format";

const pct = (x: number) => `${Math.round(x * 100)} %`;
const q = (x: number) => `${Math.round(x).toLocaleString()} q`;
const YEAR = 365.25;

/** A share as a short bar. */
function Bar({ value, warn = 0.35 }: { value: number; warn?: number }) {
  return (
    <span className={`crew-bar${value < warn ? " low" : ""}`} title={pct(value)}>
      <span style={{ width: `${Math.max(0, Math.min(1, value)) * 100}%` }} />
    </span>
  );
}

/**
 * The ship's company (ship-systems-design.md §3–4): the hands, their morale and health, the stores and
 * the purse; in port, who is looking for a berth; the augur's readings of the baubles and the news the
 * captain has heard.
 */
export function CrewPanel({
  game,
  onClose,
  onFocus,
}: {
  game: Game;
  onClose: () => void;
  onFocus: (h: number) => void;
}) {
  useTicker(4);
  const [tab, setTab] = useState<"crew" | "hire" | "augur" | "news">("crew");
  const [msg, setMsg] = useState<string | null>(null);
  const { company: c, ship } = game;
  const need = shipNeeds(ship.built);
  const t = need.totals;
  const w = crewing(c.hands, t, need.sailArea, need.plant);
  const life = lifeSupport(t, c.aboard);
  const comfort = comfortOf(t, c.aboard);
  const today = Math.floor(dayOfT(game.clock.t));
  const docked = ship.dockedAt;
  const storeDays = c.storeDays(t);
  const augur = c.hands.filter((h) => h.role === "augur").sort((a, b) => b.craft - a.craft)[0];
  const reach = boneReach(game);

  const body = (
    <div className="panel crew-panel" data-testid="crew-panel">
      <div className="plan-header">
        <h3>Ship's company</h3>
        <span className="sub">
          {c.hands.length} hands and the captain · berths {t.berths}
        </span>
        <div className="tabs" role="tablist">
          {(
            [
              ["crew", "Crew"],
              ["hire", "Hire"],
              ["augur", "Augur"],
              ["news", "News"],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              role="tab"
              aria-selected={tab === k}
              className={tab === k ? "active" : ""}
              onClick={() => setTab(k)}
              data-testid={`crew-tab-${k}`}
            >
              {label}
            </button>
          ))}
        </div>
        <button className="close" onClick={onClose} data-testid="crew-close" title="Close">
          ✕
        </button>
      </div>

      <dl className="crew-summary" data-testid="crew-summary">
        <dt>Purse</dt>
        <dd data-testid="crew-purse">
          {q(c.purse)}
          {c.arrears > 0 && <span className="bad"> · {q(c.arrears)} wages owed</span>}
        </dd>
        <dt>Wages</dt>
        <dd>{q(c.wages())} a month</dd>
        <dt>Morale</dt>
        <dd>
          <Bar value={c.morale()} /> {pct(c.morale())}
        </dd>
        <dt>Stores</dt>
        <dd data-testid="crew-stores">
          {(c.stores / 1000).toFixed(1)} / {(t.stores / 1000).toFixed(1)} t ·{" "}
          {storeDays === Infinity ? "closed loops" : `${Math.floor(storeDays)} days at sea`}
          {!life.airClosed && <span className="sub"> (air from tanks)</span>}
        </dd>
        <dt>Comfort</dt>
        <dd>
          {pct(comfort.comfort)} <span className="sub">({comfort.volume.toFixed(0)} m³ each)</span>
        </dd>
        <dt>Working</dt>
        <dd data-testid="crew-working">
          sail {pct(w.sail)} · drive {pct(w.ion)}
          {w.short.length > 0 && (
            <span className="warn">
              {" "}
              · short of {w.short.map((r) => ROLE_LABEL[r].toLowerCase()).join(", ")}
            </span>
          )}
        </dd>
      </dl>
      {msg && <p className="warn">{msg}</p>}

      {tab === "crew" && (
        <>
          <table className="crew-roster" data-testid="crew-roster">
            <thead>
              <tr>
                <th>Name</th>
                <th>Role</th>
                <th title="Craft in the role, 0–20">Craft</th>
                <th>Age</th>
                <th>Wage</th>
                <th>Morale</th>
                <th>Health</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {c.hands.map((h) => (
                <tr key={h.id} data-testid="crew-hand">
                  <td title={h.traits.join(", ")}>
                    {h.name}
                    {h.traits.length > 0 && <span className="sub"> · {h.traits.join(", ")}</span>}
                  </td>
                  <td>{roleName(h.role)}</td>
                  <td>{h.craft}</td>
                  <td>{Math.floor((today - h.born) / YEAR)}</td>
                  <td>{h.wage}</td>
                  <td>
                    <Bar value={h.morale} />
                  </td>
                  <td>
                    <Bar value={h.health} warn={0.6} />
                  </td>
                  <td>
                    {docked !== null && (
                      <button
                        className="link"
                        onClick={() => c.dismiss(h.id, docked)}
                        data-testid={`crew-dismiss-${h.id}`}
                        title="Pay them off here"
                      >
                        pay off
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="sub">
            Needed:{" "}
            {ROLES.filter((r) => w.need[r] > 0)
              .map((r) => `${ROLE_LABEL[r]} ${w.need[r]}`)
              .join(" · ")}
          </p>
          <ul className="crew-log" data-testid="crew-log">
            {c.log
              .slice(-6)
              .reverse()
              .map((e, k) => (
                <li key={`${e.day}-${k}`} className={e.kind}>
                  <span className="sub">{formatHistoryDate(e.day)}</span> {e.text}
                </li>
              ))}
          </ul>
        </>
      )}

      {tab === "hire" && (
        <HireTab
          game={game}
          docked={docked}
          today={today}
          onMessage={setMsg}
          storesWanted={Math.max(0, t.stores - c.stores)}
        />
      )}

      {tab === "augur" && (
        <div data-testid="crew-augur">
          {!augur ? (
            <p className="sub">
              No augur aboard. Augurs are found in the ports by the baubles; they read when a bauble's field
              will open.
            </p>
          ) : (
            <AugurTab game={game} craft={augur.craft} name={augur.name} today={today} onFocus={onFocus} />
          )}
        </div>
      )}

      {tab === "news" && (
        <div data-testid="crew-news">
          <p className="sub">
            {reach > 0
              ? `The bone reader hears what happens within ${reach.toFixed(1)} AU the day it happens; the rest comes by ship.`
              : "No bone reader (or no bone chamber): news comes by ship, as old as the voyage that brought it to the last port."}
          </p>
          <ul className="crew-log">
            {heardNews(game).map(({ event: e, how }, k) => (
              <li key={`${e.day}-${k}`} className={how === "bones" ? "bones" : ""}>
                <span className="sub">
                  {formatHistoryDate(e.day)} ·{" "}
                  {how === "bones" ? "by bone" : how === "here" ? "here" : "port news"}
                </span>{" "}
                {e.text}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
  return createPortal(body, document.querySelector(".app") ?? document.body);
}

function HireTab({
  game,
  docked,
  today,
  onMessage,
  storesWanted,
}: {
  game: Game;
  docked: number | null;
  today: number;
  onMessage: (m: string | null) => void;
  storesWanted: number;
}) {
  const { company: c, world } = game;
  // Ask for the port's market (for the price of stores).
  useEffect(() => {
    if (docked !== null && game.live?.detail?.habitat !== docked) game.live?.askHabitat(docked);
  }, [game, docked]);
  if (docked === null) return <p className="sub">Hands are signed on and stores taken aboard in port.</p>;
  const hab = world.habitats[docked]!;
  const offers = candidates(world.config.seed, docked, hab.type as HabitatKind, today).filter(
    (h) => !c.taken(h),
  );
  const berths = shipNeeds(game.ship.built).totals.berths;
  const price = storesPrice(game, docked);
  const hire = (h: Hand) => {
    const err = c.hire(h, berths);
    onMessage(err ? `Cannot sign on ${h.name}: ${err}` : null);
  };
  return (
    <div data-testid="crew-hire">
      <p className="sub">
        Looking for a berth at {hab.name} this month · {berths - c.aboard} berths free
      </p>
      <table className="crew-roster">
        <thead>
          <tr>
            <th>Name</th>
            <th>Role</th>
            <th>Craft</th>
            <th>Age</th>
            <th>Wage</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {offers.map((h, k) => (
            <tr key={h.key} data-testid="crew-offer">
              <td>
                {h.name}
                {h.traits.length > 0 && <span className="sub"> · {h.traits.join(", ")}</span>}
              </td>
              <td>{roleName(h.role)}</td>
              <td>{h.craft}</td>
              <td>{Math.floor((today - h.born) / YEAR)}</td>
              <td>{h.wage}</td>
              <td>
                <button className="link" onClick={() => hire(h)} data-testid={`crew-hire-${k}`}>
                  sign on
                </button>
              </td>
            </tr>
          ))}
          {offers.length === 0 && (
            <tr>
              <td colSpan={6} className="sub">
                Nobody else is looking for a berth here this month.
              </td>
            </tr>
          )}
        </tbody>
      </table>
      <div className="actions">
        <button
          disabled={storesWanted <= 0}
          onClick={() => {
            const cost = c.buyStores(c.stores + storesWanted, price);
            onMessage(cost <= 0 && storesWanted > 0 ? "No quoins for stores" : null);
          }}
          data-testid="crew-buy-stores"
          title="Food, water and oxygen for the voyage"
        >
          Fill the stores ({(storesWanted / 1000).toFixed(1)} t at {Math.round(price)} q/t)
        </button>
      </div>
      <p className="sub">Traits: {CREW_TRAITS.join(", ")} bear on pay, patience, health and desertion.</p>
    </div>
  );
}

function AugurTab({
  game,
  craft,
  name,
  today,
  onFocus,
}: {
  game: Game;
  craft: number;
  name: string;
  today: number;
  onFocus: (h: number) => void;
}) {
  const live = game.live;
  const a = live?.augur;
  const stale = !a || a.craft !== craft || today - a.day > 5;
  useEffect(() => {
    if (stale && live?.status === "ready") live.askAugur(craft);
  }, [live, craft, stale, live?.status]);
  if (!a) return <p className="sub">{name} studies the records…</p>;
  // Fields open now (nearest first: the ship can make for them), then the openings foreseen.
  const ship = game.ship.state.r;
  const dist = (h: number) => {
    const p = game.eph.stateAt(h, game.clock.t);
    return Math.hypot(p.x - ship[0], p.y - ship[1], p.z - ship[2]);
  };
  const open = a.readings
    .filter((r) => r.openSince >= 0)
    .map((r) => ({ r, d: dist(r.habitat) }))
    .sort((x, y) => x.d - y.d);
  const rows = a.readings
    .filter((r) => r.openSince < 0 && r.next >= 0 && r.conf > 0.1)
    .sort((x, y) => x.next - y.next)
    .slice(0, 14);
  return (
    <>
      <p className="sub">
        {name} (craft {craft}) reads {Math.round(5 + 2.5 * craft)} years of openings. Windows are the days the
        field is likely to open; the confidence says how far to trust them.
      </p>
      {open.length > 0 && (
        <p data-testid="augur-open">
          Open now ({open.length}):{" "}
          {open.slice(0, 6).map(({ r, d }, k) => (
            <span key={r.bauble}>
              {k > 0 ? ", " : ""}
              <button className="link" onClick={() => onFocus(r.habitat)}>
                {game.world.habitats[r.habitat]!.name}
              </button>{" "}
              <span className="sub">{fmtAU(d, 2)}</span>
            </span>
          ))}
          {open.length > 6 ? " …" : ""}
        </p>
      )}
      <table className="crew-roster" data-testid="augur-readings">
        <thead>
          <tr>
            <th>Bauble</th>
            <th>Opens</th>
            <th>Window</th>
            <th>Every</th>
            <th>Trust</th>
            <th>Distance</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr
              key={r.bauble}
              className="clickable"
              onClick={() => onFocus(r.habitat)}
              data-testid="augur-row"
            >
              <td>{game.world.habitats[r.habitat]!.name}</td>
              <td>
                {formatHistoryDate(Math.round(r.next))}{" "}
                <span className="sub">(in {Math.max(0, Math.round(r.next - today))} d)</span>
              </td>
              <td>± {r.window} d</td>
              <td>{r.period > 0 ? `${Math.round(r.period)} d` : ""}</td>
              <td>
                <Bar value={r.conf} warn={0.3} />
              </td>
              <td>{fmtAU(dist(r.habitat), 2)}</td>
            </tr>
          ))}
          {rows.length === 0 && (
            <tr>
              <td colSpan={6} className="sub">
                No bauble has opened often enough in the years studied to read a pattern.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </>
  );
}
