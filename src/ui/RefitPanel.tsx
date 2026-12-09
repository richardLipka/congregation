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
import { bump } from "./shipActions";

/** Editable fields: label, design key, display unit and its factor to SI. */
const FIELDS: [string, keyof ShipDesign, string, number, number][] = [
  ["Hull and holds", "hullMass", "t", 1000, 10],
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
      <p className="sub">
        Dry {fmt(m.dry / 1000, 0)} t = hull {fmt(m.hull / 1000, 0)} + sail {fmt(m.sail / 1000, 0)} + power
        plant {fmt(m.power / 1000, 0)} + tanks {fmt(m.tanks / 1000, 0)} t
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
      <SailChart d={d} />
      <div className="actions">
        <button
          data-testid="refit-apply"
          disabled={ship.dockedAt === null || m.dry <= 0}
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
