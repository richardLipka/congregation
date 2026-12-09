import { useState } from "react";
import type { Game } from "../game";
import { CATEGORIES, CATEGORY_LABEL, CATEGORY_PRICE, GOODS } from "../sim/society/goods";
import { ARTIFACT_KINDS, GRIEVANCES, type Society } from "../sim/society/society";

const fmt = (p: number) =>
  p >= 1e9
    ? `${(p / 1e9).toFixed(2)} bn`
    : p >= 1e6
      ? `${(p / 1e6).toFixed(1)} M`
      : p >= 1e3
        ? `${(p / 1e3).toFixed(1)} k`
        : p.toFixed(0);

const price = (p: number) => `${p < 100 ? p.toFixed(1) : Math.round(p).toLocaleString()} q`;

/**
 * Market of a habitat: what it sells cheap and buys dear (relative to the Congregation's base prices),
 * and every good by category on request.
 */
export function MarketTable({ society: s, id }: { society: Society; id: number }) {
  const [all, setAll] = useState(false);
  const p = s.goodPrices(id);
  const rel = GOODS.map((g) => ({
    g,
    price: p[g.id]!,
    r: p[g.id]! / (CATEGORY_PRICE[g.category] * g.value),
  }));
  const byR = [...rel].sort((a, b) => a.r - b.r);
  const row = (x: (typeof rel)[number]) => (
    <tr key={x.g.id}>
      <td>{x.g.name}</td>
      <td className="num-cell">{price(x.price)}</td>
      <td className={x.r > 1.15 ? "warn" : x.r < 0.87 ? "good" : "sub"}>
        {x.r > 1.15 ? "▲ dear" : x.r < 0.87 ? "▼ cheap" : "·"}
      </td>
    </tr>
  );
  return (
    <>
      <h4>Market</h4>
      <table className="market" data-testid="market">
        <tbody>
          <tr>
            <th colSpan={3}>Sells cheap</th>
          </tr>
          {byR.slice(0, 4).map(row)}
          <tr>
            <th colSpan={3}>Buys dear</th>
          </tr>
          {byR.slice(-4).reverse().map(row)}
          {all &&
            CATEGORIES.map((c) => [
              <tr key={c}>
                <th colSpan={3}>{CATEGORY_LABEL[c]}</th>
              </tr>,
              ...rel.filter((x) => x.g.category === c).map(row),
            ])}
        </tbody>
      </table>
      <button className="link sub" onClick={() => setAll(!all)} data-testid="market-all">
        {all ? "Fewer goods" : `All ${GOODS.length} goods…`}
      </button>
    </>
  );
}

/** Current affairs of a settled habitat: faction, epidemic, railgun relief and artifacts held. */
export function HabitatAffairs({
  game,
  id,
  onFocus,
}: {
  game: Game;
  id: number;
  onFocus: (id: number) => void;
}) {
  const s = game.society;
  const hs = game.world.habitats;
  const fid = s.faction[id]!;
  const faction = fid >= 0 ? s.factions.find((f) => f.id === fid) : undefined;
  const sick = s.sick[id]! > 0 ? s.epidemics[s.strain[id]!] : undefined;
  const fedBy = s.reliefOf(id);
  const feeds = s.reliefOf(id, true);
  const arts = s.artifactsAt(id);
  const link = (h: number) => (
    <button key={h} className="link" onClick={() => onFocus(h)}>
      {hs[h]!.name}
    </button>
  );
  const list = (xs: { habitat: number }[]) =>
    xs.slice(0, 3).map((x, k) => (
      <span key={x.habitat}>
        {k > 0 && ", "}
        {link(x.habitat)}
      </span>
    ));
  if (!faction && !sick && !fedBy.length && !feeds.length && !arts.length && s.grievance[id]! < 0.15)
    return null;
  return (
    <div className="affairs" data-testid="affairs">
      {sick && (
        <p className="warn" data-testid="sick">
          ☣ {sick.name}: {Math.round(s.sick[id]! * 100)} % sick
        </p>
      )}
      {faction && (
        <p className="hint" data-testid="faction">
          Member of the <b>{faction.name}</b>, stirred by {s.wrongText(...faction.wrong)} (
          {faction.members.length} habitats, seat {link(faction.seat)}
          {faction.leader >= 0 ? `, led by ${s.figures[faction.leader]!.name}` : ""})
        </p>
      )}
      {!faction && s.grievance[id]! >= 0.15 && (
        <p className="hint" data-testid="grievance">
          Its people are aggrieved by {s.wrongText(s.cause[id]!, s.wrongRef[id]!, s.wrongYear[id]!)} (
          {GRIEVANCES[s.cause[id]!] || "neglect"})
        </p>
      )}
      {fedBy.length > 0 && (
        <p className="hint" data-testid="relief">
          Fed by railgun from {list(fedBy)} ({fmt(fedBy.reduce((a, x) => a + x.people, 0))} people)
        </p>
      )}
      {feeds.length > 0 && (
        <p className="hint">
          Railguns feed {list(feeds)}
          {feeds.length > 3 ? ` and ${feeds.length - 3} more` : ""}
        </p>
      )}
      {arts.length > 0 && (
        <p className="hint" data-testid="artifacts">
          Holds{" "}
          {arts
            .map((a) => `${a.name} (${ARTIFACT_KINDS[a.kind].label}, +${ARTIFACT_KINDS[a.kind].effect})`)
            .join(", ")}
        </p>
      )}
    </div>
  );
}

/** Factions of the chronicle: living ones first, then those that seceded. */
export function FactionsTab({ game, onFocus }: { game: Game; onFocus: (id: number) => void }) {
  const s = game.society;
  const living = s.livingFactions().sort((a, b) => b.members.length - a.members.length);
  const past = s.factions
    .filter((f) => f.end !== null && f.outcome?.startsWith("seceded"))
    .slice(-80)
    .reverse();
  const rows = [...living.slice(0, 80), ...past];
  if (rows.length === 0) return <p className="hint">No factions stir today.</p>;
  return (
    <table className="plan-table chron-table" data-testid="factions">
      <thead>
        <tr>
          <th>Faction</th>
          <th>Against</th>
          <th>Cause</th>
          <th className="num-cell">Habitats</th>
          <th className="num-cell">Since</th>
          <th>Backed by</th>
          <th>Fate</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((f) => (
          <tr
            key={f.id}
            className={`clickable ${f.end === null ? "active" : ""}`}
            onClick={() => onFocus(f.seat)}
          >
            <td>{f.name}</td>
            <td className="sub">{s.polities[f.polity]!.name}</td>
            <td className="sub">{s.wrongText(...f.wrong)}</td>
            <td className="num-cell">{f.end === null ? f.members.length : f.peak}</td>
            <td className="num-cell">{f.founded}</td>
            <td className="sub">{f.sponsor >= 0 && f.end !== null ? s.polities[f.sponsor]!.name : ""}</td>
            <td className={f.end === null ? "warn" : "sub"}>
              {f.end === null ? "stirring" : `${f.outcome} (${f.end})`}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Epidemics of the chronicle. */
export function PlaguesTab({ game, onFocus }: { game: Game; onFocus: (id: number) => void }) {
  const s = game.society;
  if (s.epidemics.length === 0) return <p className="hint">No epidemic is remembered.</p>;
  return (
    <table className="plan-table chron-table" data-testid="plagues">
      <thead>
        <tr>
          <th>Epidemic</th>
          <th>Years</th>
          <th>Broke out on</th>
          <th className="num-cell">Habitats</th>
          <th className="num-cell">Dead</th>
          <th className="num-cell">Lethality</th>
        </tr>
      </thead>
      <tbody>
        {[...s.epidemics].reverse().map((e) => (
          <tr
            key={e.id}
            className={`clickable ${e.end === null ? "active" : ""}`}
            onClick={() => onFocus(e.origin)}
          >
            <td>{e.name}</td>
            <td className="num-cell">
              {e.start}–{e.end ?? "now"}
            </td>
            <td className="sub">{game.world.habitats[e.origin]!.name}</td>
            <td className="num-cell">{e.habitats}</td>
            <td className="num-cell">{fmt(e.deaths)}</td>
            <td className="num-cell">{Math.round(e.lethality * 100)} %</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Artifacts of earlier Occupations and who holds them. */
export function ArtifactsTab({ game, onFocus }: { game: Game; onFocus: (id: number) => void }) {
  const s = game.society;
  const hs = game.world.habitats;
  if (s.artifacts.length === 0) return <p className="hint">No relic of the Occupations has been found.</p>;
  return (
    <table className="plan-table chron-table" data-testid="artifacts-table">
      <thead>
        <tr>
          <th>Artifact</th>
          <th>Kind</th>
          <th className="num-cell">Found</th>
          <th>Where found</th>
          <th>Held at</th>
          <th>Held by</th>
          <th className="num-cell">Owners</th>
        </tr>
      </thead>
      <tbody>
        {[...s.artifacts].reverse().map((a) => {
          const p = s.polity[a.habitat]!;
          return (
            <tr key={a.id} className="clickable" onClick={() => onFocus(a.habitat)}>
              <td>{a.name}</td>
              <td className="sub">
                {ARTIFACT_KINDS[a.kind].label} (+{ARTIFACT_KINDS[a.kind].effect})
              </td>
              <td className="num-cell">{a.found}</td>
              <td className="sub">{hs[a.origin]!.name}</td>
              <td>{hs[a.habitat]!.name}</td>
              <td className="sub">{p >= 0 ? s.polities[p]!.name : "ruin"}</td>
              <td className="num-cell">{new Set(a.owners.map((o) => o[1])).size}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
