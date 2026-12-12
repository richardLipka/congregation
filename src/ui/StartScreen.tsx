import { useEffect, useMemo, useState } from "react";
import { defaultHome, type GameStart } from "../game";
import { HISTORY_YEARS, dayOfYear } from "../hist/calendar";
import { HistoryReplay, loadRecord } from "../hist/replay";
import type { HistoryData } from "../hist/record";
import { SUN_GM } from "../sim/constants";
import { Ephemeris } from "../sim/ephemeris";
import { generateWorld, type World } from "../sim/generator";
import { worldCheck } from "../sim/society/society";
import { fmtPop } from "./format";

/**
 * Before play: choose the year of the Occupation to begin in (the end of the recorded history by
 * default) and a home habitat among those settled then. The player begins as a captain born at that
 * habitat, of a notable family of the realm that holds it. Only what was known in that year is shown.
 */
export function StartScreen({
  seed,
  count,
  onStart,
}: {
  seed: number;
  count: number;
  onStart: (start: GameStart, made: { world: World; eph: Ephemeris }) => void;
}) {
  const made = useMemo(() => {
    const world = generateWorld({ seed, habitatCount: count });
    const eph = new Ephemeris(
      world.habitats.map((h) => h.elements),
      SUN_GM,
    );
    return { world, eph };
  }, [seed, count]);
  const [record, setRecord] = useState<HistoryData | null | undefined>(undefined);
  const [year, setYear] = useState(HISTORY_YEARS);
  const [query, setQuery] = useState("");
  const [home, setHome] = useState(-1);
  useEffect(() => {
    let cancelled = false;
    loadRecord(seed, made.world.habitats.length, worldCheck(made.world))
      .then((r) => !cancelled && setRecord(r))
      .catch(() => !cancelled && setRecord(null));
    return () => {
      cancelled = true;
    };
  }, [seed, made]);
  // The record cut at the chosen year: who held what, and how many lived there.
  const view = useMemo(() => {
    if (!record) return null;
    const v = new HistoryReplay({
      index: { ...record.index, until: dayOfYear(year) },
      arrays: record.arrays,
    });
    v.seek(dayOfYear(year));
    return v;
  }, [record, year]);
  const homes = useMemo(() => {
    if (!view) return [];
    const q = query.trim().toLowerCase();
    const out: { id: number; name: string; pop: number; realm: string }[] = [];
    for (let i = 0; i < view.owners.length; i++) {
      const o = view.owners[i]!;
      if (o < 0) continue;
      const name = made.world.habitats[i]!.name;
      if (q && !name.toLowerCase().includes(q)) continue;
      out.push({ id: i, name, pop: view.population(i), realm: view.index.polities[o]!.name });
    }
    return out.sort((a, b) => b.pop - a.pop).slice(0, 60);
  }, [view, query, made]);
  const chosen = home >= 0 && view && view.owners[home]! >= 0 ? home : (homes[0]?.id ?? -1);
  const begin = () =>
    onStart({ year: record ? year : HISTORY_YEARS, home: record ? chosen : defaultHome(made.world) }, made);
  const faith = chosen >= 0 && view ? view.faiths()[chosen]! : -1;

  return (
    <div className="start-screen" data-testid="start-screen">
      <div className="panel start">
        <h2>CONGREGATION</h2>
        <p className="sub">
          {count.toLocaleString()} habitats around one star; {HISTORY_YEARS} years of the Occupation behind
          them.
        </p>
        {record === undefined && <p>Reading the chronicle…</p>}
        {record === null && <p>No recorded history ships for this world: you begin at its end.</p>}
        {record && view && (
          <>
            <label className="start-year">
              Begin in year{" "}
              <input
                type="number"
                min={0}
                max={HISTORY_YEARS}
                value={year}
                onChange={(e) =>
                  setYear(Math.min(HISTORY_YEARS, Math.max(0, Math.round(Number(e.target.value)))))
                }
                data-testid="start-year"
              />
              <input
                type="range"
                min={0}
                max={HISTORY_YEARS}
                value={year}
                onChange={(e) => setYear(Number(e.target.value))}
              />
            </label>
            <p className="sub">
              {year === HISTORY_YEARS
                ? "The end of the recorded history: all of it lies behind you."
                : `Year ${year}: what came after is unwritten, and will unfold as you play.`}
            </p>
            <input
              className="start-search"
              placeholder="Search a home habitat…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              data-testid="start-search"
            />
            <ul className="start-homes" data-testid="start-homes">
              {homes.map((h) => (
                <li key={h.id}>
                  <button className={h.id === chosen ? "active" : ""} onClick={() => setHome(h.id)}>
                    <b>{h.name}</b>{" "}
                    <span className="sub">
                      {fmtPop(h.pop)} · the {h.realm}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            {chosen >= 0 && (
              <p data-testid="start-captain">
                You are a ship's captain born at <b>{made.world.habitats[chosen]!.name}</b>, of a notable
                family of the <b>{view.index.polities[view.owners[chosen]!]!.name}</b>
                {faith >= 0 ? `, raised in ${view.index.faiths[faith]!.name}` : ""}.
              </p>
            )}
          </>
        )}
        <button className="primary" onClick={begin} disabled={record === undefined} data-testid="start-begin">
          Begin
        </button>
      </div>
    </div>
  );
}
