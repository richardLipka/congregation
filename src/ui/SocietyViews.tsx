import { useState } from "react";
import type { Game } from "../game";
import { mapColoring, type MapMode } from "../render/societyColors";
import { TRAFFIC_COLOR } from "../render/TrafficLayer";
import { GOV } from "../sim/society/params";
import type { StandingLabel } from "../sim/society/reputation";
import type { EventKind, Society, SocietyEvent } from "../sim/society/society";
import { useTicker } from "./App";
import { MerchantsSection, StandingLine } from "./FleetViews";
import { ArtifactsTab, FactionsTab, HabitatAffairs, MarketTable, PlaguesTab } from "./IncidentViews";
import { DisastersTab, HabitatLegend, PeopleTab, PolityLegend } from "./LegendViews";
import { TimelineTab } from "./Timeline";
import type { UiState } from "./store";

export const historyDone = (s: Society) => s.year >= s.config.historyYears;

const fmtPop = (p: number) =>
  p >= 1e9
    ? `${(p / 1e9).toFixed(2)} bn`
    : p >= 1e6
      ? `${(p / 1e6).toFixed(1)} M`
      : p >= 1e3
        ? `${(p / 1e3).toFixed(1)} k`
        : p.toFixed(0);

const INDEX_LABEL = {
  industry: "Industry",
  agriculture: "Agriculture",
  culture: "Culture",
  finances: "Finances",
  cooperation: "Cooperation",
  trade: "Trade",
} as const;

function Bar({ label, value, testId }: { label: string; value: number; testId?: string }) {
  const v = Math.round(Math.min(Math.max(value, 0), 1) * 100);
  return (
    <div className="ibar" data-testid={testId}>
      <span className="ilabel">{label}</span>
      <span
        className="itrack"
        role="meter"
        aria-valuenow={v}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={label}
      >
        <i style={{ width: `${v}%` }} />
      </span>
      <span className="ival">{v}</span>
    </div>
  );
}

/** Society section of the habitat panel: polity, settlement history, prosperity indices, market. */
export function SocietySection({
  game,
  id,
  onFocus,
}: {
  game: Game;
  id: number;
  onFocus: (id: number) => void;
}) {
  const s = game.society;
  const h = game.world.habitats[id]!;
  if (h.type === "bauble") {
    const opened = s.opened[id]!;
    return (
      <section data-testid="bauble">
        <h3>Society</h3>
        <p className="hint">
          {opened >= 0
            ? `A cracked bauble, opened in year ${opened}. No one lives here; its field is spent.`
            : "A sealed bauble. No one lives here; it opens on its own schedule, or to those who can crack it."}
        </p>
        <EventList events={s.eventsOf(id).slice(-6).reverse()} onFocus={onFocus} />
      </section>
    );
  }
  if (!historyDone(s)) return null;
  const year = Math.floor(s.yearAt(game.clock.t));
  const events = s.eventsOf(id).slice(-10).reverse();

  if (!s.isSettled(id)) {
    return (
      <section data-testid="society">
        <h3>Society</h3>
        <p className="hint">
          {s.lost[id]
            ? "Lost: a dead habitat, its people gone."
            : "Uninhabited ruin from an earlier Occupation."}{" "}
          Restored {Math.round(s.integrity[id]! * 100)} %, room for {fmtPop(s.capacity[id]!)} people.
        </p>
        <HabitatLegend game={game} id={id} onFocus={onFocus} />
        <EventList events={events} onFocus={onFocus} />
      </section>
    );
  }

  const pol = s.polities[s.polity[id]!]!;
  const allies = s.alliesOf(pol.id);
  const wars = s.warsOf(pol.id);
  const x = s.indices(id);
  const founder = s.founder[id]!;
  return (
    <section data-testid="society">
      <h3>Society</h3>
      <div className="polity-line">
        <b data-testid="polity-name">{pol.name}</b>
        <span className="sub">
          {GOV[pol.gov].label}
          {pol.capital === id ? " · capital" : ""}
        </span>
      </div>
      <PolityLegend society={s} polity={pol} />
      <dl>
        <dt>Population</dt>
        <dd>
          {fmtPop(s.pop[id]!)} / {fmtPop(s.capacity[id]! * s.integrity[id]!)}
        </dd>
        <dt>Restored</dt>
        <dd>{Math.round(s.integrity[id]! * 100)} %</dd>
        <dt>Settled</dt>
        <dd>
          {founder < 0
            ? "cradle of the Occupation"
            : `year ${s.settled[id]} (${year - s.settled[id]!} yr ago)`}
        </dd>
        {founder >= 0 && (
          <>
            <dt>Founded from</dt>
            <dd>
              <button className="link" onClick={() => onFocus(founder)}>
                {game.world.habitats[founder]!.name}
              </button>
            </dd>
          </>
        )}
        <dt>Loyalty</dt>
        <dd>{Math.round(s.loyalty[id]! * 100)} %</dd>
      </dl>
      <p className="hint">
        Your standing:{" "}
        <StandingLine standing={game.reputation.standing(s, pol.id, game.clock.t)} testId="standing" />
      </p>
      {wars.length > 0 && (
        <p className="warn" data-testid="at-war">
          At war: {wars.map((w) => w.name).join(", ")}
        </p>
      )}
      {allies.length > 0 && (
        <p className="hint">Allied with {allies.map((a) => s.polities[a]!.name).join(", ")}</p>
      )}
      <HabitatAffairs game={game} id={id} onFocus={onFocus} />
      <HabitatLegend game={game} id={id} onFocus={onFocus} />
      <div className="ibars" data-testid="indices">
        <Bar label="Prosperity" value={s.prosperity(id)} testId="prosperity" />
        {(Object.keys(INDEX_LABEL) as (keyof typeof INDEX_LABEL)[]).map((k) => (
          <Bar key={k} label={INDEX_LABEL[k]} value={x[k]} />
        ))}
      </div>
      <MarketTable society={s} id={id} />
      <MerchantsSection game={game} id={id} />
      <EventList events={events} onFocus={onFocus} />
    </section>
  );
}

function EventList({ events, onFocus }: { events: SocietyEvent[]; onFocus: (id: number) => void }) {
  if (events.length === 0) return null;
  return (
    <>
      <h4>History</h4>
      <ul className="chron">
        {events.map((e, n) => (
          <li key={n} className={e.kind}>
            <span className="yr">{e.year}</span>
            <button className="link" onClick={() => e.habitats[0] !== undefined && onFocus(e.habitats[0])}>
              {e.text}
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}

/** Map colour mode, its legend and traffic toggle (side panel). */
export function MapModeSection({ game, ui }: { game: Game; ui: UiState }) {
  const s = game.society;
  const ready = historyDone(s);
  const viewYear = ui.mapMode === "polity" ? ui.historyView : null;
  void ui.reachVersion;
  const coloring = mapColoring(
    ready || ui.mapMode === "reach" ? ui.mapMode : "type",
    ready ? s : null,
    [],
    ui.selected,
    {
      viewYear,
      reputation: game.reputation,
      t: game.clock.t,
      reach: game.reach,
    },
  );
  const modes: [MapMode, string][] = [
    ["type", "Type"],
    ["polity", "Polities"],
    ["prosperity", "Prosperity"],
    ["standing", "Standing"],
    ["plague", "Plague"],
    ["reach", "Reach"],
  ];
  return (
    <section>
      <h3>Map colours</h3>
      <div className="seg" role="radiogroup" aria-label="Map colours" title="M cycles the map colours">
        {modes.map(([m, label]) => (
          <button
            key={m}
            role="radio"
            aria-checked={ui.mapMode === m}
            className={ui.mapMode === m ? "active" : ""}
            disabled={m !== "type" && m !== "reach" && !ready}
            onClick={() => game.store.set({ mapMode: m })}
            data-testid={`map-${m}`}
          >
            {label}
          </button>
        ))}
      </div>
      {ui.mapMode === "prosperity" && ready && (
        <div className="ramp-key">
          <span>poor</span>
          <i />
          <span>prosperous</span>
        </div>
      )}
      {ui.mapMode !== "type" && (ready || ui.mapMode === "reach") && (
        <ul className="map-legend" data-testid="map-legend">
          {viewYear !== null && (
            <li className="hint">
              As in year {viewYear}.{" "}
              <button className="link" onClick={() => game.store.set({ historyView: null })}>
                Back to the present
              </button>
            </li>
          )}
          {ui.mapMode === "standing" && <li className="hint">How each polity regards you:</li>}
          {ui.mapMode === "reach" && (
            <li className="hint">
              Where your ship can go, sailing first, and how many refuelling stops it takes (an estimate; the
              navigation computer flies each leg in full):
            </li>
          )}
          {coloring.legend
            .filter((l) => ui.mapMode !== "prosperity" || l.label === "Uninhabited")
            .map((l) => (
              <li key={l.label}>
                <span className="dot" style={{ background: l.color }} />
                {l.label}
              </li>
            ))}
          {ui.mapMode === "polity" && ui.selected === null && viewYear === null && (
            <li className="hint">Select a habitat to see its friends and foes.</li>
          )}
        </ul>
      )}
      <label className="filter">
        <input
          type="checkbox"
          checked={ui.showTraffic}
          onChange={() => game.store.set({ showTraffic: !ui.showTraffic })}
        />
        Sunjammer traffic
      </label>
      {ui.showTraffic && (
        <div className="traffic-key">
          {(["colony", "trade", "war", "rail"] as const).map((k) => (
            <span key={k}>
              <i style={{ background: TRAFFIC_COLOR[k] }} />
              {k === "colony"
                ? "colonists"
                : k === "trade"
                  ? "trade"
                  : k === "war"
                    ? "war fleets"
                    : "railgun food"}
            </span>
          ))}
        </div>
      )}
    </section>
  );
}

/** Progress while the history of the Occupation is simulated at startup. */
export function HistoryOverlay({ game, ui }: { game: Game; ui: UiState }) {
  const H = game.society.config.historyYears;
  if (ui.historyYear >= H) return null;
  return (
    <div className="history-overlay panel" data-testid="history-progress">
      <div>
        {ui.historySource === "loading" ? (
          "Reading the chronicle of the Occupation…"
        ) : (
          <>
            Simulating the Occupation: year <b>{ui.historyYear}</b> of {H}
          </>
        )}
      </div>
      <div className="propbar">
        <div style={{ width: `${(ui.historyYear / H) * 100}%` }} />
      </div>
      <div className="hint">Cradles relearn the sails and spread across the ruins…</div>
    </div>
  );
}

const KIND_LABEL: Partial<Record<EventKind, string>> = {
  war: "Wars",
  peace: "Peace",
  alliance: "Alliances",
  secession: "Secessions",
  independence: "New polities",
  capture: "Captures",
  catastrophe: "Catastrophes",
  union: "Unions",
  federation: "Federations",
  faction: "Factions",
  plague: "Epidemics",
  flare: "Solar flares",
  collision: "Collisions",
  famine: "Famines",
  bauble: "Baubles cracked",
  artifact: "Artifacts",
  succession: "Successions",
};

/** Chronicle of the Occupation: polities, wars and history. */
export function ChroniclePanel({
  game,
  ui,
  onFocus,
  onClose,
}: {
  game: Game;
  ui: UiState;
  onFocus: (id: number) => void;
  onClose: () => void;
}) {
  useTicker(2);
  const s = game.society;
  const [tab, setTab] = useState<
    | "polities"
    | "blocs"
    | "wars"
    | "factions"
    | "plagues"
    | "disasters"
    | "artifacts"
    | "people"
    | "timeline"
    | "events"
  >("polities");
  const [kind, setKind] = useState<EventKind | "all">("all");
  if (!historyDone(s)) return null;
  void ui.shipVersion;
  const year = Math.floor(s.yearAt(game.clock.t));
  const living = s.livingPolities().sort((a, b) => b.population - a.population);
  let settled = 0;
  for (let i = 0; i < s.n; i++) if (s.isSettled(i)) settled++;
  const active = s.activeWars();
  const showPolity = (p: number) => {
    const cap = s.polities[p]!.capital;
    if (cap >= 0) {
      game.store.set({ mapMode: "polity" });
      onFocus(cap);
    }
  };
  const events = s.events
    .filter((e) => e.major && (kind === "all" || e.kind === kind))
    .slice(-300)
    .reverse();

  return (
    <div className="chronicle panel" data-testid="chronicle">
      <div className="plan-header">
        <h3>Chronicle of the Occupation</h3>
        <span className="sub">
          Year {year} · {fmtPop(s.totalPopulation())} people · {settled.toLocaleString()} habitats settled ·{" "}
          {living.length} polities · {active.length} wars
        </span>
        <button className="close" onClick={onClose} title="Close (H)">
          ✕
        </button>
      </div>
      <div className="tabs" role="tablist">
        {(
          [
            "polities",
            "blocs",
            "wars",
            "factions",
            "plagues",
            "disasters",
            "artifacts",
            "people",
            "timeline",
            "events",
          ] as const
        ).map((t) => (
          <button
            key={t}
            role="tab"
            aria-selected={tab === t}
            className={tab === t ? "active" : ""}
            onClick={() => setTab(t)}
            data-testid={`tab-${t}`}
          >
            {t === "polities"
              ? `Polities (${living.length})`
              : t === "blocs"
                ? "Blocs"
                : t === "wars"
                  ? `Wars (${s.wars.length})`
                  : t === "factions"
                    ? `Factions (${s.livingFactions().length})`
                    : t === "plagues"
                      ? `Epidemics (${s.epidemics.length})`
                      : t === "disasters"
                        ? "Disasters"
                        : t === "people"
                          ? `People (${s.figures.length.toLocaleString()})`
                          : t === "artifacts"
                            ? `Artifacts (${s.artifacts.length})`
                            : t === "timeline"
                              ? "Timeline"
                              : "History"}
          </button>
        ))}
      </div>

      {tab === "polities" && (
        <table className="plan-table chron-table" data-testid="polities">
          <thead>
            <tr>
              <th>Polity</th>
              <th>Government</th>
              <th className="num-cell">Habitats</th>
              <th className="num-cell">Population</th>
              <th className="num-cell">Founded</th>
              <th>Allies</th>
              <th className="num-cell" title="Ill repute from wars started, alliances broken and conquests">
                Infamy
              </th>
              <th>Your standing</th>
              <th>At war</th>
            </tr>
          </thead>
          <tbody>
            {living.slice(0, 120).map((p) => {
              const wars = s.warsOf(p.id);
              return (
                <tr key={p.id} className="clickable" onClick={() => showPolity(p.id)}>
                  <td>
                    {p.name}
                    {s.polityEpithet(p) ? <span className="sub"> {s.polityEpithet(p)}</span> : null}
                  </td>
                  <td className="sub">{GOV[p.gov].label}</td>
                  <td className="num-cell">{p.members}</td>
                  <td className="num-cell">{fmtPop(p.population)}</td>
                  <td className="num-cell">{p.founded}</td>
                  <td>{s.alliesOf(p.id).length || ""}</td>
                  <td className="num-cell">{p.infamy >= 0.05 ? p.infamy.toFixed(2) : ""}</td>
                  <td>
                    <StandingLabelCell label={game.reputation.standing(s, p.id, game.clock.t).label} />
                  </td>
                  <td className={wars.length ? "warn" : ""}>{wars.map((w) => w.name).join(", ")}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}

      {tab === "blocs" && <BlocsTab game={game} onPolity={showPolity} />}

      {tab === "timeline" && <TimelineTab game={game} ui={ui} />}

      {tab === "factions" && <FactionsTab game={game} onFocus={onFocus} />}
      {tab === "plagues" && <PlaguesTab game={game} onFocus={onFocus} />}
      {tab === "artifacts" && <ArtifactsTab game={game} onFocus={onFocus} />}
      {tab === "people" && <PeopleTab game={game} onFocus={onFocus} />}
      {tab === "disasters" && <DisastersTab game={game} onFocus={onFocus} />}

      {tab === "wars" && (
        <table className="plan-table chron-table" data-testid="wars">
          <thead>
            <tr>
              <th>War</th>
              <th>Years</th>
              <th>Attackers</th>
              <th>Defenders</th>
              <th>Cause</th>
              <th className="num-cell">Captured</th>
              <th className="num-cell">Dead</th>
              <th>Outcome</th>
            </tr>
          </thead>
          <tbody>
            {[...s.wars]
              .reverse()
              .slice(0, 200)
              .map((w) => {
                const side = (ps: number[]) =>
                  ps.length === 0
                    ? "—"
                    : `${s.polities[ps[0]!]!.name}${ps.length > 1 ? ` +${ps.length - 1}` : ""}`;
                return (
                  <tr key={w.id} className={w.end === null ? "active" : ""}>
                    <td>{w.name}</td>
                    <td className="num-cell">
                      {w.start}–{w.end ?? "now"}
                    </td>
                    <td>{side(w.attackers)}</td>
                    <td>{side(w.defenders)}</td>
                    <td className="sub">{w.cause}</td>
                    <td className="num-cell">{w.captured}</td>
                    <td className="num-cell">{fmtPop(w.casualties)}</td>
                    <td className={w.end === null ? "warn" : "sub"}>{w.outcome ?? "ongoing"}</td>
                  </tr>
                );
              })}
          </tbody>
        </table>
      )}

      {tab === "events" && (
        <>
          <label className="horizon">
            Show
            <select value={kind} onChange={(e) => setKind(e.target.value as EventKind | "all")}>
              <option value="all">All major events</option>
              {Object.entries(KIND_LABEL).map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </select>
          </label>
          <ul className="chron long" data-testid="events">
            {events.map((e, n) => (
              <li key={n} className={e.kind}>
                <span className="yr">{e.year}</span>
                <button
                  className="link"
                  onClick={() => e.habitats[0] !== undefined && e.habitats[0] >= 0 && onFocus(e.habitats[0])}
                >
                  {e.text}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function StandingLabelCell({ label }: { label: StandingLabel }) {
  return <span className={`standing standing-${label.toLowerCase()}`}>{label}</span>;
}

/**
 * Alliance blocs ("communities"): groups of three or more polities joined by alliances, with their
 * combined weight and how much their members trust one another.
 */
function BlocsTab({ game, onPolity }: { game: Game; onPolity: (p: number) => void }) {
  const s = game.society;
  const blocs = s.blocs();
  if (blocs.length === 0)
    return <p className="hint">No alliance bloc of three or more polities stands today.</p>;
  return (
    <table className="plan-table chron-table" data-testid="blocs">
      <thead>
        <tr>
          <th>Bloc</th>
          <th className="num-cell">Members</th>
          <th className="num-cell">Habitats</th>
          <th className="num-cell">Population</th>
          <th className="num-cell" title="Mean trust between members">
            Trust
          </th>
          <th>Polities</th>
        </tr>
      </thead>
      <tbody>
        {blocs.slice(0, 60).map((b) => {
          const ps = b.map((id) => s.polities[id]!);
          let trust = 0;
          let pairs = 0;
          for (const a of b)
            for (const c of b)
              if (a !== c) {
                trust += s.trustOf(a, c);
                pairs++;
              }
          return (
            <tr key={b[0]} className="clickable" onClick={() => onPolity(b[0]!)}>
              <td>Bloc of the {ps[0]!.name}</td>
              <td className="num-cell">{b.length}</td>
              <td className="num-cell">{ps.reduce((x, p) => x + p.members, 0)}</td>
              <td className="num-cell">{fmtPop(ps.reduce((x, p) => x + p.population, 0))}</td>
              <td className="num-cell">{Math.round((trust / Math.max(pairs, 1)) * 100)} %</td>
              <td className="sub">
                {ps
                  .slice(0, 4)
                  .map((p) => p.name)
                  .join(", ")}
                {ps.length > 4 ? ` +${ps.length - 4}` : ""}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
