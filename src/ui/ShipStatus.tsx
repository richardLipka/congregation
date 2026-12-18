import { useState } from "react";
import type { Game } from "../game";
import { autoLayout } from "../sim/ship/deck";
import { STARTER_DESIGN } from "../sim/ship/spec";
import { DeckPlan } from "./DeckPlan";
import { RefitPanel } from "./RefitPanel";
import { CrewPanel } from "./CrewPanel";
import { ContactsPanel } from "./ContactsPanel";
import { bodyState } from "../sim/nav/bodies";
import { PHASE_LABEL } from "../sim/nav/autopilot";
import { controlAt } from "../sim/ship/plan";
import { DAY } from "../sim/constants";
import { formatDuration } from "../sim/time";
import { characteristicAcceleration, deltaVRemaining, ionPower, sailAcceleration } from "../sim/ship/spec";
import { norm } from "../sim/ship/vec";
import { useTicker } from "./App";
import { fmtAU, fmtKm, fmtLight } from "./format";
import { bump } from "./shipActions";
import type { UiState } from "./store";

export function ShipStatus({ game, ui, onFollow }: { game: Game; ui: UiState; onFollow: () => void }) {
  useTicker(5);
  const [refit, setRefit] = useState(false);
  const [plan, setPlan] = useState(false);
  const [crew, setCrew] = useState(false);
  const [contacts, setContacts] = useState(false);
  const panel = (which: "crew" | "plan" | "contacts") => {
    setCrew(which === "crew" ? !crew : false);
    setPlan(which === "plan" ? !plan : false);
    setContacts(which === "contacts" ? !contacts : false);
  };
  const company = game.company;
  const { ship, world, clock } = game;
  const s = ship.state;
  const spec = ship.spec;
  const r = norm(s.r);
  const prop = ship.propellant;
  const control = ship.dockedAt === null ? controlAt(ship.plan, clock.t) : { ion: null, sail: null };
  const target = ship.target !== null ? game.eph.stateAt(ship.target, clock.t) : null;
  const ap = ship.autopilot;
  const phase = ap?.phases.find((p) => clock.t >= p.start && clock.t < p.end);
  const dev = ap ? ship.deviation() : null;
  const targetDist = target ? Math.hypot(s.r[0] - target.x, s.r[1] - target.y, s.r[2] - target.z) : null;
  const contactNow = ship.contact ? bodyState(ship.contact.body, clock.t) : null;
  const contactDist = contactNow
    ? Math.hypot(s.r[0] - contactNow.r[0], s.r[1] - contactNow.r[1], s.r[2] - contactNow.r[2])
    : null;
  const formation = ship.formation;

  return (
    <section data-testid="ship-status">
      <h3>Ship · {spec.name}</h3>
      <div className="ship-state">
        {ship.dockedAt !== null ? (
          <>
            Docked at <b>{world.habitats[ship.dockedAt]!.name}</b>
          </>
        ) : formation ? (
          <span data-testid="formation">
            {formation.goal === "shadow" ? "Shadowing" : "Alongside"} the <b>{formation.contact.name}</b>
            {formation.goal === "shadow" && <> at {fmtKm(formation.distance)}</>}{" "}
            <button
              className="link"
              onClick={() => {
                ship.breakOff();
                bump(game);
              }}
              data-testid="break-off"
            >
              break off
            </button>
          </span>
        ) : (
          <>In flight</>
        )}
        {control.ion && <span className="badge ion">ION {Math.round(control.ion.throttle * 100)}%</span>}
        {control.sail && <span className="badge sail">SAIL</span>}
        {ship.depleted && <span className="badge warn">NO PROPELLANT</span>}
      </div>
      {ap && (
        <div className="ap-status" data-testid="ap-status">
          <span className="badge ap">AUTOPILOT</span>{" "}
          {clock.t < ap.departure
            ? `Departs in ${formatDuration(ap.departure - clock.t)}`
            : phase
              ? PHASE_LABEL[phase.phase]
              : "Arriving"}
          <div className="sub">
            ETA {formatDuration(Math.max(ap.arrival - clock.t, 0))}
            {dev !== null && <> · off track {fmtKm(dev)}</>}
          </div>
        </div>
      )}
      <div className="propbar" title="Propellant">
        <div style={{ width: `${(prop / spec.propellantCapacity) * 100}%` }} />
      </div>
      <dl>
        <dt>Crew</dt>
        <dd data-testid="ship-crew">
          {company.hands.length} · morale {Math.round(company.morale() * 100)} % · {Math.round(company.purse)}{" "}
          q
        </dd>
        <dt>Propellant</dt>
        <dd>
          {(prop / 1000).toFixed(1)} / {(spec.propellantCapacity / 1000).toFixed(0)} t
        </dd>
        <dt>Ion Δv left</dt>
        <dd>{(deltaVRemaining(spec, s.mass) / 1000).toFixed(2)} km/s</dd>
        <dt>Ion accel.</dt>
        <dd>{((spec.ion.thrust / s.mass) * 1000).toFixed(2)} mm/s²</dd>
        <dt>Ion power</dt>
        <dd>{(ionPower(spec.ion) / 1e6).toFixed(0)} MW</dd>
        <dt>Sail a꜀ (1 AU)</dt>
        <dd>{(characteristicAcceleration(spec, s.mass) * 1000).toFixed(2)} mm/s²</dd>
        <dt>Sail here</dt>
        <dd>{(sailAcceleration(spec.sail, s.mass, r) * 1000).toFixed(2)} mm/s²</dd>
        <dt>Sun distance</dt>
        <dd>{fmtAU(r)}</dd>
        <dt>Speed</dt>
        <dd>{(norm(s.v) / 1000).toFixed(2)} km/s</dd>
        {ship.contact && contactDist !== null && (
          <>
            <dt>Target</dt>
            <dd data-testid="ship-contact">{ship.contact.name}</dd>
            <dt>Distance</dt>
            <dd>{contactDist < 1e9 ? fmtKm(contactDist) : fmtAU(contactDist)}</dd>
          </>
        )}
        {ship.target !== null && targetDist !== null && (
          <>
            <dt>Target</dt>
            <dd>{world.habitats[ship.target]!.name}</dd>
            <dt>Distance</dt>
            <dd>{fmtAU(targetDist)}</dd>
            <dt>Signal delay</dt>
            <dd>{fmtLight(targetDist)}</dd>
          </>
        )}
      </dl>
      {ship.events.length > 0 && (
        <ul className="ship-log" data-testid="ship-log">
          {ship.events.slice(-4).map((e, n) => (
            <li key={n} className={e.kind}>
              <span className="sub">d{(e.t / DAY).toFixed(1)}</span> {e.text}
              {e.habitat !== undefined && <> {world.habitats[e.habitat]!.name}</>}
            </li>
          ))}
        </ul>
      )}
      <div className="actions">
        <button className={ui.followShip ? "active" : ""} onClick={onFollow} title="Follow ship (G)">
          ⌖ Follow ship
        </button>
        {ship.dockedAt !== null && (
          <button
            onClick={() => {
              ship.refuel();
              bump(game);
            }}
            title="Free until the economy exists (Phase 4)"
          >
            ⛽ Refuel
          </button>
        )}
        <button
          className={crew ? "active" : ""}
          onClick={() => panel("crew")}
          data-testid="open-crew"
          title="The hands, their morale, the stores and the purse; hiring in port; the augur and the news"
        >
          ☺ Crew {company.hands.length}
        </button>
        <button
          className={contacts ? "active" : ""}
          onClick={() => panel("contacts")}
          data-testid="open-contacts"
          title="Other sunjammers on the instruments or reported in port; choose one to intercept"
        >
          ◎ Ships {game.contacts.map.size}
        </button>
        <button
          className={plan ? "active" : ""}
          onClick={() => panel("plan")}
          data-testid="open-ship-plan"
          title="The ship's decks, rooms and what is on its hull"
        >
          ▦ Decks
        </button>
        {ship.dockedAt !== null && (
          <button
            className={refit ? "active" : ""}
            onClick={() => setRefit(!refit)}
            data-testid="open-refit"
            title="Change the sail, drive, tanks and hull (free until the economy exists)"
          >
            ⚙ Refit
          </button>
        )}
      </div>
      {refit && ship.dockedAt !== null && <RefitPanel game={game} onClose={() => setRefit(false)} />}
      {crew && !refit && (
        <CrewPanel
          game={game}
          onClose={() => setCrew(false)}
          onFocus={(h) => game.store.set({ selected: h })}
        />
      )}
      {contacts && !refit && (
        <ContactsPanel
          game={game}
          onClose={() => setContacts(false)}
          onNav={() => {
            setContacts(false);
            game.store.set({ navOpen: true, paused: true });
          }}
        />
      )}
      {plan && !refit && (
        <DeckPlan
          title={ship.spec.name}
          fittings={(ship.spec.design ?? STARTER_DESIGN).fittings ?? {}}
          layout={
            (ship.spec.design ?? STARTER_DESIGN).deck ??
            autoLayout((ship.spec.design ?? STARTER_DESIGN).fittings ?? {})
          }
          onClose={() => setPlan(false)}
        />
      )}
    </section>
  );
}
