import { useState } from "react";
import type { Game } from "../game";
import { mapColoring, type MapMode } from "../render/societyColors";
import { TRAFFIC_COLOR } from "../render/TrafficLayer";
import { GOV, HEAD_TITLE } from "../hist/govern";
import { dayOfYear, yearOfDay } from "../hist/calendar";
import { standingIn, welcomeIn, type StandingLabel } from "../hist/liveState";
import { WAR_OUTCOMES, type HistoryEvent, type HistoryEventKind } from "../hist/record";
import { useTicker } from "./App";
import { MerchantsSection, StandingLine } from "./FleetViews";
import { FactionsTab, HabitatAffairs, MarketTable, MerchantsTab, PlaguesTab } from "./IncidentViews";
import { TimelineTab, YearChart } from "./Timeline";
import { fmtPop } from "./format";
import type { UiState } from "./store";

const INDEX_LABEL = {
  industry: "Industry",
  agriculture: "Agriculture",
  culture: "Culture",
  finances: "Finances",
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

/**
 * Society section of the habitat panel, from the live world: its realm and ruler, people, standing,
 * current affairs, fortunes, prosperity indices, market and merchants, and its history up to today.
 */
export function SocietySection({
  game,
  id,
  onFocus,
}: {
  game: Game;
  id: number;
  onFocus: (id: number) => void;
}) {
  useTicker(1);
  const live = game.live;
  const st = live?.state;
  const view = live?.view;
  const h = game.world.habitats[id]!;
  if (!live || !st || !view) return null;
  const events = view.eventsAt(id, 10);

  if (h.type === "bauble") {
    const b = view.baubleAt(id);
    const opened = b >= 0 ? view.openingsOf(b).filter((d) => d <= st.day) : [];
    return (
      <section data-testid="bauble">
        <h3>Society</h3>
        <p className="hint">
          {opened.length
            ? `A bauble opened ${opened.length === 1 ? "once" : `${opened.length} times`}, last in year ${yearOfDay(opened[opened.length - 1]!)}. No one lives here.`
            : "A sealed bauble. No one lives here; it opens on its own schedule, or to those who can crack it."}
        </p>
        <EventList events={events} onFocus={onFocus} />
      </section>
    );
  }

  const owner = st.owner[id]!;
  const fortunes = view.popSeries(id);
  const fortuneChart = fortunes.values.some((v) => v > 0) && fortunes.years.length >= 3 && (
    <div className="fortunes">
      <YearChart
        title="People, by year"
        years={fortunes.years}
        values={fortunes.values}
        format={fmtPop}
        marker={null}
        onPick={(yr) => game.store.set({ historyView: yr, mapMode: "polity" })}
        testId="fortunes"
      />
    </div>
  );

  if (owner < 0) {
    return (
      <section data-testid="society">
        <h3>Society</h3>
        <p className="hint">
          {view.settlement(id) && view.settlement(id)!.day <= st.day
            ? "Abandoned: its people gone."
            : "Uninhabited ruin from an earlier Occupation."}{" "}
          Restored {Math.round(st.integrity[id]! * 100)} %.
        </p>
        {fortuneChart}
        <EventList events={events} onFocus={onFocus} />
      </section>
    );
  }

  const P = live.polity(owner);
  const name = (p: number) => live.polity(p)?.name ?? view.index.polities[p]?.name ?? "?";
  const settled = view.settlement(id);
  const d = live.detail?.habitat === id ? live.detail : null;
  const wars = (P?.wars ?? []).map((w) => view.index.wars[w]).filter((w) => w !== undefined);
  return (
    <section data-testid="society">
      <h3>Society</h3>
      <div className="polity-line">
        <b data-testid="polity-name">{P?.name ?? name(owner)}</b>
        <span className="sub">
          {P ? GOV[P.gov].label : ""}
          {P?.capital === id ? " · capital" : ""}
        </span>
      </div>
      {P && P.ruler >= 0 && (
        <p className="hint" data-testid="head">
          {HEAD_TITLE[P.gov]} {view.personName(P.ruler)}
          {P.regent >= 0 ? `, under the regent ${view.personName(P.regent)}` : ""}
          {P.overlord >= 0 ? ` · vassal of the ${name(P.overlord)}` : ""}
        </p>
      )}
      <dl>
        <dt>Population</dt>
        <dd>{fmtPop(st.pop[id]!)}</dd>
        <dt>Restored</dt>
        <dd>{Math.round(st.integrity[id]! * 100)} %</dd>
        <dt>Settled</dt>
        <dd>
          {settled === null || settled.day <= 0
            ? "cradle of the Occupation"
            : `year ${yearOfDay(settled.day)} (${yearOfDay(st.day) - yearOfDay(settled.day)} yr ago)`}
        </dd>
        <dt>Loyalty</dt>
        <dd>{Math.round(st.loyalty[id]! * 100)} %</dd>
        {P && (
          <>
            <dt>Realm</dt>
            <dd>
              {P.members} habitats · {fmtPop(P.population)} people · tax {Math.round(P.tax * 100)} %
              {P.slavery ? " · slavery allowed" : ""}
            </dd>
          </>
        )}
      </dl>
      {st.captain >= 0 && (
        <p className="hint">
          Your standing: <StandingLine standing={standingIn(st, owner)} testId="standing" />
          {!welcomeIn(st, id) && <b className="warn"> · its ports refuse you</b>}
        </p>
      )}
      {wars.length > 0 && (
        <p className="warn" data-testid="at-war">
          At war: {wars.map((w) => w!.name).join(", ")}
        </p>
      )}
      {P && P.allies.length > 0 && <p className="hint">Allied with {P.allies.map(name).join(", ")}</p>}
      <HabitatAffairs game={game} id={id} onFocus={onFocus} />
      {fortuneChart}
      <div className="ibars" data-testid="indices">
        <Bar label="Prosperity" value={st.prosperity[id]!} testId="prosperity" />
        {d &&
          (Object.keys(INDEX_LABEL) as (keyof typeof INDEX_LABEL)[]).map((k) => (
            <Bar key={k} label={INDEX_LABEL[k]} value={d.indices[k]} />
          ))}
      </div>
      <MarketTable game={game} id={id} />
      <MerchantsSection game={game} id={id} />
      <EventList events={events} onFocus={onFocus} />
    </section>
  );
}

function EventList({ events, onFocus }: { events: HistoryEvent[]; onFocus: (id: number) => void }) {
  if (events.length === 0) return null;
  return (
    <>
      <h4>History</h4>
      <ul className="chron" data-testid="habitat-events">
        {events.map((e, n) => (
          <li key={n} className={e.kind}>
            <span className="yr">{yearOfDay(e.day)}</span>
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
  useTicker(1);
  const live = game.live;
  const st = live?.state ?? null;
  const view = live?.view ?? null;
  const ready = !!st;
  const viewYear = ui.mapMode === "polity" && view ? ui.historyView : null;
  void ui.reachVersion;
  const coloring = mapColoring(ready || ui.mapMode === "reach" ? ui.mapMode : "type", st, [], ui.selected, {
    viewOwners: viewYear !== null ? view!.ownersOn(dayOfYear(viewYear)) : null,
    names: (p) => live?.polity(p)?.name ?? view?.index.polities[p]?.name ?? "?",
    reach: game.reach,
  });
  const modes: [MapMode, string][] = [
    ["type", "Type"],
    ["polity", "Realms"],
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
          {ui.mapMode === "standing" && <li className="hint">How each realm regards you:</li>}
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
        Traffic
      </label>
      {ui.showTraffic && (
        <div className="traffic-key">
          {(["trade", "rail"] as const).map((k) => (
            <span key={k}>
              <i style={{ background: TRAFFIC_COLOR[k] }} />
              {k === "trade" ? "known merchants" : "railgun food"}
            </span>
          ))}
        </div>
      )}
    </section>
  );
}

/** Progress while the world is brought from its last recorded keyframe to the start of the game. */
export function HistoryOverlay({ game, ui }: { game: Game; ui: UiState }) {
  useTicker(4);
  void ui.liveVersion;
  const live = game.live;
  if (ui.liveMissing) return null;
  if (live && (live.status === "ready" || live.status === "error")) return null;
  const catching = live?.status === "catching-up";
  return (
    <div className="history-overlay panel" data-testid="history-progress">
      <div>
        {catching ? (
          <>
            Bringing the world to year <b>{game.start.year}</b>…
          </>
        ) : (
          "Reading the chronicle of the Occupation…"
        )}
      </div>
      <div className="propbar">
        <div style={{ width: `${Math.round((live?.progress ?? 0) * 100)}%` }} />
      </div>
      <div className="hint">The clock waits until the world is ready.</div>
    </div>
  );
}

const KIND_LABEL: Partial<Record<HistoryEventKind, string>> = {
  war: "Wars",
  peace: "Peace",
  diplomacy: "Diplomacy",
  secession: "Secessions",
  independence: "New realms",
  battle: "Battles",
  siege: "Sieges",
  annexation: "Annexations",
  succession: "Successions",
  coup: "Coups",
  regency: "Regencies",
  faction: "Factions",
  plague: "Epidemics",
  storm: "Solar storms",
  collision: "Collisions",
  relief: "Railgun relief",
  crisis: "Crises",
  faith: "Faiths",
  reform: "Reforms",
  captain: "Your captain",
};

type ChronicleTab = "polities" | "wars" | "factions" | "plagues" | "merchants" | "timeline" | "events";

/** Chronicle of the Occupation up to today: realms, wars, factions, epidemics, merchants and events. */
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
  useTicker(1);
  const [tab, setTab] = useState<ChronicleTab>("polities");
  const [kind, setKind] = useState<HistoryEventKind | "all">("all");
  const live = game.live;
  const st = live?.state;
  const view = live?.view;
  if (!live || !st || !view) return null;
  void ui.liveVersion;
  const year = yearOfDay(st.day);
  const living = [...st.polities].sort((a, b) => b.population - a.population);
  let settled = 0;
  let people = 0;
  for (let i = 0; i < st.owner.length; i++)
    if (st.owner[i]! >= 0) {
      settled++;
      people += st.pop[i]!;
    }
  const name = (p: number) => live.polity(p)?.name ?? view.index.polities[p]?.name ?? "?";
  const wars = view.index.wars.filter((w) => w.start <= st.day);
  const active = wars.filter((w) => w.end < 0 || w.end > st.day);
  const showPolity = (p: number) => {
    const cap = live.polity(p)?.capital ?? -1;
    if (cap >= 0) {
      game.store.set({ mapMode: "polity" });
      onFocus(cap);
    }
  };
  const events =
    tab === "events"
      ? view
          .eventsUntilNow(kind === "all" ? 300 : 5000)
          .filter((e) => kind === "all" || e.kind === kind)
          .slice(0, 300)
      : [];
  const tabs: [ChronicleTab, string][] = [
    ["polities", `Realms (${living.length})`],
    ["wars", `Wars (${active.length})`],
    ["factions", `Factions (${st.factions.length})`],
    ["plagues", "Epidemics"],
    ["merchants", `Merchants (${st.ships.length})`],
    ["timeline", "Timeline"],
    ["events", "History"],
  ];

  return (
    <div className="chronicle panel" data-testid="chronicle">
      <div className="plan-header">
        <h3>Chronicle of the Occupation</h3>
        <span className="sub">
          Year {year} · {fmtPop(people)} people · {settled.toLocaleString()} habitats settled ·{" "}
          {living.length} realms · {active.length} wars
        </span>
        <button className="close" onClick={onClose} title="Close (H)">
          ✕
        </button>
      </div>
      <div className="tabs" role="tablist">
        {tabs.map(([t, label]) => (
          <button
            key={t}
            role="tab"
            aria-selected={tab === t}
            className={tab === t ? "active" : ""}
            onClick={() => setTab(t)}
            data-testid={`tab-${t}`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === "polities" && (
        <table className="plan-table chron-table" data-testid="polities">
          <thead>
            <tr>
              <th>Realm</th>
              <th>Government</th>
              <th className="num-cell">Habitats</th>
              <th className="num-cell">Population</th>
              <th className="num-cell">Founded</th>
              <th>Allies</th>
              {st.captain >= 0 && <th>Your standing</th>}
              <th>At war</th>
            </tr>
          </thead>
          <tbody>
            {living.slice(0, 120).map((p) => (
              <tr key={p.id} className="clickable" onClick={() => showPolity(p.id)}>
                <td>
                  {p.name}
                  {p.overlord >= 0 ? <span className="sub"> (vassal)</span> : null}
                </td>
                <td className="sub">{GOV[p.gov].label}</td>
                <td className="num-cell">{p.members}</td>
                <td className="num-cell">{fmtPop(p.population)}</td>
                <td className="num-cell">{yearOfDay(p.founded)}</td>
                <td>{p.allies.length || ""}</td>
                {st.captain >= 0 && (
                  <td>
                    <StandingLabelCell label={standingIn(st, p.id).label} />
                  </td>
                )}
                <td className={p.wars.length ? "warn" : ""}>
                  {p.wars.map((w) => view.index.wars[w]?.name ?? "").join(", ")}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {tab === "timeline" && <TimelineTab game={game} ui={ui} />}
      {tab === "factions" && <FactionsTab game={game} onFocus={onFocus} />}
      {tab === "plagues" && <PlaguesTab game={game} onFocus={onFocus} />}
      {tab === "merchants" && <MerchantsTab game={game} />}

      {tab === "wars" && (
        <table className="plan-table chron-table" data-testid="wars">
          <thead>
            <tr>
              <th>War</th>
              <th>Years</th>
              <th>Attackers</th>
              <th>Defenders</th>
              <th>Cause</th>
              <th className="num-cell">Battles</th>
              <th className="num-cell">Taken</th>
              <th>Outcome</th>
            </tr>
          </thead>
          <tbody>
            {[...wars]
              .reverse()
              .slice(0, 200)
              .map((w) => {
                const on = w.end < 0 || w.end > st.day;
                const side = (ps: number[]) =>
                  ps.length === 0 ? "—" : `${name(ps[0]!)}${ps.length > 1 ? ` +${ps.length - 1}` : ""}`;
                return (
                  <tr key={w.id} className={on ? "active" : ""}>
                    <td>{w.name}</td>
                    <td className="num-cell">
                      {yearOfDay(w.start)}–{on ? "now" : yearOfDay(w.end)}
                    </td>
                    <td>{side(w.sideA)}</td>
                    <td>{side(w.sideD)}</td>
                    <td className="sub">{w.cause}</td>
                    <td className="num-cell">{w.battles}</td>
                    <td className="num-cell">{w.takenA + w.takenD}</td>
                    <td className={on ? "warn" : "sub"}>{on ? "goes on" : WAR_OUTCOMES[w.outcome]}</td>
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
            <select value={kind} onChange={(e) => setKind(e.target.value as HistoryEventKind | "all")}>
              <option value="all">All events</option>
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
                <span className="yr">{yearOfDay(e.day)}</span>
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
