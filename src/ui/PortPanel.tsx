import { useState } from "react";
import type { Game } from "../game";
import { dayOfT, formatHistoryDate } from "../hist/calendar";
import { actOnRumour } from "../crewLoop";
import { portFolk, standingWith, type PortFolk } from "../portLoop";
import { KNACKS } from "../sim/ship/background";
import { PORT_TELL, ROUND_PRICE, SLOTS } from "../sim/port/people";
import { useTicker } from "./App";

const q = (n: number) => `${Math.round(n).toLocaleString("en-GB")} q`;

/**
 * The people of the port the ship is docked at (docs/port-people-design.md): drawn from the record of the
 * port, not stored. The captain can hear their lives, ask or buy what they know, stand the talkers a
 * round and carry their letters and word to ships.
 */
export function PortPanel({ game, onClose }: { game: Game; onClose: () => void }) {
  useTicker(4);
  const [open, setOpen] = useState<number | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const { ship, company: c, port: ledger } = game;
  const at = ship.dockedAt;
  const today = Math.floor(dayOfT(game.clock.t));
  const folk = at === null ? [] : portFolk(game, at);
  const owner = at === null ? -1 : (game.live?.state?.owner[at] ?? -1);
  const standing = standingWith(game, owner);
  const talkers = folk.filter((f) => f.p.slot.kind === "talker").map((f) => f.p);
  const errands = ledger.errands.filter((e) => e.state !== "done");

  const round = () => {
    if (at === null) return;
    const r = ledger.round(talkers, at, today, ledger.visit, c);
    setMsg(typeof r === "string" ? r : `A round for the house: ${q(r)}; tongues loosen`);
  };

  return (
    <div className="panel station-panel port-panel" data-testid="port-panel">
      <div className="plan-header">
        <h3>In port</h3>
        <span className="sub">
          {at === null ? "at sea" : `${game.world.habitats[at]!.name} · ${folk.length} people of note`} ·
          purse {q(c.purse)}
        </span>
        <button className="close" onClick={onClose} data-testid="port-close" title="Close">
          ✕
        </button>
      </div>
      {at === null ? (
        <p className="sub">Dock at a port to meet its people.</p>
      ) : folk.length === 0 ? (
        <p className="sub">
          Nobody here to speak of (an empty habitat, or the chronicle is still being read).
        </p>
      ) : (
        <>
          {talkers.length > 0 && (
            <p>
              <button onClick={round} data-testid="port-round" title="Once a visit: the talkers warm to you">
                Buy a round ({q(ROUND_PRICE * talkers.length)})
              </button>{" "}
              {msg && (
                <span className="sub" data-testid="port-msg">
                  {msg}
                </span>
              )}
            </p>
          )}
          {!talkers.length && msg && (
            <p className="sub" data-testid="port-msg">
              {msg}
            </p>
          )}
          <table className="crew-table">
            <tbody>
              {folk.map((f, i) => (
                <Person
                  key={f.p.key}
                  game={game}
                  f={f}
                  i={i}
                  open={open === i}
                  onToggle={() => setOpen(open === i ? null : i)}
                  standing={standing}
                  onMessage={setMsg}
                />
              ))}
            </tbody>
          </table>
        </>
      )}
      {errands.length > 0 && (
        <>
          <h4>Errands</h4>
          <ul className="port-errands" data-testid="port-errands">
            {errands.map((e) => (
              <li key={e.id} className={e.state === "late" ? "bad" : ""}>
                {e.kind === "letter" ? `A letter to ${e.targetName}` : `Word for the ${e.targetName}`} from{" "}
                {e.from}:{" "}
                {e.state === "late"
                  ? `overdue (half pay, ${q(e.reward / 2)})`
                  : `${q(e.reward)} by ${formatHistoryDate(e.due)}`}
              </li>
            ))}
          </ul>
        </>
      )}
      {ledger.told.length > 0 && (
        <>
          <h4>What port people told you</h4>
          <ul className="crew-told" data-testid="port-told">
            {ledger.told
              .slice(-8)
              .reverse()
              .map((t, k) => (
                <li key={k}>
                  <span className="sub">
                    {formatHistoryDate(t.day)} · {t.who}
                    {t.paid ? ` · ${q(t.paid)}` : ""}:
                  </span>{" "}
                  {t.text}
                </li>
              ))}
          </ul>
        </>
      )}
    </div>
  );
}

function Person({
  game,
  f,
  i,
  open,
  onToggle,
  standing,
  onMessage,
}: {
  game: Game;
  f: PortFolk;
  i: number;
  open: boolean;
  onToggle: () => void;
  standing: number;
  onMessage: (m: string | null) => void;
}) {
  const { p, bg, errand } = f;
  const ledger = game.port;
  const at = game.ship.dockedAt!;
  const today = Math.floor(dayOfT(game.clock.t));
  const trust = ledger.trustOf(p, standing);
  const known = ledger.known.get(p.key);
  const age = Math.floor((today - p.born) / 365.25);
  const rumours = SLOTS[p.slot.kind].rumours ? (bg?.rumours ?? []) : [];
  const taken = ledger.errands.find((e) => e.giver === p.key);
  const ask = (k: number) => {
    const r = rumours[k]!;
    const res = ledger.ask(p, at, today, k, r, trust, game.company);
    onMessage(typeof res === "string" ? res : (actOnRumour(game, r) ?? null));
  };
  const take = () => {
    if (!errand) return;
    const res = ledger.take(errand, p, at, today);
    onMessage(
      typeof res === "string"
        ? res
        : `${res.kind === "letter" ? `A letter for ${res.targetName}` : `Word for the ${res.targetName}`} taken aboard`,
    );
  };
  return (
    <>
      <tr className="port-person" data-testid="port-person">
        <td>
          <button className="link" onClick={onToggle} data-testid={`port-person-${i}`} aria-expanded={open}>
            {open ? "▾" : "▸"} {p.name}
          </button>
          {p.traits.length > 0 && <span className="sub"> · {p.traits.join(", ")}</span>}
          {p.person >= 0 && (
            <span className="sub" title="A person of the chronicle">
              {" "}
              ✧
            </span>
          )}
        </td>
        <td>{p.slot.title}</td>
        <td className="sub">{age}</td>
        <td className="sub" title="Their trust in you">
          {known ? "known" : ""} {trust >= PORT_TELL ? "♥" : trust < 0 ? "✕" : ""}
        </td>
      </tr>
      {open && (
        <tr className="crew-life-row">
          <td colSpan={4}>
            <div className="crew-life" data-testid="port-life">
              {!bg ? (
                <p className="sub">Their story waits for the chronicle to be read…</p>
              ) : (
                <>
                  <p>{bg.life}</p>
                  {bg.knacks.length > 0 && (
                    <p className="crew-knacks">
                      {bg.knacks.map((k) => (
                        <span key={k.id} className="knack">
                          {KNACKS[k.id].label}
                        </span>
                      ))}
                    </p>
                  )}
                  {bg.goal && (
                    <p>
                      <b>Wants</b> {bg.goal.text}.
                    </p>
                  )}
                </>
              )}
              <p className="sub">
                Trust in you {Math.round(trust * 100)} %
                {rumours.length === 0
                  ? " · says nothing of note"
                  : ` · knows ${rumours.length === 1 ? "something" : `${rumours.length} things`}`}
              </p>
              {rumours.length > 0 && (
                <p>
                  {rumours.map((r, k) => {
                    if (known?.told.includes(k)) return null;
                    const t = ledger.terms(p, r.price, trust);
                    if (!t.free && t.price === null)
                      return k === rumours.findIndex((_, j) => !known?.told.includes(j)) ? (
                        <span key={k} className="sub" data-testid={`port-closed-${i}`}>
                          They tell only a captain they trust ({Math.round(PORT_TELL * 100)} %): carry their
                          errands, or stand well with their realm.
                        </span>
                      ) : null;
                    return (
                      <button
                        key={k}
                        className="link"
                        onClick={() => ask(k)}
                        data-testid={`port-ask-${i}-${k}`}
                      >
                        {t.free ? "ask what they know" : `buy what they know (${q(t.price!)})`}
                      </button>
                    );
                  })}
                </p>
              )}
              {errand && (
                <p data-testid={`port-errand-${i}`}>
                  {taken ? (
                    <span className="sub">
                      {taken.state === "done" ? "Their errand is done." : "You carry their errand."}
                    </span>
                  ) : (
                    <>
                      <b>Asks</b>{" "}
                      {errand.kind === "letter"
                        ? `a letter carried to ${errand.targetName}`
                        : `word given to the ${errand.targetName} when alongside her`}
                      , {q(errand.reward)}, within {errand.days} days.{" "}
                      <button onClick={take} data-testid={`port-take-${i}`}>
                        Take it
                      </button>
                    </>
                  )}
                </p>
              )}
            </div>
          </td>
        </tr>
      )}
    </>
  );
}
