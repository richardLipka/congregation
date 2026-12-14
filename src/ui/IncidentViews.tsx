import { useEffect, useState } from "react";
import type { Game } from "../game";
import { CATEGORIES, CATEGORY_LABEL, CATEGORY_PRICE, GOODS } from "../hist/goods";
import { FLAG } from "../hist/liveState";
import { FACTION_END, GRIEVANCES } from "../hist/record";
import { yearOfDay } from "../hist/calendar";
import { useTicker } from "./App";
import { fmtPop } from "./format";

const price = (p: number) => `${p < 100 ? p.toFixed(1) : Math.round(p).toLocaleString()} q`;

/**
 * Market of a habitat from the live engine: what it sells cheap and buys dear (against the
 * Congregation's base prices), and every good by category on request.
 */
export function MarketTable({ game, id }: { game: Game; id: number }) {
  const [all, setAll] = useState(false);
  useTicker(1);
  const live = game.live;
  const stateDay = live?.state?.day ?? -1;
  useEffect(() => {
    live?.askHabitat(id);
  }, [live, id, stateDay]);
  const d = live?.detail;
  if (!d || d.habitat !== id || !d.settled) return null;
  const p = d.prices;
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

/** Current affairs of a settled habitat: faction or grievance, epidemic, siege, railgun relief. */
export function HabitatAffairs({
  game,
  id,
  onFocus,
}: {
  game: Game;
  id: number;
  onFocus: (id: number) => void;
}) {
  const st = game.live?.state;
  if (!st) return null;
  const hs = game.world.habitats;
  const fid = st.faction[id]!;
  const faction = fid >= 0 ? st.factions.find((f) => f.id === fid) : undefined;
  const flags = st.flags[id]!;
  const strain = st.strain[id]!;
  const strainName = strain >= 0 ? game.live!.view?.index.strains[strain]?.name : undefined;
  const fedBy: number[] = [];
  const feeds: number[] = [];
  let fed = 0;
  for (let k = 0; k < st.rail.length; k += 4) {
    if (st.rail[k + 2] === id && !fedBy.includes(st.rail[k + 1]!)) fedBy.push(st.rail[k + 1]!);
    if (st.rail[k + 2] === id) fed += st.rail[k + 3]!;
    if (st.rail[k + 1] === id && !feeds.includes(st.rail[k + 2]!)) feeds.push(st.rail[k + 2]!);
  }
  const link = (h: number) => (
    <button key={h} className="link" onClick={() => onFocus(h)}>
      {hs[h]!.name}
    </button>
  );
  const list = (xs: number[]) =>
    xs.slice(0, 3).map((h, k) => (
      <span key={h}>
        {k > 0 && ", "}
        {link(h)}
      </span>
    ));
  const aggrieved = st.grievance[id]! >= 0.15;
  const besieged = flags & FLAG.besieged;
  const blockaded = flags & FLAG.blockaded;
  if (
    !faction &&
    !(flags & FLAG.sick) &&
    !fedBy.length &&
    !feeds.length &&
    !aggrieved &&
    !besieged &&
    !blockaded
  )
    return null;
  const leader = faction && faction.leader >= 0 ? game.live!.view?.personName(faction.leader) : undefined;
  return (
    <div className="affairs" data-testid="affairs">
      {besieged ? <p className="warn">Under siege</p> : null}
      {blockaded ? <p className="warn">Blockaded: no ship may trade here</p> : null}
      {flags & FLAG.sick ? (
        <p className="warn" data-testid="sick">
          ☣ {strainName ?? "An epidemic"}: {Math.round(st.sick[id]! * 100)} % sick
        </p>
      ) : null}
      {faction && (
        <p className="hint" data-testid="faction">
          Member of the <b>{faction.name}</b>, stirred by {GRIEVANCES[faction.cause] || "neglect"} (
          {faction.members.length} habitats, seat {link(faction.seat)}
          {leader ? `, led by ${leader}` : ""})
        </p>
      )}
      {!faction && aggrieved && (
        <p className="hint" data-testid="grievance">
          Its people are aggrieved by {GRIEVANCES[st.cause[id]!] || "neglect"} (
          {Math.round(st.grievance[id]! * 100)} %)
        </p>
      )}
      {fedBy.length > 0 && (
        <p className="hint" data-testid="relief">
          Fed by railgun from {list(fedBy)} ({fmtPop(fed)} people)
        </p>
      )}
      {feeds.length > 0 && (
        <p className="hint">
          Railguns feed {list(feeds)}
          {feeds.length > 3 ? ` and ${feeds.length - 3} more` : ""}
        </p>
      )}
    </div>
  );
}

/** Factions of the chronicle: those stirring today, then the latest that ended. */
export function FactionsTab({ game, onFocus }: { game: Game; onFocus: (id: number) => void }) {
  const live = game.live;
  const st = live?.state;
  const view = live?.view;
  if (!st || !view) return null;
  const name = (p: number) => live.polity(p)?.name ?? view.index.polities[p]?.name ?? "?";
  const living = [...st.factions].sort((a, b) => b.members.length - a.members.length).slice(0, 80);
  const ids = new Set(living.map((f) => f.id));
  const past = (view.index.factions ?? [])
    .filter((f) => f.ended >= 0 && f.ended <= st.day && !ids.has(f.id))
    .slice(-60)
    .reverse();
  if (living.length === 0 && past.length === 0) return <p className="hint">No factions stir today.</p>;
  return (
    <table className="plan-table chron-table" data-testid="factions">
      <thead>
        <tr>
          <th>Faction</th>
          <th>Against</th>
          <th>Cause</th>
          <th className="num-cell">Habitats</th>
          <th className="num-cell">Since</th>
          <th>Fate</th>
        </tr>
      </thead>
      <tbody>
        {living.map((f) => (
          <tr key={f.id} className="clickable active" onClick={() => onFocus(f.seat)}>
            <td>{f.name}</td>
            <td className="sub">{name(f.polity)}</td>
            <td className="sub">{GRIEVANCES[f.cause] || "neglect"}</td>
            <td className="num-cell">{f.members.length}</td>
            <td className="num-cell">{yearOfDay(f.founded)}</td>
            <td className="warn">stirring</td>
          </tr>
        ))}
        {past.map((f) => (
          <tr key={f.id} className="clickable" onClick={() => onFocus(f.seat)}>
            <td>{f.name}</td>
            <td className="sub">{name(f.polity)}</td>
            <td className="sub">{GRIEVANCES[f.cause] || "neglect"}</td>
            <td className="num-cell">{f.peak}</td>
            <td className="num-cell">{yearOfDay(f.founded)}</td>
            <td className="sub">
              {FACTION_END[f.outcome]} ({yearOfDay(f.ended)})
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Epidemics up to today: those raging first, then the deadliest of the past. */
export function PlaguesTab({ game, onFocus }: { game: Game; onFocus: (id: number) => void }) {
  const live = game.live;
  const st = live?.state;
  const view = live?.view;
  if (!st || !view) return null;
  const now = new Map<number, number>();
  for (let i = 0; i < st.strain.length; i++)
    if (st.strain[i]! >= 0) now.set(st.strain[i]!, (now.get(st.strain[i]!) ?? 0) + 1);
  const strains = (view.index.strains ?? []).filter((s) => s.day <= st.day);
  if (strains.length === 0) return <p className="hint">No epidemic is remembered.</p>;
  const rows = [
    ...strains.filter((s) => now.has(s.id)),
    ...strains
      .filter((s) => !now.has(s.id))
      .sort((a, b) => b.deaths - a.deaths)
      .slice(0, 80),
  ];
  return (
    <table className="plan-table chron-table" data-testid="plagues">
      <thead>
        <tr>
          <th>Epidemic</th>
          <th className="num-cell">Year</th>
          <th>Broke out on</th>
          <th className="num-cell">Sick now</th>
          <th className="num-cell">Dead</th>
          <th className="num-cell">Lethality</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((s) => (
          <tr
            key={s.id}
            className={`clickable ${now.has(s.id) ? "active" : ""}`}
            onClick={() => s.origin >= 0 && onFocus(s.origin)}
          >
            <td>{s.name}</td>
            <td className="num-cell">{yearOfDay(s.day)}</td>
            <td className="sub">{s.origin >= 0 ? game.world.habitats[s.origin]!.name : ""}</td>
            <td className="num-cell">{now.get(s.id) ?? ""}</td>
            <td className="num-cell">{now.has(s.id) ? "" : fmtPop(s.deaths)}</td>
            <td className="num-cell">{Math.round(s.lethality * 100)} %</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Merchant fleet of the live world: the richest ships and what they carry. */
export function MerchantsTab({ game }: { game: Game }) {
  const st = game.live?.state;
  if (!st) return null;
  const ships = [...st.ships].sort((a, b) => b.profit - a.profit).slice(0, 120);
  const hs = game.world.habitats;
  const pick = (id: number) => game.store.set({ selectedShip: id, selected: null, chronicleOpen: false });
  return (
    <table className="plan-table chron-table" data-testid="merchants-table">
      <thead>
        <tr>
          <th>Ship</th>
          <th>Flag</th>
          <th>Where</th>
          <th>Cargo</th>
          <th className="num-cell">Voyages</th>
          <th className="num-cell">Ledger</th>
        </tr>
      </thead>
      <tbody>
        {ships.map((s) => (
          <tr key={s.id} className="clickable" onClick={() => pick(s.id)}>
            <td>{s.name}</td>
            <td className="sub">{game.live!.polity(s.polity)?.name ?? ""}</td>
            <td className="sub">{s.at >= 0 ? `at ${hs[s.at]!.name}` : `→ ${hs[s.to]!.name}`}</td>
            <td className="sub">{s.cargo >= 0 ? GOODS[s.cargo]!.name : "ballast"}</td>
            <td className="num-cell">{s.voyages}</td>
            <td className="num-cell">{fmtPop(s.profit)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
