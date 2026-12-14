import { DAYS_PER_YEAR } from "./calendar";
import { COURT, type HistoryArrays, type HistoryIndex } from "./record";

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

/** People who lived in the history, roughly: the most at once plus those who died of plague. */
function peopleEver(index: HistoryIndex): number {
  let peak = 0;
  for (const y of index.stats) peak = Math.max(peak, y.population ?? 0);
  let dead = 0;
  for (const y of index.stats) dead += y.plagueDeaths ?? 0;
  return peak + dead;
}

/** Rows of a log (stride n) whose kind (the value at `at`, by default the third) is k. */
function countKind(log: Int32Array, n: number, k: number, at = 2): number {
  let c = 0;
  for (let i = at; i < log.length; i += n) if (log[i] === k) c++;
  return c;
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
    {
      name: "Baubles mapped at the end",
      value: (100 * index.baubles.filter((b) => b.mappedDay >= 0).length) / Math.max(1, index.baubles.length),
      band: [5, 90],
      unit: "%",
    },
    {
      name: "Year the first bauble was mapped",
      value:
        Math.min(...index.baubles.filter((b) => b.mappedDay >= 0).map((b) => b.mappedDay), Infinity) /
        DAYS_PER_YEAR,
      band: [10, 500],
      unit: "",
    },
    {
      name: "Expedition hauls per century",
      value: (100 * sum("hauls")) / years,
      band: [20, 20000],
      unit: "",
    },
    {
      name: "Rare finds per century",
      value: (100 * index.artifacts.length) / years,
      band: [3, 2000],
      unit: "",
    },
    {
      name: "Plague outbreaks per century",
      value: (100 * index.strains.filter((s) => s.parent < 0).length) / years,
      band: [1, 200],
      unit: "",
    },
    {
      name: "Plague deaths (share of all people ever)",
      value: (100 * sum("plagueDeaths")) / Math.max(1, peopleEver(index)),
      band: [0.05, 30],
      unit: "%",
    },
    {
      name: "Faiths founded per century",
      value: (100 * (index.faiths ?? []).filter((f) => f.founded > 0).length) / years,
      band: [1, 60],
      unit: "",
    },
    {
      name: "Holy wars and wars of liberation per century",
      value: (100 * index.wars.filter((w) => w.cause === "faith" || w.cause === "liberation").length) / years,
      band: [1, 100],
      unit: "",
    },
    {
      name: "Guilds founded per century",
      value: (100 * (index.guilds ?? []).length) / years,
      band: [2, 500],
      unit: "",
    },
    {
      name: "Company states over the history",
      value: (index.guilds ?? []).filter((g) => g.company >= 0).length,
      band: [1, 100],
      unit: "",
    },
    {
      name: "Outlaw raids per century",
      value: (100 * (index.bands ?? []).reduce((a, b) => a + b.raids, 0)) / years,
      band: [10, 20000],
      unit: "",
    },
    {
      name: "Slave raids per century",
      value: arrays ? (100 * countKind(arrays.raidLog, 5, 3)) / years : 0,
      band: [1, 2000],
      unit: "",
    },
    {
      name: "Academies founded per century",
      value: (100 * (index.academies ?? []).length) / years,
      band: [1, 300],
      unit: "",
    },
    {
      name: "Old minds woken over the history",
      value: (index.ais ?? []).filter((a) => a.woke >= 0).length,
      band: [2, 40],
      unit: "",
    },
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
    // court.log rows are day, kind, …: the kind is the second value.
    const court = arrays.courtLog ?? new Int32Array(0);
    const courtKind = (k: number) => countKind(court, 6, k, 1);
    checks.push(
      {
        name: "Regencies per century",
        value: (100 * courtKind(COURT.regency)) / years,
        band: [1, 300],
        unit: "",
      },
      {
        name: "Habitats bought per century",
        value: (100 * courtKind(COURT.bought)) / years,
        band: [1, 3000],
        unit: "",
      },
    );
  }
  checks.push(
    { name: "Merchant ships at the end", value: last.merchants ?? 0, band: [100, 2500], unit: "" },
    {
      name: "Merchant voyages in the last year",
      value: last.merchantVoyages ?? 0,
      band: [100, 50000],
      unit: "",
    },
    {
      name: "Factions per century",
      value: (100 * (index.factions ?? []).length) / years,
      band: [2, 500],
      unit: "",
    },
    {
      name: "Factions that rose and seceded",
      value: (index.factions ?? []).filter((f) => f.outcome === 4).length,
      band: [1, 400],
      unit: "",
    },
  );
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
