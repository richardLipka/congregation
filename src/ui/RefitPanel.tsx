import { useState } from "react";
import type { Game } from "../game";
import { AU, DAY } from "../sim/constants";
import {
  SHIP_PRESETS,
  STARTER_DESIGN,
  characteristicAcceleration,
  deltaVRemaining,
  ionPower,
  massBreakdown,
  sailCurve,
  solarPressure,
  specOf,
  type ShipDesign,
} from "../sim/ship/spec";
import {
  FITTINGS,
  FITTING_GROUPS,
  GROUP_LABEL,
  MAX_CREW,
  ROLES,
  ROLE_LABEL,
  type Fittings,
} from "../sim/ship/parts";
import { autoLayout, syncLayout } from "../sim/ship/deck";
import { rate, type ShipRatings } from "../sim/ship/ratings";
import { DeckPlan } from "./DeckPlan";
import { bump } from "./shipActions";

/** Editable fields: label, design key, display unit and its factor to SI. */
const FIELDS: [string, keyof ShipDesign, string, number, number][] = [
  ["Plating and keel", "hullMass", "t", 1000, 10],
  ["Sail area", "sailArea", "km²", 1e6, 5],
  ["Sail film", "sailDensity", "g/m²", 1e-3, 0.1],
  ["Propellant tanks", "propellantCapacity", "t", 1000, 10],
  ["Ion thrust", "ionThrust", "N", 1, 100],
  ["Specific impulse", "isp", "s", 1, 100],
  ["Power plant", "specificPower", "W/kg", 1, 50],
];

const fmt = (v: number, d = 2) => v.toFixed(d);

/**
 * The refit yard (while docked): pick a design or edit its parts, compare what the ship would do, and
 * rebuild it. Free until the economy exists (Phase 4).
 */
export function RefitPanel({ game, onClose }: { game: Game; onClose: () => void }) {
  const { ship } = game;
  const [d, setD] = useState<ShipDesign>(ship.spec.design ?? STARTER_DESIGN);
  const spec = specOf(d);
  const m = massBreakdown(d);
  const full = m.dry + d.propellantCapacity;
  const now = ship.spec;
  const nowFull = now.dryMass + now.propellantCapacity;
  const [plan, setPlan] = useState(false);
  const after = rate(d);
  const before = rate(now.design ?? STARTER_DESIGN);
  const row = (label: string, before: string, after: string) => (
    <tr>
      <td>{label}</td>
      <td className="sub">{before}</td>
      <td>
        <b>{after}</b>
      </td>
    </tr>
  );
  const mm = (a: number) => `${fmt(a * 1000)} mm/s²`;
  return (
    <div className="refit" data-testid="refit">
      <h3>Refit yard</h3>
      <label className="filter">
        Design{" "}
        <select
          data-testid="refit-preset"
          value=""
          onChange={(e) => {
            const p = SHIP_PRESETS[Number(e.target.value)];
            if (p) setD(p.design);
          }}
        >
          <option value="">Choose a design…</option>
          {SHIP_PRESETS.map((p, k) => (
            <option key={p.label} value={k} title={p.note}>
              {p.label}
            </option>
          ))}
        </select>
      </label>
      <div className="refit-fields">
        {FIELDS.map(([label, key, unit, f, step]) => (
          <label key={key}>
            <span>{label}</span>
            <input
              type="number"
              min={0}
              step={step}
              data-testid={`refit-${key}`}
              value={Number(((d[key] as number) / f).toPrecision(4))}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v) && v >= 0) setD({ ...d, [key]: v * f });
              }}
            />
            <span className="sub">{unit}</span>
          </label>
        ))}
      </div>
      <FittingsEditor
        fittings={d.fittings ?? {}}
        onChange={(fittings) =>
          setD({ ...d, fittings, deck: syncLayout(d.deck ?? autoLayout(d.fittings ?? {}), fittings) })
        }
      />
      <button className={plan ? "active" : ""} onClick={() => setPlan(!plan)} data-testid="open-deck-plan">
        ▦ Deck plan
      </button>
      {plan && (
        <DeckPlan
          title={`${d.name}, refitting`}
          fittings={d.fittings ?? {}}
          layout={d.deck ?? autoLayout(d.fittings ?? {})}
          onChange={(deck) => setD({ ...d, deck })}
          onClose={() => setPlan(false)}
        />
      )}
      <p className="sub" data-testid="refit-mass">
        Dry {fmt(m.dry / 1000, 0)} t = plating {fmt(m.hull / 1000, 0)} + deck frame {fmt(m.frame / 1000, 0)} +
        fittings {fmt(m.fittings / 1000, 0)} + sail {fmt(m.sail / 1000, 0)} + power plant{" "}
        {fmt(m.power / 1000, 0)} + tanks {fmt(m.tanks / 1000, 0)} t
      </p>
      <table className="plan-table refit-compare" data-testid="refit-compare">
        <thead>
          <tr>
            <th />
            <th>Now</th>
            <th>Refitted</th>
          </tr>
        </thead>
        <tbody>
          {row("Mass, full", `${fmt(nowFull / 1000, 0)} t`, `${fmt(full / 1000, 0)} t`)}
          {row(
            "Sail a꜀, full",
            mm(characteristicAcceleration(now, nowFull)),
            mm(characteristicAcceleration(spec, full)),
          )}
          {row(
            "Sail Δv / month (1 AU)",
            `${fmt((characteristicAcceleration(now, nowFull) * 30 * DAY) / 1000, 1)} km/s`,
            `${fmt((characteristicAcceleration(spec, full) * 30 * DAY) / 1000, 1)} km/s`,
          )}
          {row("Ion accel., full", mm(now.ion.thrust / nowFull), mm(spec.ion.thrust / full))}
          {row(
            "Ion Δv, full tank",
            `${fmt(deltaVRemaining(now, nowFull) / 1000)} km/s`,
            `${fmt(deltaVRemaining(spec, full) / 1000)} km/s`,
          )}
          {row(
            "Ion power",
            `${fmt(ionPower(now.ion) / 1e6, 0)} MW`,
            `${fmt(ionPower(spec.ion) / 1e6, 0)} MW`,
          )}
        </tbody>
      </table>
      <RatingsTable before={before} after={after} />
      {after.faults.length > 0 && (
        <p className="warn" data-testid="refit-faults">
          Cannot sail: {after.faults.join("; ")}.
        </p>
      )}
      <SailChart d={d} />
      <div className="actions">
        <button
          data-testid="refit-apply"
          disabled={ship.dockedAt === null || m.dry <= 0 || after.faults.length > 0}
          onClick={() => {
            ship.refit({ ...spec, name: d.name });
            bump(game);
            onClose();
          }}
        >
          Refit the ship
        </button>
        <button onClick={() => setD(ship.spec.design ?? STARTER_DESIGN)}>Reset</button>
        <button onClick={onClose}>Close</button>
      </div>
    </div>
  );
}

/** Fittings by group, each with its count and steppers. */
function FittingsEditor({ fittings, onChange }: { fittings: Fittings; onChange: (f: Fittings) => void }) {
  const set = (key: string, n: number) => {
    const next = { ...fittings };
    if (n > 0) next[key] = n;
    else delete next[key];
    onChange(next);
  };
  const count = Object.values(fittings).reduce((a, b) => a + b, 0);
  return (
    <details className="fittings" data-testid="refit-fittings">
      <summary>Fittings ({count})</summary>
      {FITTING_GROUPS.map((g) => (
        <div key={g} className="fitting-group">
          <h4>{GROUP_LABEL[g]}</h4>
          {FITTINGS.filter((k) => k.group === g).map((k) => {
            const n = fittings[k.key] ?? 0;
            return (
              <div key={k.key} className={n ? "fitting on" : "fitting"} title={k.note}>
                <span>{k.label}</span>
                <span className="sub">
                  {fmt(k.mass / 1000, 1)} t{k.tiles ? `, ${k.tiles} m²` : ", hull"}
                </span>
                <button
                  data-testid={`fit-less-${k.key}`}
                  disabled={n === 0}
                  onClick={() => set(k.key, n - 1)}
                >
                  −
                </button>
                <b data-testid={`fit-${k.key}`}>{n}</b>
                <button data-testid={`fit-more-${k.key}`} onClick={() => set(k.key, n + 1)}>
                  +
                </button>
              </div>
            );
          })}
        </div>
      ))}
    </details>
  );
}

const days = (v: number) => (v === Infinity ? "∞" : `${Math.floor(v)} d`);
const pct = (v: number) => `${Math.round(v * 100)} %`;
const mw = (v: number) => `${fmt(v / 1e6, 1)} MW`;

/** What the fittings give: crew, endurance, comfort, cargo, heat and guns, now and after the refit. */
function RatingsTable({ before, after }: { before: ShipRatings; after: ShipRatings }) {
  const rows: [string, (r: ShipRatings) => string, string?][] = [
    ["Crew", (r) => `${r.crew.total} / ${r.crew.berths} berths`, `at most ${MAX_CREW}, all named`],
    ["Stores last", (r) => days(r.life.days), "air, water and food not made aboard"],
    ["Fresh food", (r) => pct(r.life.fresh)],
    ["Comfort", (r) => pct(r.comfort.comfort), "space, privacy, food and spin gravity: sets morale"],
    ["Cargo", (r) => `${fmt(r.cargo.volume, 0)} m³`],
    [
      "Protection",
      (r) =>
        r.deck
          ? `${pct(r.deck.exposure.protection)}${r.deck.exposure.vitalOnHull.length ? `, ${r.deck.exposure.vitalOnHull.length} vital on the hull` : ""}`
          : "–",
      "share of the vital rooms' walls inside the ship rather than on the hull",
    ],
    ["Sail a꜀, laden", (r) => `${fmt(r.flight.sailLaden * 1000)} mm/s²`, "holds full at 0.4 t/m³"],
    ["Cooling", (r) => mw(r.heat.shed), `radiators`],
    ["Spare at full thrust", (r) => mw(r.heat.cruiseMargin), "below zero the drive must throttle"],
    ["Guns", (r) => (r.guns.guns ? `${r.guns.guns}, ${fmt(r.guns.sustained, 0)}/min` : "none")],
    [
      "Fire, sustained",
      (r) => (r.guns.guns ? `${fmt(r.guns.weight / 1e6, 0)} MJ/min (${r.guns.limit})` : "–"),
      "drive idle: its plant feeds the guns; limited by heat, power or the guns' cadence",
    ],
    [
      "Full fire for",
      (r) =>
        r.guns.guns
          ? r.guns.burst === Infinity
            ? "as long as slugs last"
            : `${fmt(r.guns.burst / 60, 1)} min`
          : "–",
      "until barrels and heat sinks are full",
    ],
    ["Fittings worth", (r) => `${fmt(r.cost / 1000, 1)} kq`],
  ];
  const roles = ROLES.filter((k) => after.crew.needed[k] > 0)
    .map((k) => `${ROLE_LABEL[k]} ${after.crew.needed[k]}`)
    .join(", ");
  return (
    <>
      <table className="plan-table refit-compare" data-testid="refit-ratings">
        <tbody>
          {rows.map(([label, f, tip]) => (
            <tr key={label} title={tip}>
              <td>{label}</td>
              <td className="sub">{f(before)}</td>
              <td>
                <b>{f(after)}</b>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="sub" data-testid="refit-crew">
        Hands: {roles}
      </p>
    </>
  );
}

const W = 260;
const H = 120;
const PAD = { l: 34, r: 8, t: 8, b: 22 };

/**
 * Sail push against sail area for this design (full tank): it rises with area but saturates at the
 * film's own limit 2ηP/σ (dashed), because past a point the sail is most of the mass it pushes.
 */
function SailChart({ d }: { d: ShipDesign }) {
  const [hover, setHover] = useState<number | null>(null);
  const maxA = Math.max(6e8, d.sailArea * 2);
  const limit = (2 * d.sailEfficiency * solarPressure(AU)) / Math.max(d.sailDensity, 1e-6);
  const N = 60;
  const pts = Array.from({ length: N + 1 }, (_, k) => {
    const a = (maxA * k) / N;
    return [a, sailCurve(d, a, d.propellantCapacity)] as const;
  });
  const maxY = Math.max(...pts.map((p) => p[1]), sailCurve(d, d.sailArea, d.propellantCapacity)) * 1.15;
  const x = (a: number) => PAD.l + (a / maxA) * (W - PAD.l - PAD.r);
  const y = (v: number) => PAD.t + (1 - v / maxY) * (H - PAD.t - PAD.b);
  const cur = sailCurve(d, d.sailArea, d.propellantCapacity);
  const hv = hover !== null ? [hover, sailCurve(d, hover, d.propellantCapacity)] : null;
  return (
    <figure className="sail-chart" data-testid="sail-chart">
      <figcaption>Sail push (a꜀ at 1 AU, full tank) by sail area</figcaption>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        width="100%"
        onMouseMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          const px = ((e.clientX - r.left) / r.width) * W;
          const a = ((px - PAD.l) / (W - PAD.l - PAD.r)) * maxA;
          setHover(a >= 0 && a <= maxA ? a : null);
        }}
        onMouseLeave={() => setHover(null)}
      >
        <line x1={PAD.l} x2={W - PAD.r} y1={y(0)} y2={y(0)} className="axis" />
        {limit < maxY && (
          <>
            <line x1={PAD.l} x2={W - PAD.r} y1={y(limit)} y2={y(limit)} className="limit" />
            <text x={W - PAD.r} y={y(limit) - 3} textAnchor="end" className="lbl">
              film limit {fmt(limit * 1000, 1)}
            </text>
          </>
        )}
        <path
          d={pts.map(([a, v], k) => `${k ? "L" : "M"}${x(a).toFixed(1)},${y(v).toFixed(1)}`).join("")}
          className="curve"
        />
        <circle cx={x(d.sailArea)} cy={y(cur)} r={4} className="mark" />
        {[0, 0.5, 1].map((f) => (
          <text key={f} x={x(maxA * f)} y={H - 6} textAnchor="middle" className="lbl">
            {fmt((maxA * f) / 1e6, 0)}
            {f === 1 ? " km²" : ""}
          </text>
        ))}
        {[0, 0.5].map((f) => (
          <text key={f} x={PAD.l - 4} y={y(maxY * f) + 3} textAnchor="end" className="lbl">
            {fmt(maxY * f * 1000, 1)}
          </text>
        ))}
        {hv && (
          <>
            <line x1={x(hv[0]!)} x2={x(hv[0]!)} y1={PAD.t} y2={y(0)} className="cross" />
            <text x={PAD.l + 4} y={PAD.t + 10} className="lbl hv">
              {fmt(hv[0]! / 1e6, 0)} km² → {fmt(hv[1]! * 1000)} mm/s²
            </text>
          </>
        )}
      </svg>
    </figure>
  );
}
