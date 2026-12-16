import { useMemo, useState } from "react";
import type { Game } from "../game";
import { DAYS_PER_YEAR } from "../hist/calendar";
import { SKILLS } from "../hist/people";
import { REIGN_END, type HistoryEvent, type YearStats } from "../hist/record";
import type { HistoryReplay } from "../hist/replay";
import { fmtPop } from "./format";
import type { UiState } from "./store";

const yearOf = (day: number) => Math.floor(day / DAYS_PER_YEAR);

/**
 * The history of the Occupation as the player's own day knows it (history-engine-design.md §13): the
 * houses that ruled each realm, its people and their families, and the years charted. Everything
 * comes from the live history, which ends today: nothing after the current day is shown.
 */
export function HistoryBook({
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
  void ui.liveVersion;
  const [tab, setTab] = useState<"dynasties" | "charts">("dynasties");
  const rp = game.replay;
  const live = game.live;
  return (
    <div className="chronicle panel history-book" data-testid="history-book">
      <div className="plan-header">
        <h3>The Book of the Occupation</h3>
        {rp && <span className="sub">to year {rp.year}</span>}
        <div className="tabs" role="tablist">
          {(["dynasties", "charts"] as const).map((t) => (
            <button
              key={t}
              role="tab"
              aria-selected={tab === t}
              className={tab === t ? "active" : ""}
              onClick={() => setTab(t)}
              data-testid={`book-${t}`}
            >
              {t === "dynasties" ? "Dynasties" : "Charts"}
            </button>
          ))}
        </div>
        <button className="close" onClick={onClose} title="Close (B)">
          ✕
        </button>
      </div>
      {!rp ? (
        <p className="hint">
          {ui.liveMissing
            ? "No recorded history ships for this world."
            : live?.status === "catching-up"
              ? `Living through the years up to the start… ${Math.round(live.progress * 100)} %`
              : "Reading the chronicle…"}
        </p>
      ) : tab === "dynasties" ? (
        <Dynasties rp={rp} game={game} ui={ui} onFocus={onFocus} />
      ) : (
        <Charts rp={rp} onFocus={onFocus} />
      )}
    </div>
  );
}

// ------------------------------------------------------------------------------------------ dynasties

function Dynasties({
  rp,
  game,
  ui,
  onFocus,
}: {
  rp: HistoryReplay;
  game: Game;
  ui: UiState;
  onFocus: (id: number) => void;
}) {
  const captain = rp.index.captain ?? -1;
  const sel = ui.selected;
  const start =
    sel !== null && rp.owners[sel]! >= 0 ? rp.owners[sel]! : captain >= 0 ? rp.personPolity(captain) : -1;
  const [polity, setPolity] = useState(start);
  const [person, setPerson] = useState(captain);
  const [query, setQuery] = useState("");
  // Realms living today, largest first; a search reaches the fallen too.
  const realms = useMemo(() => {
    const held = rp.holdings();
    const q = query.trim().toLowerCase();
    const list = rp.index.polities
      .map((p, id) => ({ id, name: p.name, held: held.get(id) ?? 0, founded: p.founded }))
      .filter((p) => p.founded <= rp.day && (q ? p.name.toLowerCase().includes(q) : p.held > 0));
    return list.sort((a, b) => b.held - a.held).slice(0, 80);
  }, [rp, query]);
  const pol = polity >= 0 ? polity : (realms[0]?.id ?? -1);
  const reigns = pol >= 0 ? rp.reigns(pol) : [];
  const houses = pol >= 0 ? rp.houses(pol) : [];
  const ruler = reigns.length && reigns[reigns.length - 1]!.to < 0 ? reigns[reigns.length - 1]!.person : -1;
  const shown = rp.known(person) ? person : ruler;
  const cap = pol >= 0 ? rp.index.polities[pol]!.capital : -1;

  return (
    <div className="book-dyn">
      <div className="book-realms">
        <input placeholder="Find a realm…" value={query} onChange={(e) => setQuery(e.target.value)} />
        {captain >= 0 && (
          <button className="link" onClick={() => setPerson(captain)} data-testid="book-captain">
            Your family
          </button>
        )}
        <ul>
          {realms.map((r) => (
            <li key={r.id}>
              <button
                className={r.id === pol ? "link active" : "link"}
                onClick={() => {
                  setPolity(r.id);
                  setPerson(-1);
                }}
              >
                {r.name}
              </button>{" "}
              <span className="sub">{r.held > 0 ? r.held : "fallen"}</span>
            </li>
          ))}
        </ul>
      </div>
      {pol >= 0 && (
        <div className="book-reigns" data-testid="book-reigns">
          <h4>
            {cap >= 0 ? (
              <button className="link" onClick={() => onFocus(cap)}>
                {rp.index.polities[pol]!.name}
              </button>
            ) : (
              rp.index.polities[pol]!.name
            )}
          </h4>
          {houses.length > 0 && (
            <p className="sub" data-testid="book-houses">
              Houses:{" "}
              {houses.map((h, k) => (
                <span key={`${h.family}-${k}`}>
                  {k > 0 ? " · " : ""}
                  {h.family}{" "}
                  <span className="sub">
                    ({h.reigns} reign{h.reigns === 1 ? "" : "s"}, {yearOf(h.from)}–
                    {h.to < 0 ? "ruling" : yearOf(h.to)})
                  </span>
                </span>
              ))}
            </p>
          )}
          <ol className="replay-reigns">
            {reigns
              .slice(-40)
              .reverse()
              .map((r, k) => (
                // Two reigns can begin on one day (a ruler dead on the day of the crowning).
                <li key={`${r.from}-${r.person}-${k}`}>
                  <button className="link" onClick={() => setPerson(r.person)}>
                    {rp.personName(r.person)}
                  </button>{" "}
                  <span className="sub">
                    {yearOf(r.from)}–{r.to < 0 ? "" : `${yearOf(r.to)}, ${REIGN_END[r.end]}`}
                  </span>
                </li>
              ))}
            {reigns.length === 0 && <li className="sub">No rulers recorded.</li>}
          </ol>
        </div>
      )}
      {shown >= 0 && <PersonCard rp={rp} x={shown} captain={captain} game={game} onPick={setPerson} />}
    </div>
  );
}

function PersonCard({
  rp,
  x,
  captain,
  game,
  onPick,
}: {
  rp: HistoryReplay;
  x: number;
  captain: number;
  game: Game;
  onPick: (x: number) => void;
}) {
  const p = rp.person(x);
  const life = rp.lifespan(x);
  // Ancestors, nearest first (only those the record knows).
  const ancestors: number[] = [];
  for (let k = p.parent; k >= 0 && rp.known(k) && ancestors.length < 8; k = rp.parentOf(k)) ancestors.push(k);
  const kids = rp.children(x);
  const held = rp.reignsOf(x);
  const link = (y: number) =>
    rp.known(y) ? (
      <button className="link" onClick={() => onPick(y)}>
        {rp.personName(y)}
      </button>
    ) : null;
  return (
    <div className="book-person" data-testid="book-person">
      <h4>
        {p.name}
        {x === captain && <span className="sub"> (you)</span>}
      </h4>
      <p className="sub">
        Born in year {life.born}
        {x === captain && game.world.habitats[game.start.home]
          ? ` at ${game.world.habitats[game.start.home]!.name}`
          : ""}{" "}
        · {p.alive ? `living, ${p.age}` : `died in year ${life.died} at ${p.age}, ${p.fate}`}
      </p>
      {p.traits.length > 0 && <p>{p.traits.join(", ")}</p>}
      <p className="sub">{SKILLS.map((s, k) => `${s} ${p.skills[k]}`).join(" · ")}</p>
      {held.length > 0 && (
        <p>
          {held.map((r, k) => (
            <span key={k}>
              {k > 0 ? "; " : ""}
              {rp.rulerTitle(r.polity)} of the {rp.index.polities[r.polity]!.name} {yearOf(r.from)}–
              {r.to < 0 ? "" : yearOf(r.to)}
            </span>
          ))}
        </p>
      )}
      {p.spouse >= 0 && rp.known(p.spouse) && <p>Married to {link(p.spouse)}</p>}
      {ancestors.length > 0 && (
        <p data-testid="book-ancestors">
          {ancestors.map((y, k) => (
            <span key={y}>
              {k === 0 ? "Child of " : " ← "}
              {link(y)}
            </span>
          ))}
        </p>
      )}
      {kids.length > 0 && (
        <p data-testid="book-children">
          Children:{" "}
          {kids.map((y, k) => (
            <span key={y}>
              {k > 0 ? ", " : ""}
              {link(y)}
            </span>
          ))}
        </p>
      )}
    </div>
  );
}

// --------------------------------------------------------------------------------------------- charts

const MEASURES: [keyof YearStats, string, (v: number) => string][] = [
  ["population", "People", fmtPop],
  ["settled", "Habitats held", (v) => v.toLocaleString("en")],
  ["polities", "Realms", (v) => v.toLocaleString("en")],
  ["wars", "Wars going on", (v) => String(v)],
  ["battles", "Battles", (v) => String(v)],
  ["trade", "Trade", (v) => v.toExponential(1)],
  ["plagueDeaths", "Plague deaths", fmtPop],
  ["famine", "Famine deaths", fmtPop],
  ["people", "Notable people", (v) => v.toLocaleString("en")],
  ["mapped", "Baubles mapped", (v) => String(v)],
];

const W = 640;
const H = 180;
const PAD = { l: 52, r: 10, t: 10, b: 22 };

/**
 * One measure of the years up to today, and the chronicle of a year clicked on the chart (hover shows
 * the value of a year; click lists what happened in it).
 */
function Charts({ rp, onFocus }: { rp: HistoryReplay; onFocus: (id: number) => void }) {
  const [measure, setMeasure] = useState(0);
  const [hover, setHover] = useState<number | null>(null);
  const [year, setYear] = useState<number | null>(null);
  const [key, label, fmt] = MEASURES[measure]!;
  const today = rp.year;
  const stats = useMemo(() => rp.index.stats.filter((s) => s.year <= today), [rp, today]);
  const max = Math.max(1, ...stats.map((s) => s[key] as number));
  const x = (y: number) => PAD.l + (y / Math.max(1, today)) * (W - PAD.l - PAD.r);
  const yv = (v: number) => H - PAD.b - (v / max) * (H - PAD.t - PAD.b);
  const path = stats
    .map((s, k) => `${k ? "L" : "M"}${x(s.year).toFixed(1)},${yv(s[key] as number).toFixed(1)}`)
    .join("");
  const ticks = [0, 0.5, 1].map((f) => f * max);
  const yearAt = (px: number) =>
    Math.max(0, Math.min(today, Math.round(((px - PAD.l) / (W - PAD.l - PAD.r)) * today)));
  const hs = hover !== null ? stats.find((s) => s.year === hover) : undefined;
  const events = useMemo(() => (year === null ? [] : eventsOfYear(rp, year)), [rp, year]);
  const centuries = [];
  for (let c = 0; c <= today; c += 100) centuries.push(c);

  return (
    <div className="book-charts">
      <div className="seg" role="radiogroup" aria-label="Measure">
        {MEASURES.map(([k, l], i) => (
          <button
            key={k}
            role="radio"
            aria-checked={i === measure}
            className={i === measure ? "active" : ""}
            onClick={() => setMeasure(i)}
            data-testid={`chart-${k}`}
          >
            {l}
          </button>
        ))}
      </div>
      <svg
        className="book-chart"
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={`${label} by year, from the landing to year ${today}`}
        data-testid="book-chart"
        onMouseMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setHover(yearAt(((e.clientX - r.left) / r.width) * W));
        }}
        onMouseLeave={() => setHover(null)}
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setYear(yearAt(((e.clientX - r.left) / r.width) * W));
        }}
      >
        {ticks.map((v) => (
          <g key={v}>
            <line className="grid" x1={PAD.l} x2={W - PAD.r} y1={yv(v)} y2={yv(v)} />
            <text className="tick" x={PAD.l - 4} y={yv(v) + 3} textAnchor="end">
              {fmt(v)}
            </text>
          </g>
        ))}
        {centuries.map((c) => (
          <text key={c} className="tick" x={x(c)} y={H - 6} textAnchor="middle">
            {c}
          </text>
        ))}
        <path className="line" d={path} />
        {year !== null && <line className="picked" x1={x(year)} x2={x(year)} y1={PAD.t} y2={H - PAD.b} />}
        {hs && (
          <g>
            <line className="cross" x1={x(hs.year)} x2={x(hs.year)} y1={PAD.t} y2={H - PAD.b} />
            <circle className="dot" cx={x(hs.year)} cy={yv(hs[key] as number)} r={4} />
            <text
              className="tip"
              x={Math.min(x(hs.year) + 6, W - 120)}
              y={PAD.t + 12}
              data-testid="book-chart-tip"
            >
              Year {hs.year}: {fmt(hs[key] as number)}
            </text>
          </g>
        )}
      </svg>
      <p className="sub">{label} by year, to today. Click a year to read its chronicle.</p>
      {year !== null && (
        <div data-testid="book-year">
          <h4>Year {year}</h4>
          <ul className="chron long">
            {events.map((e, k) => (
              <li key={k}>
                <span className="sub">day {Math.floor(e.day - year * DAYS_PER_YEAR)}</span>{" "}
                <button
                  className="link"
                  onClick={() => e.habitats[0] !== undefined && onFocus(e.habitats[0])}
                >
                  {e.text}
                </button>
              </li>
            ))}
            {events.length === 0 && <li className="sub">Nothing of note was recorded.</li>}
          </ul>
        </div>
      )}
    </div>
  );
}

/** Events of one year, up to the replay day (a year not yet over shows only what has happened). */
function eventsOfYear(rp: HistoryReplay, year: number): HistoryEvent[] {
  const from = year * DAYS_PER_YEAR;
  const to = Math.min((year + 1) * DAYS_PER_YEAR, rp.day + 1);
  return rp.index.events.filter((e) => e.day >= from && e.day < to).slice(0, 200);
}
