import { useCallback, useEffect, useRef, useState } from "react";
import type { Game } from "../game";
import type { NavClient } from "../nav/navClient";
import { DAY } from "../sim/constants";
import { MODE_LABEL, type PropulsionMode } from "../sim/nav/autopilot";
import type { Body } from "../sim/nav/bodies";
import { bodyState } from "../sim/nav/bodies";
import { defaultWindow, type Porkchop, type PorkchopRequest, type RouteOption } from "../sim/nav/porkchop";
import { formatDuration } from "../sim/time";
import { fmtKm } from "./format";
import type { ContactGoal } from "../sim/ship/controller";
import { uncertainty } from "../contacts";
import { bump } from "./shipActions";
import { ReachLine } from "./ReachViews";
import type { UiState } from "./store";

const GRID = 48;

/** Sequential blue ramp (100 → 700). On the dark surface low Δv (good) is the brightest step. */
const RAMP = ["#cce3fd", "#a6cdf9", "#7bb3f2", "#4f95e6", "#2f77cf", "#1d5aa8", "#0e3d7e"].map((h) => [
  parseInt(h.slice(1, 3), 16),
  parseInt(h.slice(3, 5), 16),
  parseInt(h.slice(5, 7), 16),
]);
function ramp(f: number): string {
  const x = Math.min(Math.max(f, 0), 1) * (RAMP.length - 1);
  const i = Math.min(Math.floor(x), RAMP.length - 2);
  const u = x - i;
  const a = RAMP[i]!;
  const b = RAMP[i + 1]!;
  return `rgb(${a.map((c, k) => Math.round(c + (b[k]! - c) * u)).join(",")})`;
}

/** Where the ship starts from: its dock's orbit, or its current free-flight state. */
function originOf(game: Game): Body {
  const { ship } = game;
  if (ship.dockedAt !== null)
    return { kind: "orbit", elements: game.world.habitats[ship.dockedAt]!.elements };
  const s = ship.state;
  return { kind: "state", t: s.t, r: [...s.r], v: [...s.v] };
}

interface Computed {
  porkchop: Porkchop;
  routes: RouteOption[];
  /** What it was computed for: "h:<habitat>" or "c:<contact key>:<goal>". */
  target: string;
  mode: PropulsionMode;
  ms: number;
}

const PLOT = { w: 470, h: 250, ml: 46, mr: 10, mt: 8, mb: 30 };

/** Navigation computer: transfer-window (porkchop) chart, suggested routes and autopilot engagement. */
export function NavComputer({
  game,
  ui,
  nav,
  onClose,
}: {
  game: Game;
  ui: UiState;
  nav: NavClient;
  onClose: () => void;
}) {
  const { ship, world, clock } = game;
  void ui.shipVersion;
  const target = ship.target;
  const contact = ship.contact;
  const [goal, setGoal] = useState<ContactGoal>("rendezvous");
  const tkey = contact ? `c:${contact.key}:${goal}` : target !== null ? `h:${target}` : null;
  const [mode, setMode] = useState<PropulsionMode>("sail");
  const [data, setData] = useState<Computed | null>(null);
  const [custom, setCustom] = useState<RouteOption | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [hover, setHover] = useState<{ i: number; j: number; x: number; y: number } | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const reqSeq = useRef(0);

  const compute = useCallback(() => {
    if (tkey === null || (!contact && target === ship.dockedAt)) return;
    const origin = originOf(game);
    const tgt: Body = contact ? contact.body : { kind: "orbit", elements: world.habitats[target!]!.elements };
    const w = defaultWindow(origin, tgt, clock.t);
    if (contact) {
      // Meet it before it makes port.
      const end = contact.arrive - 0.5 * DAY;
      w.tofMax = Math.min(w.tofMax, end - clock.t);
      w.tofMin = Math.min(w.tofMin, 0.5 * w.tofMax);
      w.depEnd = Math.max(clock.t + DAY, Math.min(w.depEnd, end - w.tofMin));
      if (w.tofMax < 2 * DAY) {
        setError(`The ${contact.name} makes port before the ship could reach it.`);
        setData(null);
        return;
      }
    }
    const req: PorkchopRequest = {
      spec: ship.spec,
      mass: ship.state.mass,
      origin,
      target: tgt,
      ...w,
      nDep: GRID,
      nTof: GRID,
      ...(contact && goal === "flyby" ? { goal: "flyby" as const } : {}),
    };
    const seq = ++reqSeq.current;
    setBusy("Computing transfer windows…");
    setError(null);
    setCustom(null);
    nav
      .request<"plan">({ type: "plan", req, mode })
      .then((r) => {
        if (seq !== reqSeq.current) return;
        setData({ porkchop: r.porkchop, routes: r.routes, target: tkey, mode, ms: r.ms });
        setBusy(null);
      })
      .catch((e: Error) => {
        if (seq !== reqSeq.current) return;
        setError(e.message);
        setBusy(null);
      });
  }, [game, nav, mode, target, contact, goal, tkey, ship, world, clock]);

  // Recompute when the target or propulsion mode changes.
  useEffect(() => {
    if (data?.target === tkey && data?.mode === mode) return;
    compute();
  }, [tkey, mode]); // eslint-disable-line react-hooks/exhaustive-deps

  const simulateCell = (i: number, j: number) => {
    if (!data) return;
    const pc = data.porkchop;
    const seq = ++reqSeq.current;
    setBusy("Simulating route…");
    nav
      .request<"route">({
        type: "route",
        req: pc.req,
        departure: pc.depTimes[i]!,
        tof: pc.tofs[j]!,
        mode: data.mode,
      })
      .then((r) => {
        if (seq !== reqSeq.current) return;
        setCustom(r.route);
        setBusy(null);
      })
      .catch((e: Error) => {
        if (seq !== reqSeq.current) return;
        setError(e.message);
        setBusy(null);
      });
  };

  // What the chart shows: sailing first, the estimated propellant (sail-aware: the sail gives what it
  // can, the ion drive the sunward parts); otherwise the impulsive Δv. Scale: brightest = cheapest,
  // darkest = the most the ship can fly (everything beyond is hatched).
  const pc = data?.porkchop;
  const sailChart = data?.mode === "sail";
  const metric = pc ? (sailChart ? pc.sailPropellant : pc.dv) : [];
  const ok = (k: number) =>
    pc
      ? sailChart
        ? pc.sailPropellant[k]! <= pc.req.mass - pc.req.spec.dryMass
        : pc.feasible[k] === 1
      : false;
  let lo = 0;
  let hi = 1;
  if (pc) {
    let maxFeasible = -Infinity;
    let maxAll = -Infinity;
    lo = Infinity;
    metric.forEach((v, k) => {
      if (!Number.isFinite(v)) return;
      lo = Math.min(lo, v);
      maxAll = Math.max(maxAll, v);
      if (ok(k)) maxFeasible = Math.max(maxFeasible, v);
    });
    if (!Number.isFinite(lo)) lo = 0;
    hi = Math.max(Number.isFinite(maxFeasible) ? maxFeasible : Math.min(maxAll, lo * 3), lo + 100);
  }
  const fmtMetric = (v: number) =>
    sailChart ? `${(v / 1000).toFixed(0)} t` : `${(v / 1000).toFixed(1)} km/s`;
  const allRoutes = [...(data?.routes ?? []), ...(custom ? [custom] : [])];

  // Draw the chart.
  useEffect(() => {
    const cv = canvas.current;
    if (!cv) return;
    const dpr = window.devicePixelRatio || 1;
    cv.width = PLOT.w * dpr;
    cv.height = PLOT.h * dpr;
    const g = cv.getContext("2d")!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, PLOT.w, PLOT.h);
    if (!pc) return;
    const { ml, mr, mt, mb } = PLOT;
    const pw = PLOT.w - ml - mr;
    const ph = PLOT.h - mt - mb;
    const nD = pc.depTimes.length;
    const nT = pc.tofs.length;
    const cw = pw / nD;
    const ch = ph / nT;

    // Diagonal hatch for cells the ship cannot fly.
    const hatchCv = document.createElement("canvas");
    hatchCv.width = hatchCv.height = 6;
    const hg = hatchCv.getContext("2d")!;
    hg.strokeStyle = "rgba(3,5,10,0.75)";
    hg.lineWidth = 1.2;
    hg.beginPath();
    hg.moveTo(0, 6);
    hg.lineTo(6, 0);
    hg.stroke();
    const hatch = g.createPattern(hatchCv, "repeat")!;

    for (let i = 0; i < nD; i++) {
      for (let j = 0; j < nT; j++) {
        const k = i * nT + j;
        const val = metric[k]!;
        if (!Number.isFinite(val) || !Number.isFinite(pc.dv[k]!)) continue; // no solution: leave the surface
        const x = ml + i * cw;
        const y = mt + ph - (j + 1) * ch;
        g.globalAlpha = ok(k) ? 1 : 0.35;
        g.fillStyle = ramp((val - lo) / (hi - lo));
        g.fillRect(x, y, cw + 0.5, ch + 0.5);
        g.globalAlpha = 1;
        if (!ok(k)) {
          g.fillStyle = hatch;
          g.fillRect(x, y, cw + 0.5, ch + 0.5);
        }
      }
    }

    // Axes (recessive).
    g.strokeStyle = "#2a3a50";
    g.lineWidth = 1;
    g.strokeRect(ml + 0.5, mt + 0.5, pw, ph);
    g.fillStyle = "#6f8299";
    g.font = "10px Segoe UI, system-ui, sans-serif";
    const now = pc.req.depStart;
    const span = (pc.req.depEnd - now) / DAY;
    const step = niceStep(span / 5);
    g.textAlign = "center";
    for (let d = 0; d <= span + 1e-6; d += step) {
      const x = ml + (d / span) * pw;
      g.fillText(`${d}`, x, mt + ph + 12);
    }
    g.fillText("Departure (days from now)", ml + pw / 2, PLOT.h - 3);
    const t0 = pc.req.tofMin / DAY;
    const t1 = pc.req.tofMax / DAY;
    const tstep = niceStep((t1 - t0) / 5);
    g.textAlign = "right";
    for (let d = Math.ceil(t0 / tstep) * tstep; d <= t1; d += tstep) {
      const y = mt + ph - ((d - t0) / (t1 - t0)) * ph;
      g.fillText(`${d}`, ml - 4, y + 3);
    }
    g.save();
    g.translate(11, mt + ph / 2);
    g.rotate(-Math.PI / 2);
    g.textAlign = "center";
    g.fillText("Flight time (days)", 0, 0);
    g.restore();

    // Route markers: surface ring, then a white ring, then a label.
    const px = (r: RouteOption) => ({
      x: ml + ((r.departure - now) / (pc.req.depEnd - now)) * pw,
      y: mt + ph - ((r.tof - pc.req.tofMin) / (pc.req.tofMax - pc.req.tofMin)) * ph,
    });
    allRoutes.forEach((r, n) => {
      const { x, y } = px(r);
      g.beginPath();
      g.arc(x, y, 5, 0, Math.PI * 2);
      g.lineWidth = 4;
      g.strokeStyle = "#03050a";
      g.stroke();
      g.lineWidth = 2;
      g.strokeStyle = r === custom ? "#ff9a3c" : "#ffffff";
      g.stroke();
      g.textAlign = "left";
      g.fillStyle = "#e8eef6";
      g.font = "600 10px Segoe UI, system-ui, sans-serif";
      g.lineWidth = 3;
      g.strokeStyle = "#03050a";
      const label = r === custom ? "Custom" : String.fromCharCode(65 + n);
      g.strokeText(label, x + 8, y + 3);
      g.fillText(label, x + 8, y + 3);
    });
  }, [pc, lo, hi, data, custom, sailChart]); // eslint-disable-line react-hooks/exhaustive-deps

  const cellAt = (e: React.MouseEvent) => {
    if (!pc) return null;
    const rect = (e.target as HTMLCanvasElement).getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const pw = PLOT.w - PLOT.ml - PLOT.mr;
    const ph = PLOT.h - PLOT.mt - PLOT.mb;
    const i = Math.floor(((x - PLOT.ml) / pw) * pc.depTimes.length);
    const j = Math.floor(((PLOT.mt + ph - y) / ph) * pc.tofs.length);
    if (i < 0 || j < 0 || i >= pc.depTimes.length || j >= pc.tofs.length) return null;
    return { i, j, x, y };
  };

  const engage = (r: RouteOption) => {
    if (data === null) return;
    if (contact) ship.engageIntercept(r, contact, goal);
    else if (target !== null) ship.engage(r, target);
    bump(game);
    onClose();
  };

  // A computation is stale once the ship has left the state it was computed from.
  let stale: string | null = null;
  if (data && pc) {
    if (data.target !== tkey) stale = "Target changed";
    else if (JSON.stringify(pc.req.spec) !== JSON.stringify(ship.spec)) stale = "Ship refitted";
    else if (pc.req.origin.kind === "orbit" && ship.dockedAt === null) stale = "Ship has undocked";
    else if (pc.req.origin.kind === "state") {
      const s = bodyState(pc.req.origin, clock.t);
      const d = Math.hypot(s.r[0] - ship.state.r[0], s.r[1] - ship.state.r[1], s.r[2] - ship.state.r[2]);
      if (d > 1000e3) stale = "Ship course changed";
    }
    if (!stale && pc.req.depStart < clock.t - 0.5 * DAY && allRoutes.some((r) => r.departure < clock.t))
      stale = "Departure window has moved";
  }

  // How far the contact's track may be off at a time (from the latest contact data).
  const trackError = (t: number) => {
    const c = contact ? game.contacts.map.get(contact.key) : undefined;
    return c ? fmtKm(uncertainty(c, t)) : "";
  };

  const hv = hover && pc ? { ...hover, k: hover.i * pc.tofs.length + hover.j } : null;

  return (
    <div className="navpanel panel" data-testid="nav-computer">
      <div className="plan-header">
        <h3>Navigation computer</h3>
        {contact ? (
          <span>
            → <b data-testid="nav-contact">{contact.name}</b>
          </span>
        ) : (
          target !== null && (
            <span>
              → <b>{world.habitats[target]!.name}</b>
            </span>
          )
        )}
        {contact && (
          <label className="horizon">
            Aim
            <select
              value={goal}
              data-testid="nav-goal"
              onChange={(e) => setGoal(e.target.value as ContactGoal)}
            >
              <option value="rendezvous">Rendezvous (come alongside)</option>
              <option value="flyby">Flyby (pass close)</option>
              <option value="shadow">Shadow (follow at a distance)</option>
            </select>
          </label>
        )}
        <label className="horizon">
          Drive
          <select
            value={mode}
            data-testid="nav-mode"
            onChange={(e) => setMode(e.target.value as PropulsionMode)}
          >
            {(Object.keys(MODE_LABEL) as PropulsionMode[]).map((m) => (
              <option key={m} value={m}>
                {MODE_LABEL[m]}
              </option>
            ))}
          </select>
        </label>
        <button onClick={compute} disabled={tkey === null || busy !== null}>
          ↻ Recompute
        </button>
        <button className="close" onClick={onClose} title="Close (N)">
          ✕
        </button>
      </div>

      {tkey === null ? (
        <p className="hint">
          Select a habitat and set it as target (T) to plan a transfer, or choose a sunjammer in the ship's
          contacts to intercept it.
        </p>
      ) : !contact && target === ship.dockedAt ? (
        <p className="hint">The ship is already docked at the target.</p>
      ) : (
        <>
          <div className="nav-body">
            <div className="chart">
              <div className="chart-title">
                {sailChart
                  ? "Transfer windows: estimated propellant, sailing first"
                  : "Transfer windows: impulsive Δv by departure and flight time"}
                {busy && <span className="busy"> · {busy}</span>}
              </div>
              <div className="chart-wrap">
                <canvas
                  ref={canvas}
                  data-testid="porkchop"
                  style={{ width: PLOT.w, height: PLOT.h, cursor: pc ? "crosshair" : "default" }}
                  onMouseMove={(e) => setHover(cellAt(e))}
                  onMouseLeave={() => setHover(null)}
                  onClick={(e) => {
                    const c = cellAt(e);
                    if (c && pc && Number.isFinite(pc.dv[c.i * pc.tofs.length + c.j]!))
                      simulateCell(c.i, c.j);
                  }}
                />
                {hv && pc && (
                  <div
                    className="tooltip"
                    style={{ left: Math.min(hv.x + 14, PLOT.w - 170), top: Math.max(hv.y - 64, 0) }}
                  >
                    <div>
                      Depart in <b>{((pc.depTimes[hv.i]! - pc.req.depStart) / DAY).toFixed(0)} d</b>, fly{" "}
                      <b>{(pc.tofs[hv.j]! / DAY).toFixed(0)} d</b>
                    </div>
                    <div>
                      Δv{" "}
                      <b>
                        {Number.isFinite(pc.dv[hv.k]!)
                          ? `${(pc.dv[hv.k]! / 1000).toFixed(2)} km/s`
                          : "no solution"}
                      </b>
                    </div>
                    {sailChart && Number.isFinite(pc.dv[hv.k]!) && (
                      <div>
                        Propellant ≈ <b>{fmtMetric(pc.sailPropellant[hv.k]!)}</b> · sail ≈{" "}
                        <b>{Math.round(pc.sailShare[hv.k]! * 100)} %</b> of the Δv
                      </div>
                    )}
                    <div className={ok(hv.k) ? "hint" : "warn"}>
                      {Number.isFinite(pc.dv[hv.k]!)
                        ? ok(hv.k)
                          ? "Within the ship's capability · click to simulate"
                          : "Beyond propellant or thrust · click to try"
                        : ""}
                    </div>
                  </div>
                )}
              </div>
              <div className="ramp-legend">
                <span>{fmtMetric(lo)}</span>
                <i
                  className="ramp"
                  style={{
                    background: `linear-gradient(90deg, ${RAMP.map((_, n) => ramp(n / 6)).join(",")})`,
                  }}
                />
                <span>{fmtMetric(hi)} (ship limit)</span>
                <i className="hatch" />
                <span>beyond the ship</span>
              </div>
            </div>
            <div className="nav-side">
              <p className="hint">
                Sail first: the sail does all it can the whole way and the ion drive only tops up (slower, far
                less propellant); the chart shows the propellant it should need. A sail cannot push sunward,
                so the cheapest windows sit near the Hohmann flight time: faster trips need the ion drive for
                a sunward kick when heading inward and for braking when heading outward. Ion + sail: ion
                burns, the sail helping. Each route below is flown in full.
              </p>
              {contact ? (
                <p className="hint" data-testid="nav-intercept-hint">
                  The {contact.name} keeps to its transfer arc until it makes port{" "}
                  {formatDuration(Math.max(0, contact.arrive - clock.t))} from now. Rendezvous comes
                  alongside; shadow keeps {fmtKm(ship.shadowDistance)} behind it; a flyby passes within{" "}
                  {fmtKm(2e7)} without braking. The ± column is how far its track may be off at the meeting.
                </p>
              ) : (
                target !== null && <ReachLine game={game} ui={ui} id={target} />
              )}
              {data && <p className="hint">Computed in {data.ms.toFixed(0)} ms.</p>}
              {error && <p className="warn">{error}</p>}
              {stale && (
                <p className="warn" data-testid="nav-stale">
                  {stale}: recompute before engaging.
                </p>
              )}
            </div>
          </div>

          {data && (
            <table className="plan-table routes" data-testid="routes">
              <thead>
                <tr>
                  <th />
                  <th>Route</th>
                  <th>Departs</th>
                  <th>Flight</th>
                  <th>Arrives</th>
                  <th>Δv (imp.)</th>
                  <th>Propellant</th>
                  <th title="Share of the velocity change given by the sail">Sail</th>
                  <th>Result</th>
                  {contact && <th title="Error of the contact's track at the meeting">±</th>}
                  <th />
                </tr>
              </thead>
              <tbody>
                {allRoutes.length === 0 && (
                  <tr>
                    <td colSpan={contact ? 11 : 10} className="hint">
                      No transfer in this window is within the ship's capability. Refuel, sail via refuelling
                      stops (above), or pick a cell to try.
                    </td>
                  </tr>
                )}
                {allRoutes.map((r, n) => {
                  const res = r.result;
                  return (
                    <tr key={`${r.label}-${n}`}>
                      <td>
                        <b>{r === custom ? "·" : String.fromCharCode(65 + n)}</b>
                      </td>
                      <td>
                        {r.label} <span className="sub">{MODE_LABEL[r.mode]}</span>
                      </td>
                      <td>{r.departure - clock.t < 60 ? "now" : formatDuration(r.departure - clock.t)}</td>
                      <td>{formatDuration(res.endTime - r.departure)}</td>
                      <td>day {(res.endTime / DAY).toFixed(0)}</td>
                      <td>{(r.impulsiveDv / 1000).toFixed(2)} km/s</td>
                      <td>{(res.propellantUsed / 1000).toFixed(1)} t</td>
                      <td>{Math.round((100 * res.sailDv) / Math.max(res.sailDv + res.ionDv, 1))} %</td>
                      <td className={res.success ? "" : "warn"}>
                        {res.closest
                          ? `${res.success ? "✓ pass" : "miss:"} ${fmtKm(res.closest.distance)} at ${(res.closest.speed / 1000).toFixed(1)} km/s`
                          : res.success
                            ? contact
                              ? goal === "shadow"
                                ? "✓ shadowing"
                                : "✓ alongside"
                              : "✓ rendezvous"
                            : `miss ${fmtKm(res.missDistance)}, ${(res.relativeSpeed / 1000).toFixed(2)} km/s`}
                      </td>
                      {contact && <td>{trackError(res.closest?.t ?? res.endTime)}</td>}
                      <td>
                        <button
                          data-testid="engage"
                          disabled={!res.success || stale !== null}
                          onClick={() => engage(r)}
                        >
                          Engage
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </>
      )}
    </div>
  );
}

function niceStep(raw: number): number {
  const p = 10 ** Math.floor(Math.log10(raw));
  for (const m of [1, 2, 5, 10]) if (raw <= m * p) return m * p;
  return 10 * p;
}
