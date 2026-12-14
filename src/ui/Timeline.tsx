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

/** Timeline tab of the chronicle: the Congregation's years up to today, and a slider into its past. */
export function TimelineTab({ game, ui }: { game: Game; ui: UiState }) {
  const view = game.live?.view;
  if (!view) return null;
  const now = view.year;
  const stats = view.index.stats.filter((x) => x.year <= now);
  const years = stats.map((x) => x.year);
  const sel = ui.historyView !== null && ui.historyView <= now ? ui.historyView : null;
  const pick = (yr: number) => game.store.set({ historyView: yr, mapMode: "polity" });
  const at = sel !== null ? stats.find((x) => x.year === sel) : undefined;
  const chart = (title: string, values: number[], format: (v: number) => string, testId: string) => (
    <YearChart
      title={title}
      years={years}
      values={values}
      format={format}
      marker={sel}
      onPick={pick}
      testId={testId}
    />
  );
  const int = (v: number) => v.toFixed(0);
  return (
    <div className="timeline" data-testid="timeline">
      <div className="slider-row">
        <label>
          Political map in year <b data-testid="history-view-year">{sel ?? "now"}</b>
          <input
            type="range"
            min={0}
            max={now}
            value={sel ?? now}
            onChange={(e) => {
              const v = Number(e.target.value);
              game.store.set(v >= now ? { historyView: null } : { historyView: v, mapMode: "polity" });
            }}
            aria-label="Year shown on the political map"
            data-testid="history-slider"
          />
        </label>
        <button disabled={sel === null} onClick={() => game.store.set({ historyView: null })}>
          Present
        </button>
      </div>
      {at && (
        <p className="hint">
          Year {sel}: {fmtBig(at.population)} people on {at.settled.toLocaleString()} habitats, {at.polities}{" "}
          realms, {at.wars} wars, {at.sick} habitats sick.
        </p>
      )}
      <div className="ycharts">
        {chart(
          "Population",
          stats.map((x) => x.population),
          fmtBig,
          "chart-population",
        )}
        {chart(
          "Living realms",
          stats.map((x) => x.polities),
          int,
          "chart-polities",
        )}
        {chart(
          "Habitats sick with an epidemic",
          stats.map((x) => x.sick),
          int,
          "chart-sick",
        )}
        {chart(
          "Wars being fought",
          stats.map((x) => x.wars),
          int,
          "chart-wars",
        )}
        {chart(
          "Merchant ships",
          stats.map((x) => x.merchants ?? 0),
          int,
          "chart-merchants",
        )}
      </div>
    </div>
  );
}
