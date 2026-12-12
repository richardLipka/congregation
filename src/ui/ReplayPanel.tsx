import { useEffect, useMemo, useState } from "react";
import type { Game } from "../game";
import { DAYS_PER_YEAR, formatHistoryDate } from "../hist/calendar";
import { REIGN_END } from "../hist/record";
import { loadReplay, type HistoryReplay } from "../hist/replay";
import { GOV, type Government } from "../sim/society/params";
import { replayMapColoring } from "../render/societyColors";
import { worldCheck } from "../sim/society/society";
import { useTicker } from "./App";
import type { UiState } from "./store";

/** Replay speeds in history days per real second. */
const SPEEDS: [string, number][] = [
  ["1 d/s", 1],
  ["1 wk/s", 7],
  ["30 d/s", 30],
  ["1 yr/s", DAYS_PER_YEAR],
  ["10 yr/s", 10 * DAYS_PER_YEAR],
  ["50 yr/s", 50 * DAYS_PER_YEAR],
];

const fmtPop = (p: number) =>
  p >= 1e9
    ? `${(p / 1e9).toFixed(2)} bn`
    : p >= 1e6
      ? `${(p / 1e6).toFixed(1)} M`
      : `${Math.round(p / 1000)} k`;

/**
 * Replay of the recorded history (made offline by `npm run history`): a timeline over the whole
 * Occupation with play, speed and jumps to epochs. While it is open the map shows the system on the
 * replay day, coloured by who held each habitat then, with the ships in flight.
 */
export function ReplayPanel({
  game,
  ui,
  onFocus,
}: {
  game: Game;
  ui: UiState;
  onFocus: (id: number) => void;
}) {
  useTicker(8);
  const [status, setStatus] = useState<"loading" | "missing" | "ready">(game.replay ? "ready" : "loading");
  useEffect(() => {
    if (game.replay) return;
    let cancelled = false;
    const { seed } = game.world.config;
    loadReplay(seed, game.world.habitats.length, worldCheck(game.world))
      .then((r) => {
        if (cancelled) return;
        game.replay = r;
        setStatus(r ? "ready" : "missing");
      })
      .catch(() => !cancelled && setStatus("missing"));
    return () => {
      cancelled = true;
    };
  }, [game]);
  const rp = game.replay;
  const version = rp?.version ?? 0;
  const view = ui.replayView;
  const month = view !== null && rp ? Math.floor(rp.day / 30) : 0;
  const coloring = useMemo(
    () => (rp ? replayMapColoring(rp, ui.selected, view) : null),
    [rp, version, ui.selected, view, month], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const epochs = useMemo(() => rp?.epochs() ?? [], [rp]);
  const close = () => game.store.set({ replayOpen: false, replayView: null });

  if (!rp)
    return (
      <div className="planpanel panel replay" data-testid="replay">
        <div className="plan-header">
          <h3>Replay of the Occupation</h3>
          <button onClick={close}>Close</button>
        </div>
        <p className="hint" data-testid="replay-status">
          {status === "loading"
            ? "Loading the recorded history…"
            : "No recorded history for this world. Record one with: npm run history"}
        </p>
      </div>
    );

  const s = rp.stats();
  const active = rp.activeVoyages();
  const convoysNow = active.filter((v) => rp.voyageKind(v) === 1).length;
  const shipsNow = active.filter((v) => rp.voyageKind(v) !== 2).length;
  const sel = ui.selected;
  const selOwner = sel !== null ? rp.owners[sel]! : -1;
  const founded = sel !== null ? rp.settlement(sel) : null;
  return (
    <div className="planpanel panel replay" data-testid="replay">
      <div className="plan-header">
        <h3>Replay of the Occupation</h3>
        <b className="replay-date" data-testid="replay-date">
          {formatHistoryDate(rp.day)}
        </b>
        <button
          onClick={() => {
            if (rp.day >= rp.days) rp.seek(0);
            rp.playing = !rp.playing;
          }}
          data-testid="replay-play"
          className={rp.playing ? "active" : ""}
        >
          {rp.playing ? "❚❚ Pause" : "▶ Play"}
        </button>
        <div className="warp">
          {SPEEDS.map(([label, v]) => (
            <button
              key={label}
              className={rp.speed === v ? "active" : ""}
              onClick={() => {
                rp.speed = v;
                rp.playing = true;
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <select
          value=""
          data-testid="replay-epoch"
          onChange={(e) => {
            const ep = epochs[Number(e.target.value)];
            if (ep) rp.seek(ep.day);
          }}
        >
          <option value="">Jump to…</option>
          {epochs.map((ep, k) => (
            <option key={k} value={k}>
              {`Year ${Math.floor(ep.day / DAYS_PER_YEAR)}: ${ep.label}`}
            </option>
          ))}
        </select>
        <button onClick={close} data-testid="replay-close">
          Close
        </button>
      </div>
      <input
        type="range"
        className="replay-slider"
        min={0}
        max={rp.days}
        step={1}
        value={Math.round(rp.day)}
        data-testid="replay-slider"
        onChange={(e) => rp.seek(Number(e.target.value))}
      />
      <div className="replay-body">
        <div>
          <div className="replay-stats" data-testid="replay-stats">
            <span>
              Settled <b>{s.settled.toLocaleString("en")}</b>
            </span>
            <span>
              Polities <b>{s.polities}</b>
            </span>
            <span>
              People <b>{fmtPop(s.population)}</b>
            </span>
            <span>
              Colony ships <b>{shipsNow - convoysNow}</b>
            </span>
            <span>
              Convoys <b>{convoysNow}</b>
            </span>
            <span>
              Fleets <b>{active.filter((v) => rp.voyageKind(v) === 2).length}</b>
            </span>
            <span>
              Wars <b>{rp.warsNow()}</b>
            </span>
          </div>
          {view !== null && (
            <p className="sub" data-testid="replay-view">
              The map as the <b>{rp.index.polities[view]!.name}</b> knew it
            </p>
          )}
          <ul className="map-legend">
            {coloring?.legend.map((l) => (
              <li key={l.label}>
                <span className="dot" style={{ background: l.color }} />
                {l.label}
              </li>
            ))}
          </ul>
          {sel !== null && (
            <p data-testid="replay-habitat">
              <button className="link" onClick={() => onFocus(sel)}>
                {game.world.habitats[sel]!.name}
              </button>
              {selOwner >= 0 ? (
                <>
                  {" "}
                  held by the <b>{rp.index.polities[selOwner]!.name}</b>, {fmtPop(rp.population(sel))} people
                </>
              ) : (
                " unsettled"
              )}
              {founded && (
                <span className="sub">
                  {" "}
                  · settled in year {Math.floor(founded.day / DAYS_PER_YEAR)} by the{" "}
                  {rp.index.polities[founded.polity]!.name}
                </span>
              )}
            </p>
          )}
        </div>
        <RealmView
          rp={rp}
          polity={focusPolity(rp, selOwner)}
          view={view}
          setView={(v) => game.store.set({ replayView: v })}
        />
        <ol className="replay-events" data-testid="replay-events">
          {rp.eventsUntilNow(6).map((e, k) => (
            <li key={k}>
              <span className="sub">Year {Math.floor(e.day / DAYS_PER_YEAR)}</span>{" "}
              <button className="link" onClick={() => e.habitats[0] !== undefined && onFocus(e.habitats[0])}>
                {e.text}
              </button>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}

/** The polity shown in the realm view: the selected habitat's, else the largest. */
function focusPolity(rp: HistoryReplay, selOwner: number): number {
  if (selOwner >= 0) return selOwner;
  let best = -1;
  let most = 0;
  for (const [p, n] of rp.holdings())
    if (n > most) {
      most = n;
      best = p;
    }
  return best;
}

const yearOf = (day: number) => Math.floor(day / DAYS_PER_YEAR);

/** A polity on the replay day: government, ruler (traits, age, reign), allies and past rulers. */
function RealmView({
  rp,
  polity,
  view,
  setView,
}: {
  rp: HistoryReplay;
  polity: number;
  view: number | null;
  setView: (v: number | null) => void;
}) {
  if (polity < 0) return <div className="replay-realm" />;
  const p = rp.index.polities[polity]!;
  const held = rp.holdings().get(polity) ?? 0;
  const reigns = rp.reigns(polity);
  const now = reigns.length && reigns[reigns.length - 1]!.to < 0 ? reigns[reigns.length - 1]! : null;
  const ruler = now ? rp.person(now.person) : null;
  const allies = rp.allies(polity);
  const wars = rp.warsOf(polity);
  const title = rp.rulerTitle(polity);
  return (
    <div className="replay-realm" data-testid="replay-realm">
      <h4>
        {p.name}{" "}
        <button
          className={view === polity ? "toggle on" : "toggle"}
          onClick={() => setView(view === polity ? null : polity)}
          title="Colour the map by what this realm knew: news fades with age, and realms it never heard of are marked"
          data-testid="replay-their-view"
        >
          {view === polity ? "The truth" : "Their view"}
        </button>
      </h4>
      <div className="sub">
        {GOV[p.gov as Government]?.label ?? p.gov} · founded in year {yearOf(p.founded)} · {held} habitat
        {held === 1 ? "" : "s"}
      </div>
      {ruler && now && (
        <p data-testid="replay-ruler">
          {title} <b>{ruler.name}</b>, {ruler.age}, since year {yearOf(now.from)}
          {ruler.traits.length > 0 && <span className="sub"> · {ruler.traits.join(", ")}</span>}
        </p>
      )}
      {wars.length > 0 && (
        <p data-testid="replay-wars">
          At war:{" "}
          {wars.slice(0, 3).map((w, k) => {
            const foes = w.sideA.includes(polity) ? w.sideD : w.sideA;
            return (
              <span key={w.id}>
                {k > 0 ? "; " : ""}
                <b>{w.name}</b> against the {rp.index.polities[foes[0]!]!.name}
                {foes.length > 1 ? ` and ${foes.length - 1} more` : ""}
              </span>
            );
          })}
        </p>
      )}
      {allies.length > 0 && (
        <p className="sub">
          Allies:{" "}
          {allies
            .slice(0, 3)
            .map((a) => rp.index.polities[a]!.name)
            .join(", ")}
          {allies.length > 3 ? ` and ${allies.length - 3} more` : ""}
        </p>
      )}
      {reigns.length > (now ? 1 : 0) && (
        <ol className="replay-reigns">
          {reigns
            .filter((r) => r !== now)
            .slice(-5)
            .reverse()
            .map((r) => (
              <li key={r.from}>
                {rp.personName(r.person)}{" "}
                <span className="sub">
                  {yearOf(r.from)}–{yearOf(r.to)}, {REIGN_END[r.end]}
                </span>
              </li>
            ))}
        </ol>
      )}
    </div>
  );
}
