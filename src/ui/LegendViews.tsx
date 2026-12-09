import { useState } from "react";
import type { Game } from "../game";
import { HEAD_TITLE, ROLE_LABEL, type Figure } from "../sim/society/chronicle";
import type { Polity, Society } from "../sim/society/society";
import { YearChart } from "./Timeline";

/**
 * Legends of the Congregation (docs/dwarf-fortress-analysis.md, A and B): each habitat's epithet, old
 * names, rise and fall, notable events and people; each polity's rulers and remembered wrongs; the
 * chronicle's people and disasters.
 */

const fmt = (p: number) =>
  p >= 1e9
    ? `${(p / 1e9).toFixed(2)} bn`
    : p >= 1e6
      ? `${(p / 1e6).toFixed(1)} M`
      : p >= 1e3
        ? `${(p / 1e3).toFixed(0)} k`
        : p.toFixed(0);

/** "Wenlidell Wheel the Twice-Taken" or "Wenlidell Wheel, Mother of Worlds". */
export function withEpithet(name: string, epithet: string | null): string {
  if (!epithet) return name;
  return epithet.startsWith("the ") || epithet.startsWith("of ")
    ? `${name} ${epithet}`
    : `${name}, ${epithet}`;
}

function lifeSpan(f: Figure): string {
  return f.died === null ? `born ${f.born}` : `${f.born}–${f.died}`;
}

/** A figure's role in a few words: "Director of the X (512–540)", "bauble-breaker". */
export function roleOf(s: Society, f: Figure): string {
  if (f.office) {
    const p = s.polities[f.office[0]]!;
    return `${HEAD_TITLE[p.gov]} of the ${p.name} (${f.office[1]}–${f.office[2] ?? "now"})`;
  }
  return ROLE_LABEL[f.role];
}

/** Epithet, old names, decadal record, notable events and people of a habitat. */
export function HabitatLegend({
  game,
  id,
  onFocus,
}: {
  game: Game;
  id: number;
  onFocus: (id: number) => void;
}) {
  const s = game.society;
  const epithet = s.epithetOf(id);
  const former = s.formerNames(id);
  const record = s.recordOf(id);
  const notable = s.notableOf(id);
  const people = s.figuresAt(id).slice(-4).reverse();
  let height = record[0];
  for (const r of record) if (height && r.pop > height.pop) height = r;
  return (
    <div className="legend" data-testid="legend">
      {(epithet || former.length > 0) && (
        <p className="epithet" data-testid="epithet">
          {epithet && (
            <>
              Called <i>{withEpithet(s.nameOf(id), epithet)}</i>
              {former.length > 0 ? "; " : ""}
            </>
          )}
          {former.length > 0 && (
            <>
              formerly{" "}
              {former
                .map(([name, from, to]) => `${name} (${from}–${to})`)
                .reverse()
                .join(", ")}
            </>
          )}
        </p>
      )}
      {record.length >= 3 && (
        <div className="fortunes">
          <YearChart
            title="People, by decade"
            years={record.map((r) => r.year)}
            values={record.map((r) => r.pop)}
            format={fmt}
            marker={null}
            onPick={(yr) => game.store.set({ historyView: yr, mapMode: "polity" })}
            testId="fortunes"
          />
          {height && (
            <p className="hint">
              At its height in year {height.year}, with {fmt(height.pop)} people; restored{" "}
              {Math.round(record[record.length - 1]!.integrity * 100)} % now.
            </p>
          )}
        </div>
      )}
      {notable.length > 0 && (
        <>
          <h4>Notable</h4>
          <ul className="chron notable" data-testid="notable">
            {notable.map((e, n) => (
              <li key={n} className={e.kind}>
                <span className="yr">{e.year}</span>
                <span>{e.text}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      {people.length > 0 && (
        <>
          <h4>People of note</h4>
          <ul className="people" data-testid="people">
            {people.map((f) => (
              <FigureLine key={f.id} society={s} figure={f} onFocus={onFocus} />
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function FigureLine({
  society: s,
  figure: f,
  onFocus,
}: {
  society: Society;
  figure: Figure;
  onFocus: (id: number) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <li>
      <button className="link" onClick={() => setOpen(!open)} aria-expanded={open}>
        <b>
          {f.name}
          {f.epithet ? ` ${f.epithet}` : ""}
        </b>
      </button>{" "}
      <span className="sub">
        {roleOf(s, f)}, {lifeSpan(f)}
      </span>
      {open && (
        <ul className="deeds">
          {f.deeds.map(([y, text], k) => (
            <li key={k}>
              <span className="yr">{y}</span> {text}
            </li>
          ))}
          {f.fate && (
            <li>
              <span className="yr">{f.died}</span> {f.fate}
            </li>
          )}
          <li>
            <button className="link sub" onClick={() => onFocus(f.home)}>
              Home: {s.nameOf(f.home)}
            </button>
          </li>
        </ul>
      )}
    </li>
  );
}

/** Head of state, epithet, succession and remembered wrongs of a polity. */
export function PolityLegend({ society: s, polity: p }: { society: Society; polity: Polity }) {
  const head = p.head >= 0 ? s.figures[p.head] : undefined;
  const epithet = s.polityEpithet(p);
  const grudges = s.grudgesOf(p.id).slice(0, 1);
  return (
    <div className="polity-legend" data-testid="polity-legend">
      {epithet && (
        <p className="epithet">
          Known as{" "}
          <i>
            the {p.name.replace(/^the /, "")} {epithet}
          </i>
        </p>
      )}
      {head && (
        <p className="hint" data-testid="head">
          Led by {HEAD_TITLE[p.gov]} <b>{head.name}</b> since {head.office?.[1]}
          {p.rulers.length > 1
            ? `, ${ordinal(p.rulers.length)} of ${p.rulers.length} heads`
            : ", its founder"}
        </p>
      )}
      {grudges.length > 0 && (
        <p className="hint" data-testid="grudges">
          Holds a grudge against the {s.polities[grudges[0]!.against]!.name} for {s.grudgeText(grudges[0]!)}
        </p>
      )}
    </div>
  );
}

const ordinal = (n: number) => {
  const t = n % 100;
  const u = n % 10;
  return `${n}${t >= 11 && t <= 13 ? "th" : u === 1 ? "st" : u === 2 ? "nd" : u === 3 ? "rd" : "th"}`;
};

/** How prominent a figure is: living heads of large states first, then by deeds. */
function weight(s: Society, f: Figure): number {
  const office = f.office && f.office[2] === null ? s.polities[f.office[0]]! : null;
  return (f.died === null ? 10 : 0) + f.deeds.length + (office ? 3 + Math.log2(1 + office.members) : 0);
}

/** The notable people of the chronicle: living ones first, by prominence. */
export function PeopleTab({ game, onFocus }: { game: Game; onFocus: (id: number) => void }) {
  const s = game.society;
  const [role, setRole] = useState<Figure["role"] | "all">("all");
  const rows = s.figures
    .filter((f) => role === "all" || f.role === role)
    .map((f) => ({ f, w: weight(s, f) }))
    .sort((a, b) => b.w - a.w || b.f.born - a.f.born)
    .map((x) => x.f)
    .slice(0, 200);
  return (
    <>
      <label className="horizon">
        Show
        <select value={role} onChange={(e) => setRole(e.target.value as Figure["role"] | "all")}>
          <option value="all">Everyone ({s.figures.length.toLocaleString()})</option>
          {(Object.keys(ROLE_LABEL) as Figure["role"][]).map((r) => (
            <option key={r} value={r}>
              {ROLE_LABEL[r]}s
            </option>
          ))}
        </select>
      </label>
      <table className="plan-table chron-table" data-testid="people-table">
        <thead>
          <tr>
            <th>Name</th>
            <th>Role</th>
            <th className="num-cell">Life</th>
            <th>Home</th>
            <th>Last deed</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((f) => {
            const last = f.deeds[f.deeds.length - 1];
            return (
              <tr
                key={f.id}
                className={`clickable ${f.died === null ? "active" : ""}`}
                onClick={() => onFocus(f.home)}
              >
                <td>
                  {f.name}
                  {f.epithet ? ` ${f.epithet}` : ""}
                </td>
                <td className="sub">{roleOf(s, f)}</td>
                <td className="num-cell">{lifeSpan(f)}</td>
                <td className="sub">{s.nameOf(f.home)}</td>
                <td className="sub">{last ? `${last[0]}: ${last[1]}` : ""}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </>
  );
}

/** Famines and solar flares as collections: years, habitats struck, dead, and who fed the hungry. */
export function DisastersTab({ game, onFocus }: { game: Game; onFocus: (id: number) => void }) {
  const s = game.society;
  const [kind, setKind] = useState<"famine" | "flare">("famine");
  const rows = s.episodes
    .filter((e) => e.kind === kind && (kind === "flare" || e.dead >= 2e4 || e.habitats >= 3))
    .slice(-150)
    .reverse();
  return (
    <>
      <div className="seg" role="radiogroup" aria-label="Disasters">
        {(["famine", "flare"] as const).map((k) => (
          <button
            key={k}
            role="radio"
            aria-checked={kind === k}
            className={kind === k ? "active" : ""}
            onClick={() => setKind(k)}
            data-testid={`disasters-${k}`}
          >
            {k === "famine" ? "Famines" : "Solar flares"}
          </button>
        ))}
      </div>
      <table className="plan-table chron-table" data-testid="disasters">
        <thead>
          <tr>
            <th>{kind === "famine" ? "Famine" : "Flare"}</th>
            <th className="num-cell">Years</th>
            <th>{kind === "famine" ? "Began on" : "Worst on"}</th>
            <th className="num-cell">Habitats</th>
            <th className="num-cell">Dead</th>
            <th>{kind === "famine" ? "Fed by railgun from" : ""}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((e) => (
            <tr
              key={e.id}
              className={`clickable ${e.end === null ? "active" : ""}`}
              onClick={() => onFocus(e.origin)}
            >
              <td>
                {e.name.replace(/^the /, "").replace(/^./, (c) => c.toUpperCase())}
                {e.cause ? <span className="sub"> {e.cause}</span> : null}
              </td>
              <td className="num-cell">
                {e.start}
                {e.end !== e.start ? `–${e.end ?? "now"}` : ""}
              </td>
              <td className="sub">{s.nameOf(e.origin)}</td>
              <td className="num-cell">{e.habitats}</td>
              <td className="num-cell">{fmt(e.dead)}</td>
              <td className="sub">
                {e.helpers
                  .slice(0, 3)
                  .map((p) => s.polities[p]!.name)
                  .join(", ")}
                {kind === "famine" && e.helpers.length === 0 && e.end !== null ? "no one" : ""}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
