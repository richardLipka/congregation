import { DAYS_PER_YEAR } from "./calendar";
import type { HistoryArrays, HistoryIndex } from "./record";

/**
 * Health report of a recorded history (history-engine-design.md §12): the numbers to look at after a
 * run, each with the band it is expected to fall in. Settlement pace is left to the economy, so the
 * bands are broad; they flag a history that stalled, exploded or went quiet.
 */
export interface HealthCheck {
  name: string;
  value: number;
  /** Expected band [lo, hi]; outside it the check is flagged. */
  band: [number, number];
  unit: string;
}

export function healthChecks(index: HistoryIndex, arrays?: HistoryArrays): HealthCheck[] {
  const s = index.stats;
  const last = s[s.length - 1]!;
  const years = Math.max(1, last.year);
  const settleable = index.count * 0.89;
  const halfYear = s.find((x) => x.everSettled >= settleable / 2)?.year ?? Infinity;
  const peakFlight = Math.max(...s.map((x) => x.inFlight));
  const sum = (k: keyof (typeof s)[number]) => s.reduce((a, x) => a + (x[k] as number), 0);
  const checks: HealthCheck[] = [
    { name: "Held at the end", value: last.settled / settleable, band: [0.3, 1], unit: "share" },
    { name: "Year half the system was reached", value: halfYear, band: [100, 700], unit: "year" },
    { name: "Polities at the end", value: last.polities, band: [20, 3000], unit: "" },
    { name: "Most ships in flight at once", value: peakFlight, band: [5, 5000], unit: "" },
    {
      name: "Habitats abandoned per century",
      value: (100 * sum("abandoned")) / years,
      band: [5, 5000],
      unit: "",
    },
    { name: "Convoys recorded per year", value: sum("convoys") / years, band: [20, 600], unit: "" },
    { name: "Coups per century", value: (100 * sum("coups")) / years, band: [1, 500], unit: "" },
    { name: "Chronicle events per year", value: index.events.length / years, band: [3, 80], unit: "" },
    { name: "Wars per century", value: (100 * index.wars.length) / years, band: [20, 600], unit: "" },
    {
      name: "Wars begun on stale or false news per century",
      value: (100 * index.wars.filter((w) => w.misled > 0).length) / years,
      band: [1, 200],
      unit: "",
    },
    {
      name: "Habitats conquered per century",
      value: (100 * sum("conquests")) / years,
      band: [5, 5000],
      unit: "",
    },
    {
      name: "Mean war (years)",
      value:
        index.wars.filter((w) => w.end >= 0).reduce((a, w) => a + (w.end - w.start), 0) /
        DAYS_PER_YEAR /
        Math.max(1, index.wars.filter((w) => w.end >= 0).length),
      band: [2.5, 15],
      unit: "",
    },
  ];
  if (arrays) {
    const r = arrays.reign;
    let n = 0;
    let len = 0;
    for (let k = 0; k < r.length; k += 5)
      if (r[k + 3]! >= 0) {
        n++;
        len += (r[k + 3]! - r[k + 2]!) / DAYS_PER_YEAR;
      }
    checks.push({ name: "Mean reign (years)", value: n ? len / n : 0, band: [6, 35], unit: "" });
  }
  return checks;
}

export function healthReport(index: HistoryIndex, arrays?: HistoryArrays): string {
  const lines = healthChecks(index, arrays).map((c) => {
    const ok = c.value >= c.band[0] && c.value <= c.band[1];
    const v = c.unit === "share" ? `${(100 * c.value).toFixed(1)} %` : c.value.toFixed(c.value < 10 ? 1 : 0);
    const band =
      c.unit === "share"
        ? `${(100 * c.band[0]).toFixed(0)}–${(100 * c.band[1]).toFixed(0)} %`
        : `${c.band[0]}–${c.band[1]}`;
    return `${ok ? "  ok  " : "  !!  "}${c.name.padEnd(34)} ${v.padStart(9)}   (expected ${band})`;
  });
  return ["Health report", ...lines].join("\n");
}
