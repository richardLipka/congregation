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
  const plague = ui.replayPlague;
  const faith = ui.replayFaith;
  const month = (view !== null || plague || faith) && rp ? Math.floor(rp.day / 30) : 0;
  const coloring = useMemo(
    () => (rp ? replayMapColoring(rp, ui.selected, view, plague, faith) : null),
    [rp, version, ui.selected, view, plague, faith, month], // eslint-disable-line react-hooks/exhaustive-deps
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
            <span>
              <button
                className={plague ? "toggle on" : "toggle"}
                onClick={() => game.store.set({ replayPlague: !plague })}
                title="Mark habitats with an outbreak of plague"
                data-testid="replay-plague"
              >
                Plague {rp.sick().size}
              </button>{" "}
              <button
                className={faith ? "toggle on" : "toggle"}
                onClick={() => game.store.set({ replayFaith: !faith })}
                title="Colour the map by the faith each habitat follows"
                data-testid="replay-faith"
              >
                Faiths {rp.faithsNow()}
              </button>
            </span>
          </div>
          {view !== null && !faith && (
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
          {sel !== null && rp.baubleAt(sel) >= 0 && (
            <BaubleView rp={rp} b={rp.baubleAt(sel)} name={game.world.habitats[sel]!.name} />
          )}
          {sel !== null && rp.baubleAt(sel) < 0 && (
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
              {selOwner >= 0 && rp.faiths()[sel]! >= 0 && (
                <span className="sub"> · follows {rp.index.faiths[rp.faiths()[sel]!]!.name}</span>
              )}
            </p>
          )}
          {sel !== null &&
            rp.actorsAt(sel).map((a) => (
              <p className="sub" key={a} data-testid="replay-actor">
                {a}
              </p>
            ))}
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
  const relics = rp.artifactsOf(polity);
  const title = rp.rulerTitle(polity);
  const faith = rp.realmFaith(polity);
  const guilds = rp.guildsOf(polity);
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
      {(faith >= 0 || guilds.length > 0) && (
        <p className="sub" data-testid="replay-realm-faith">
          {faith >= 0 && <>Faith: {rp.index.faiths[faith]!.name}</>}
          {faith >= 0 && guilds.length > 0 && " · "}
          {guilds.length > 0 && (
            <>
              Guilds: {guilds.slice(0, 2).join(", ")}
              {guilds.length > 2 ? ` and ${guilds.length - 2} more` : ""}
            </>
          )}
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
      {relics.length > 0 && (
        <p className="sub" data-testid="replay-artifacts">
          Holds{" "}
          {relics
            .slice(0, 3)
            .map((a) => a.name)
            .join(", ")}
          {relics.length > 3 ? ` and ${relics.length - 3} more` : ""}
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

/**
 * The bauble atlas for one bauble: whether its field is open, its openings around the replay day, how
 * well it has been mapped over the centuries (the best map of any realm), who holds maps, and its finds.
 */
function BaubleView({ rp, b, name }: { rp: HistoryReplay; b: number; name: string }) {
  const rec = rp.index.baubles[b]!;
  const day = rp.day;
  const open = rp.openingsOf(b);
  // Only what was known by the replay day: no opening still to come, and an open field not yet closed.
  let last = -1;
  let isOpen = false;
  let seen = 0;
  for (let k = 0; k < open.length && open[k]! <= day; k += 2) {
    seen++;
    if (open[k + 1]! > day) isOpen = true;
    else last = k;
  }
  const conf = rp.mapConfidence(b);
  const year = Math.max(0, Math.min(conf.length - 1, Math.floor(day / DAYS_PER_YEAR)));
  const holders = rp.mapHolders(b);
  const finds = rp.findsUntilNow(b);
  // Timeline: openings of the last 80 years; the best map's confidence up to the replay year.
  const W = 260;
  const span = 80 * DAYS_PER_YEAR;
  const x = (d: number) => ((d - (day - span)) / span) * W;
  const ticks: number[] = [];
  for (let k = 0; k < open.length && open[k]! <= day; k += 2) if (open[k + 1]! >= day - span) ticks.push(k);
  const cx = (y: number) => (y / Math.max(1, conf.length - 1)) * W;
  const path = conf
    .slice(0, year + 1)
    .map((c, y) => `${y ? "L" : "M"}${cx(y).toFixed(1)},${(22 - 20 * c).toFixed(1)}`)
    .join("");
  return (
    <div className="replay-bauble" data-testid="replay-bauble">
      <p>
        <b>{name}</b> · bauble, {rec.layers} layer{rec.layers === 1 ? "" : "s"} ·{" "}
        {isOpen ? (
          <b className="open">open now</b>
        ) : last >= 0 ? (
          `closed; last opened in year ${Math.floor(open[last]! / DAYS_PER_YEAR)} for ${open[last + 1]! - open[last]!} days`
        ) : (
          "never seen open"
        )}
      </p>
      <svg width={W} height={14} className="bauble-openings" aria-label="Openings of the last 80 years">
        <line x1={0} x2={W} y1={7} y2={7} className="axis" />
        {ticks.map((k) => (
          <rect
            key={k}
            x={Math.max(0, x(open[k]!))}
            y={1}
            width={Math.max(1.5, x(Math.min(open[k + 1]!, day)) - Math.max(0, x(open[k]!)))}
            height={12}
            className="past"
          />
        ))}
        <line x1={W - 1} x2={W - 1} y1={0} y2={14} className="now" />
      </svg>
      <p className="sub">Openings of the last 80 years · {seen} seen so far</p>
      <svg width={W} height={24} className="bauble-conf" aria-label="Best map of it over the history">
        <path d={path} />
        <line x1={cx(year)} x2={cx(year)} y1={0} y2={24} className="now" />
      </svg>
      <p className="sub" data-testid="replay-bauble-map">
        Best map: {Math.round(100 * (conf[year] ?? 0))} % sure
        {rec.mappedDay >= 0 && rec.mappedDay <= day
          ? ` · mapped in year ${Math.floor(rec.mappedDay / DAYS_PER_YEAR)}`
          : ""}
        {holders.length > 0 &&
          ` · maps held by the ${holders
            .slice(0, 2)
            .map((p) => rp.index.polities[p]!.name)
            .join(" and the ")}${holders.length > 2 ? ` and ${holders.length - 2} more` : ""}`}
      </p>
      {finds.length > 0 && (
        <p className="sub">
          Found here:{" "}
          {finds
            .slice(-3)
            .map((a) => a.name)
            .join(", ")}
          {finds.length > 3 ? ` and ${finds.length - 3} more` : ""}
        </p>
      )}
    </div>
  );
}
