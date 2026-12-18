import { useState } from "react";
import { createPortal } from "react-dom";
import type { Game } from "../game";
import { contactTarget, sensorRange, uncertainty, type Contact } from "../contacts";
import { formatDuration } from "../sim/time";
import { useTicker } from "./App";
import { fmtAU, fmtKm } from "./format";
import { bump } from "./shipActions";

const km2 = (m2: number) => `${Math.round(m2 / 1e6)} km²`;

/**
 * The ship's contacts (ship-systems-design.md §8): other sunjammers on the instruments or reported in
 * port, with their tracks and how far to trust them. One can be made the target and intercepted
 * through the navigation computer. Ships seen only on the instruments are unknown until a harbour
 * names them or a close pass shows the hull.
 */
export function ContactsPanel({
  game,
  onClose,
  onNav,
}: {
  game: Game;
  onClose: () => void;
  onNav: () => void;
}) {
  useTicker(2);
  const [onlyScope, setOnlyScope] = useState(false);
  const { contacts, ship, world, clock } = game;
  const live = game.live;
  const all = contacts.list();
  const list = (onlyScope ? all.filter((c) => c.inRange) : all).slice(0, 60);
  const range = sensorRange(game);
  const realm = (c: Contact) => (c.named ? (live?.polity(c.polity)?.name ?? "") : "");
  const choose = (c: Contact) => {
    ship.setContact(ship.contact?.key === c.key ? null : contactTarget(c));
    bump(game);
  };

  const body = (
    <div className="panel crew-panel contacts-panel" data-testid="contacts-panel">
      <div className="plan-header">
        <h3>Sunjammers</h3>
        <span className="sub">
          {all.filter((c) => c.inRange).length} on the instruments · {all.length} known · range{" "}
          {fmtAU(range, 2)} for a 120 km² sail at 1 AU
        </span>
        <label className="horizon">
          <input type="checkbox" checked={onlyScope} onChange={(e) => setOnlyScope(e.target.checked)} /> on
          the instruments only
        </label>
        <button className="close" onClick={onClose} data-testid="contacts-close" title="Close">
          ✕
        </button>
      </div>
      <p className="sub">
        Sails shine in sunlight: bigger sails nearer the Sun are seen farther. A ship on the instruments is
        tracked, and the longer the track the better; in port the harbour names the ships that left it lately
        and those bound for it. Merchants keep to their transfer arcs until they make port.
      </p>
      <table className="crew-roster" data-testid="contacts-table">
        <thead>
          <tr>
            <th>Ship</th>
            <th title="Sail area as the instruments give it">Sail</th>
            <th>Course</th>
            <th>Distance</th>
            <th title="How far its track may be off now">±</th>
            <th>Makes port</th>
            <th>Known by</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {list.map((c) => {
            const chosen = ship.contact?.key === c.key;
            return (
              <tr key={c.key} className={chosen ? "active" : ""} data-testid="contact-row">
                <td>
                  {c.named ? <b>{c.name}</b> : <i>Unknown sunjammer</i>}
                  {realm(c) && <span className="sub"> · {realm(c)}</span>}
                  {!c.identified && <span className="sub"> · unidentified</span>}
                </td>
                <td>{c.identified ? km2(c.sail) : `~${km2(c.sailSeen)}`}</td>
                <td>
                  {world.habitats[c.from]!.name} → {world.habitats[c.to]!.name}
                </td>
                <td>{fmtAU(c.distance, 3)}</td>
                <td>{fmtKm(uncertainty(c, clock.t))}</td>
                <td>{formatDuration(Math.max(0, c.arrive - clock.t))}</td>
                <td>
                  {c.inRange ? (
                    <span className="badge sail">on scope</span>
                  ) : c.source === "sensor" ? (
                    "seen"
                  ) : (
                    "harbour"
                  )}
                </td>
                <td>
                  <button
                    className={`link${chosen ? " active" : ""}`}
                    onClick={() => choose(c)}
                    data-testid={`contact-target-${c.id}`}
                  >
                    {chosen ? "target ✓" : "target"}
                  </button>
                  {chosen && (
                    <button className="link" onClick={onNav} data-testid="contact-intercept">
                      intercept…
                    </button>
                  )}
                </td>
              </tr>
            );
          })}
          {list.length === 0 && (
            <tr>
              <td colSpan={8} className="sub">
                {live?.state
                  ? "No sunjammer on the instruments. Wait for one to come in range, or ask the harbour in port."
                  : "The world is still loading."}
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
  return createPortal(body, document.querySelector(".app") ?? document.body);
}
