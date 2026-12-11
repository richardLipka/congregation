import type { HistoryIndex } from "./record";

/**
 * Health report of a recorded history (history-engine-design.md §12): the numbers to look at after a
 * run, each with the band it is expected to fall in. Milestone 1 checks settlement only.
 */
export interface HealthCheck {
  name: string;
  value: number;
  /** Expected band [lo, hi]; outside it the check is flagged. */
  band: [number, number];
  unit: string;
}

export function healthChecks(index: HistoryIndex): HealthCheck[] {
  const s = index.stats;
  const at = (year: number) => s.find((x) => x.year >= year) ?? s[s.length - 1]!;
  const last = s[s.length - 1]!;
  const settleable = index.count * 0.89;
  const halfYear = s.find((x) => x.settled >= settleable / 2)?.year ?? Infinity;
  const peakFlight = Math.max(...s.map((x) => x.inFlight));
  return [
    { name: "Settled at the end", value: last.settled / settleable, band: [0.6, 1], unit: "share" },
    {
      name: "Settled after 100 years",
      value: at(100).settled / settleable,
      band: [0.02, 0.4],
      unit: "share",
    },
    { name: "Year half the system is settled", value: halfYear, band: [150, 600], unit: "year" },
    { name: "Polities at the end", value: last.polities, band: [20, 2000], unit: "" },
    { name: "Most ships in flight at once", value: peakFlight, band: [5, 5000], unit: "" },
  ];
}

export function healthReport(index: HistoryIndex): string {
  const lines = healthChecks(index).map((c) => {
    const ok = c.value >= c.band[0] && c.value <= c.band[1];
    const v = c.unit === "share" ? `${(100 * c.value).toFixed(1)} %` : String(Math.round(c.value));
    const band =
      c.unit === "share"
        ? `${(100 * c.band[0]).toFixed(0)}–${(100 * c.band[1]).toFixed(0)} %`
        : `${c.band[0]}–${c.band[1]}`;
    return `${ok ? "  ok  " : "  !!  "}${c.name.padEnd(34)} ${v.padStart(9)}   (expected ${band})`;
  });
  return ["Health report", ...lines].join("\n");
}
