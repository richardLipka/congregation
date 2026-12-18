import type { Game } from "../game";
import { DAY, DEG } from "../sim/constants";
import { MODE_LABEL, PHASE_LABEL } from "../sim/nav/autopilot";
import { SAIL_PRESETS, type IonDirection, type PlanSegment, type SailCommand } from "../sim/ship/plan";
import { massFlow } from "../sim/ship/spec";
import { formatDuration } from "../sim/time";
import { ARC_COLOR } from "../render/ShipLayer";
import { useTicker } from "./App";
import { fmtKm } from "./format";
import { bump, updatePlan } from "./shipActions";
import type { UiState } from "./store";

const ION_DIRECTIONS: { value: IonDirection["kind"]; label: string }[] = [
  { value: "prograde", label: "Prograde" },
  { value: "retrograde", label: "Retrograde" },
  { value: "radialOut", label: "Radial out" },
  { value: "radialIn", label: "Radial in" },
  { value: "normal", label: "Normal" },
  { value: "antinormal", label: "Anti-normal" },
  { value: "rtn", label: "Custom (RTN)" },
];

const day = (t: number) => t / DAY;

function presetName(cmd: SailCommand): string {
  for (const [name, p] of Object.entries(SAIL_PRESETS)) {
    if (Math.abs(p.cone - cmd.cone) < 1e-9 && Math.abs(p.clock - cmd.clock) < 1e-9) return name;
  }
  return "Custom";
}

function NumberField({
  value,
  onChange,
  step = 1,
  min,
  max,
  width = 60,
  testId,
}: {
  value: number;
  onChange: (v: number) => void;
  step?: number;
  min?: number;
  max?: number;
  width?: number;
  testId?: string;
}) {
  return (
    <input
      type="number"
      className="num"
      style={{ width }}
      value={Number(value.toFixed(3))}
      step={step}
      min={min}
      max={max}
      data-testid={testId}
      onChange={(e) => {
        const v = Number(e.target.value);
        if (e.target.value !== "" && Number.isFinite(v)) onChange(v);
      }}
    />
  );
}

export function FlightPlanPanel({ game, ui, onNav }: { game: Game; ui: UiState; onNav: () => void }) {
  useTicker(4);
  const { ship, clock, world } = game;
  void ui.shipVersion; // re-render on plan changes
  const now = clock.t;
  const segments = [...ship.plan.segments].sort((a, b) => a.start - b.start);
  const lastEnd = segments.reduce((m, s) => Math.max(m, s.start + s.duration), now + 0.1 * DAY);

  const replace = (id: number, fn: (s: PlanSegment) => PlanSegment) =>
    updatePlan(game, (p) => ({ segments: p.segments.map((s) => (s.id === id ? fn(s) : s)) }));
  const remove = (id: number) =>
    updatePlan(game, (p) => ({ segments: p.segments.filter((s) => s.id !== id) }));
  const addIon = () =>
    updatePlan(game, (p) => ({
      segments: [
        ...p.segments,
        {
          id: ship.newSegmentId(),
          kind: "ion",
          start: lastEnd,
          duration: 5 * DAY,
          ion: { throttle: 1, direction: { kind: "prograde" } },
        },
      ],
    }));
  const addSail = () =>
    updatePlan(game, (p) => ({
      segments: [
        ...p.segments,
        {
          id: ship.newSegmentId(),
          kind: "sail",
          start: lastEnd,
          duration: 30 * DAY,
          sail: SAIL_PRESETS["Raise orbit"]!,
        },
      ],
    }));

  const ap = ship.approach && ship.approach.t >= now ? ship.approach : null;
  const pred = ship.prediction;
  const endMass = pred ? pred.end.mass : ship.state.mass;
  const dock = ship.target !== null ? ship.checkDock(ship.target) : null;

  return (
    <div className="planpanel panel" data-testid="flight-plan">
      <div className="plan-header">
        <h3>Flight plan</h3>
        <button
          className={ui.navOpen ? "active" : ""}
          onClick={onNav}
          data-testid="open-nav"
          title="Plan a transfer to the target (N)"
        >
          ◎ Nav computer
        </button>
        <button onClick={addIon} data-testid="add-ion">
          + Ion burn
        </button>
        <button onClick={addSail} data-testid="add-sail">
          + Sail
        </button>
        <button onClick={() => updatePlan(game, () => ({ segments: [] }))} disabled={segments.length === 0}>
          Clear
        </button>
        <span className="legend">
          {(["Coast", "Sail", "Ion", "Ion + sail"] as const).map((l, i) => (
            <span key={l}>
              <i style={{ background: ARC_COLOR[i as 0 | 1 | 2 | 3] }} />
              {l}
            </span>
          ))}
        </span>
        <label className="horizon">
          Coast after plan
          <NumberField
            value={ship.coastHorizon / DAY}
            min={10}
            max={2000}
            step={30}
            onChange={(v) => {
              ship.coastHorizon = Math.min(Math.max(v, 10), 2000) * DAY;
              ship.repredict();
              updatePlan(game, (p) => p);
            }}
          />
          d
        </label>
      </div>

      {ship.autopilot ? (
        <div className="autopilot" data-testid="autopilot">
          <div>
            <span className="badge ap">AUTOPILOT</span> {MODE_LABEL[ship.autopilot.mode]} to{" "}
            <b>
              {ship.autopilot.contact
                ? `${ship.autopilot.goal === "flyby" ? "pass" : ship.autopilot.goal === "shadow" ? "shadow" : "meet"} the ${ship.autopilot.contact.name}`
                : world.habitats[ship.autopilot.target]!.name}
            </b>
            , arriving day {day(ship.autopilot.arrival).toFixed(1)} (in{" "}
            {formatDuration(Math.max(ship.autopilot.arrival - now, 0))}
            ), propellant {(ship.autopilot.expected.propellantUsed / 1000).toFixed(1)} t.{" "}
            <button
              onClick={() => {
                ship.disengage();
                bump(game);
              }}
              data-testid="disengage"
            >
              Disengage
            </button>
          </div>
          <div className="phases">
            {ship.autopilot.phases.map((p, n) => {
              const st = now >= p.end ? "past" : now >= p.start ? "active" : "";
              return (
                <span key={n} className={`phase ${p.phase} ${st}`}>
                  {PHASE_LABEL[p.phase]}{" "}
                  <span className="sub">
                    day {day(p.start).toFixed(0)}–{day(p.end).toFixed(0)}
                  </span>
                </span>
              );
            })}
          </div>
          <p className="hint">
            {segments.length} steering segments. Adding or editing segments takes the ship off autopilot.
          </p>
        </div>
      ) : segments.length === 0 ? (
        <p className="hint">
          No segments. {ship.dockedAt !== null ? "The ship departs when the first segment starts. " : ""}Add
          an ion burn or a sail segment; the predicted trajectory updates instantly.
        </p>
      ) : (
        <table className="plan-table">
          <thead>
            <tr>
              <th />
              <th>Start (day)</th>
              <th>Duration (d)</th>
              <th>Settings</th>
              <th>Cost</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {segments.map((s) => {
              const active = now >= s.start && now < s.start + s.duration;
              return (
                <tr key={s.id} className={active ? "active" : s.start + s.duration <= now ? "past" : ""}>
                  <td>
                    <span className={`badge ${s.kind}`}>{s.kind === "ion" ? "ION" : "SAIL"}</span>
                  </td>
                  <td>
                    <NumberField
                      value={day(s.start)}
                      step={1}
                      width={74}
                      onChange={(v) => replace(s.id, (x) => ({ ...x, start: Math.max(v * DAY, 0) }))}
                    />
                    <div className="sub">
                      {s.start > now ? `in ${formatDuration(s.start - now)}` : active ? "now" : ""}
                    </div>
                  </td>
                  <td>
                    <NumberField
                      value={day(s.duration)}
                      step={1}
                      min={0}
                      onChange={(v) => replace(s.id, (x) => ({ ...x, duration: Math.max(v, 0) * DAY }))}
                    />
                  </td>
                  <td className="settings">
                    {s.kind === "ion" ? (
                      <>
                        <NumberField
                          value={s.ion.throttle * 100}
                          min={0}
                          max={100}
                          step={10}
                          width={52}
                          onChange={(v) =>
                            replace(s.id, (x) =>
                              x.kind === "ion"
                                ? { ...x, ion: { ...x.ion, throttle: Math.min(Math.max(v, 0), 100) / 100 } }
                                : x,
                            )
                          }
                        />
                        %
                        <select
                          value={s.ion.direction.kind}
                          onChange={(e) => {
                            const kind = e.target.value as IonDirection["kind"];
                            const direction: IonDirection =
                              kind === "rtn" ? { kind, azimuth: 0, elevation: 0 } : { kind };
                            replace(s.id, (x) =>
                              x.kind === "ion" ? { ...x, ion: { ...x.ion, direction } } : x,
                            );
                          }}
                        >
                          {ION_DIRECTIONS.map((d) => (
                            <option key={d.value} value={d.value}>
                              {d.label}
                            </option>
                          ))}
                        </select>
                        {s.ion.direction.kind === "rtn" && (
                          <>
                            az
                            <NumberField
                              value={s.ion.direction.azimuth / DEG}
                              step={5}
                              width={50}
                              onChange={(v) =>
                                replace(s.id, (x) =>
                                  x.kind === "ion" && x.ion.direction.kind === "rtn"
                                    ? {
                                        ...x,
                                        ion: {
                                          ...x.ion,
                                          direction: { ...x.ion.direction, azimuth: v * DEG },
                                        },
                                      }
                                    : x,
                                )
                              }
                            />
                            el
                            <NumberField
                              value={s.ion.direction.elevation / DEG}
                              step={5}
                              width={50}
                              onChange={(v) =>
                                replace(s.id, (x) =>
                                  x.kind === "ion" && x.ion.direction.kind === "rtn"
                                    ? {
                                        ...x,
                                        ion: {
                                          ...x.ion,
                                          direction: { ...x.ion.direction, elevation: v * DEG },
                                        },
                                      }
                                    : x,
                                )
                              }
                            />
                          </>
                        )}
                      </>
                    ) : (
                      <>
                        <select
                          value={presetName(s.sail)}
                          onChange={(e) => {
                            const p = SAIL_PRESETS[e.target.value];
                            if (p) replace(s.id, (x) => (x.kind === "sail" ? { ...x, sail: p } : x));
                          }}
                        >
                          {[...Object.keys(SAIL_PRESETS), "Custom"].map((n) => (
                            <option key={n} value={n} disabled={n === "Custom"}>
                              {n}
                            </option>
                          ))}
                        </select>
                        cone
                        <NumberField
                          value={s.sail.cone / DEG}
                          min={0}
                          max={89}
                          step={5}
                          width={50}
                          onChange={(v) =>
                            replace(s.id, (x) =>
                              x.kind === "sail"
                                ? { ...x, sail: { ...x.sail, cone: Math.min(Math.max(v, 0), 89) * DEG } }
                                : x,
                            )
                          }
                        />
                        clock
                        <NumberField
                          value={s.sail.clock / DEG}
                          step={15}
                          width={50}
                          onChange={(v) =>
                            replace(s.id, (x) =>
                              x.kind === "sail" ? { ...x, sail: { ...x.sail, clock: v * DEG } } : x,
                            )
                          }
                        />
                      </>
                    )}
                  </td>
                  <td className="cost">
                    {s.kind === "ion"
                      ? `${((massFlow(ship.spec.ion) * s.ion.throttle * s.duration) / 1000).toFixed(1)} t`
                      : "free"}
                  </td>
                  <td>
                    <button onClick={() => remove(s.id)} title="Delete segment">
                      ✕
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}

      <div className="plan-summary" data-testid="plan-summary">
        <span>
          Propellant after plan: <b>{((endMass - ship.spec.dryMass) / 1000).toFixed(1)} t</b>
        </span>
        {pred?.depletedAt != null && (
          <span className="warn">Propellant runs out on day {day(pred.depletedAt).toFixed(1)}</span>
        )}
        {ship.contact && ap ? (
          <span data-testid="approach">
            Closest approach to the <b>{ship.contact.name}</b>: <b>{fmtKm(ap.distance)}</b> in{" "}
            {formatDuration(ap.t - now)}, relative speed {(ap.relativeSpeed / 1000).toFixed(2)} km/s
          </span>
        ) : ship.contact ? (
          <span className="hint">Plan an intercept of the {ship.contact.name} in the nav computer (N).</span>
        ) : ship.target === null ? (
          <span className="hint">
            Select a habitat and press “Set as target” (T) to see the closest approach.
          </span>
        ) : ap ? (
          <span data-testid="approach">
            Closest approach to <b>{world.habitats[ship.target]!.name}</b>: <b>{fmtKm(ap.distance)}</b> in{" "}
            {formatDuration(ap.t - now)}, relative speed {(ap.relativeSpeed / 1000).toFixed(2)} km/s
          </span>
        ) : (
          <span className="hint">No approach ahead within the prediction.</span>
        )}
        {dock && ship.dockedAt === null && (
          <span>
            Dock now: {dock.ok ? "possible" : dock.reason} (Δv {(dock.deltaV / 1000).toFixed(2)} km/s,{" "}
            {(dock.propellant / 1000).toFixed(1)} t)
          </span>
        )}
      </div>
    </div>
  );
}
