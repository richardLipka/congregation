import { useState } from "react";
import type { Game } from "../game";
import type { UiState } from "./store";

const W = 300;
const H = 92;
const PAD = { l: 38, r: 8, t: 8, b: 18 };

/**
 * A small single-series line chart over the years of the Occupation, with a hover crosshair and
 * tooltip. Clicking a year shows the political map as it was then.
 */
export function YearChart({
  title,
  years,
  values,
  format,
  marker,
  onPick,
  testId,
}: {
  title: string;
  years: number[];
  values: number[];
  format: (v: number) => string;
  marker: number | null;
  onPick: (year: number) => void;
  testId: string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  if (years.length < 2) return null;
  const y0 = years[0]!;
  const y1 = years[years.length - 1]!;
  const vmax = Math.max(...values) || 1;
  const x = (y: number) => PAD.l + ((y - y0) / (y1 - y0)) * (W - PAD.l - PAD.r);
  const y = (v: number) => H - PAD.b - (v / vmax) * (H - PAD.t - PAD.b);
  const d = values.map((v, k) => `${k ? "L" : "M"}${x(years[k]!).toFixed(1)},${y(v).toFixed(1)}`).join("");
  const yearAt = (clientX: number, el: SVGSVGElement) => {
    const r = el.getBoundingClientRect();
    const px = ((clientX - r.left) / r.width) * W;
    const yr = Math.round(y0 + ((px - PAD.l) / (W - PAD.l - PAD.r)) * (y1 - y0));
    return Math.min(Math.max(yr, y0), y1);
  };
  // Nearest sample to the hovered year (samples need not be yearly).
  let hk = -1;
  if (hover !== null)
    for (let k = 0; k < years.length; k++)
      if (hk < 0 || Math.abs(years[k]! - hover) < Math.abs(years[hk]! - hover)) hk = k;
  const ticks = [0, 0.5, 1].map((f) => f * vmax);
  return (
    <figure className="ychart" data-testid={testId}>
      <figcaption>{title}</figcaption>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        onMouseMove={(e) => setHover(yearAt(e.clientX, e.currentTarget))}
        onMouseLeave={() => setHover(null)}
        onClick={(e) => onPick(yearAt(e.clientX, e.currentTarget))}
        role="img"
        aria-label={`${title}, year ${y0} to ${y1}; peak ${format(vmax)}`}
      >
        {ticks.map((v) => (
          <g key={v}>
            <line className="grid" x1={PAD.l} x2={W - PAD.r} y1={y(v)} y2={y(v)} />
            <text className="tick" x={PAD.l - 4} y={y(v) + 3} textAnchor="end">
              {format(v)}
            </text>
          </g>
        ))}
        {[y0, Math.round((y0 + y1) / 2), y1].map((yr) => (
          <text key={yr} className="tick" x={x(yr)} y={H - 4} textAnchor="middle">
            {yr}
          </text>
        ))}
        <path className="series" d={d} />
        {marker !== null && (
          <line className="marker" x1={x(marker)} x2={x(marker)} y1={PAD.t} y2={H - PAD.b} />
        )}
        {hk >= 0 && (
          <>
            <line className="crosshair" x1={x(years[hk]!)} x2={x(years[hk]!)} y1={PAD.t} y2={H - PAD.b} />
            <circle className="dotmark" cx={x(years[hk]!)} cy={y(values[hk]!)} r={4} />
          </>
        )}
        {/* Hit area larger than the line. */}
        <rect x={PAD.l} y={0} width={W - PAD.l - PAD.r} height={H} fill="transparent" />
      </svg>
      {hk >= 0 && (
        <div className="ytip" style={{ left: `${(x(years[hk]!) / W) * 100}%` }}>
          Year {years[hk]} · <b>{format(values[hk]!)}</b>
        </div>
      )}
    </figure>
  );
}

const fmtBig = (v: number) =>
  v >= 1e9
    ? `${(v / 1e9).toFixed(1)} bn`
    : v >= 1e6
      ? `${(v / 1e6).toFixed(0)} M`
      : v >= 1e3
        ? `${(v / 1e3).toFixed(0)} k`
        : v.toFixed(0);

/** Timeline tab of the chronicle: the Congregation over six centuries, and a slider into its past. */
export function TimelineTab({ game, ui }: { game: Game; ui: UiState }) {
  const s = game.society;
  const stats = s.stats;
  const H = s.config.historyYears;
  const years = stats.map((x) => x.year);
  const view = ui.historyView;
  const pick = (yr: number) => game.store.set({ historyView: yr, mapMode: "polity" });
  const owners = view !== null ? s.ownersAt(view) : null;
  let settledThen = 0;
  if (owners) for (const o of owners) if (o >= 0) settledThen++;
  const at = view !== null ? stats.find((x) => x.year === view) : undefined;
  return (
    <div className="timeline" data-testid="timeline">
      <div className="slider-row">
        <label>
          Political map in year <b data-testid="history-view-year">{view ?? "now"}</b>
          <input
            type="range"
            min={0}
            max={H}
            value={view ?? H}
            onChange={(e) => {
              const v = Number(e.target.value);
              game.store.set(v >= H ? { historyView: null } : { historyView: v, mapMode: "polity" });
            }}
            aria-label="Year shown on the political map"
            data-testid="history-slider"
          />
        </label>
        <button disabled={view === null} onClick={() => game.store.set({ historyView: null })}>
          Present
        </button>
      </div>
      {at && (
        <p className="hint">
          Year {view}: {fmtBig(at.population)} people on {settledThen.toLocaleString()} habitats,{" "}
          {at.polities} polities, {at.wars} wars; the largest state held {at.largest} habitats.
        </p>
      )}
      <div className="ycharts">
        <YearChart
          title="Population"
          years={years}
          values={stats.map((x) => x.population)}
          format={fmtBig}
          marker={view}
          onPick={pick}
          testId="chart-population"
        />
        <YearChart
          title="Living polities"
          years={years}
          values={stats.map((x) => x.polities)}
          format={(v) => v.toFixed(0)}
          marker={view}
          onPick={pick}
          testId="chart-polities"
        />
        <YearChart
          title="Habitats of the largest state"
          years={years}
          values={stats.map((x) => x.largest)}
          format={(v) => v.toFixed(0)}
          marker={view}
          onPick={pick}
          testId="chart-largest"
        />
        <YearChart
          title="Wars being fought"
          years={years}
          values={stats.map((x) => x.wars)}
          format={(v) => v.toFixed(0)}
          marker={view}
          onPick={pick}
          testId="chart-wars"
        />
        <YearChart
          title="Habitats sick with an epidemic"
          years={years}
          values={stats.map((x) => x.sick ?? 0)}
          format={(v) => v.toFixed(0)}
          marker={view}
          onPick={pick}
          testId="chart-sick"
        />
        <YearChart
          title="Factions stirring"
          years={years}
          values={stats.map((x) => x.factions ?? 0)}
          format={(v) => v.toFixed(0)}
          marker={view}
          onPick={pick}
          testId="chart-factions"
        />
      </div>
    </div>
  );
}
