import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { StationBar, StationPanel, toggleNav, toggleStation } from "./StationBar";
import { NavMap } from "../render/NavMap";
import type { Game } from "../game";
import { TopBar } from "./TopBar";
import { SidePanel } from "./SidePanel";
import { HabitatPanel } from "./HabitatPanel";
import { FlightPlanPanel } from "./FlightPlanPanel";
import { NavComputer } from "./NavComputer";
import { NavClient } from "../nav/navClient";
import { orbitOfState } from "../sim/nav/reach";
import { DAY } from "../sim/constants";
import { ChroniclePanel, HistoryOverlay } from "./SocietyViews";
import type { MapMode } from "../render/societyColors";
import { ShipInfoPanel } from "./FleetViews";
import { bump } from "./shipActions";
import { WARP_LEVELS } from "./store";
import { ReplayPanel } from "./ReplayPanel";
import { HistoryBook } from "./HistoryBook";
import { LiveHistory } from "../hist/live";
import { loadRecord } from "../hist/replay";
import { dayOfT } from "../hist/calendar";
import { worldCheck } from "../hist/record";
import { welcomeIn } from "../hist/liveState";
import { DAYS_PER_YEAR } from "../hist/calendar";
import { crewTick } from "../crewLoop";

export function App({ game }: { game: Game }) {
  const host = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<NavMap | null>(null);
  const ui = useSyncExternalStore(game.store.subscribe, game.store.get);
  const [nav, setNav] = useState<NavClient | null>(null);

  useEffect(() => {
    const n = new NavClient();
    setNav(n);
    return () => n.dispose();
  }, []);

  useArrivalPause(game);
  useLive(game);
  useCrew(game);
  useReach(game, nav);

  useEffect(() => {
    const m = new NavMap(host.current!, game.world, game.eph, game.store, game.clock, game.ship, () => ({
      live: game.live,
      reach: game.reach,
      replay: game.replay,
      known: game.contacts.ids(),
    }));
    m.start();
    setMap(m);
    (window as unknown as { __congregationMap: NavMap }).__congregationMap = m; // debug / perf hook
    return () => m.dispose();
  }, [game]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement) return;
      const s = game.store.get();
      if (e.code === "Space") {
        e.preventDefault();
        game.store.set({ paused: !s.paused });
      } else if (e.key === "." || e.key === "]") {
        game.store.set({ warpIndex: Math.min(s.warpIndex + 1, WARP_LEVELS.length - 1) });
      } else if (e.key === "," || e.key === "[") {
        game.store.set({ warpIndex: Math.max(s.warpIndex - 1, 0) });
      } else if (e.key === "f" && s.selected !== null) {
        map?.focusOn(s.selected);
      } else if (e.key === "g") {
        map?.focusShip();
      } else if (e.key === "t" && s.selected !== null) {
        game.ship.setTarget(game.ship.target === s.selected ? null : s.selected);
        bump(game);
      } else if (e.key === "Escape") {
        game.store.set({ selected: null, selectedShip: null, rulerTarget: null, follow: false });
      } else if (e.key === "Home") {
        map?.overview();
      } else if (e.key === "n") {
        toggleNav(game);
      } else if (e.key === "c") {
        toggleStation(game, "crew");
      } else if (e.key === "s") {
        toggleStation(game, "contacts");
      } else if (e.key === "d") {
        toggleStation(game, "decks");
      } else if (e.key === "y" && game.ship.dockedAt !== null) {
        toggleStation(game, "refit");
      } else if (e.key === "a" && game.ship.dockedAt !== null) {
        toggleStation(game, "port");
      } else if (e.key === "p") {
        game.store.set({ planOpen: !s.planOpen });
      } else if (e.key === "h") {
        game.store.set({ chronicleOpen: !s.chronicleOpen });
      } else if (e.key === "m") {
        const modes: MapMode[] = ["type", "polity", "prosperity", "standing", "plague", "reach"];
        game.store.set({ mapMode: modes[(modes.indexOf(s.mapMode) + 1) % modes.length]! });
      } else if (e.key === "r") {
        if (s.replayOpen) closeReplay(game);
        else game.store.set({ replayOpen: true, paused: true });
      } else if (e.key === "b") {
        game.store.set({ bookOpen: !s.bookOpen });
      } else if (e.key === "o") {
        game.store.set({ showOrbits: !s.showOrbits });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [game, map]);

  return (
    <div className="app">
      <div className="map-host" ref={host} data-testid="navmap" />
      <TopBar game={game} ui={ui} onOverview={() => map?.overview()} />
      <StationBar game={game} ui={ui} onFollow={() => map?.focusShip()} />
      <StationPanel game={game} ui={ui} />
      <SidePanel game={game} ui={ui} onFocus={(id) => map?.focusOn(id)} />
      {ui.selected !== null && <HabitatPanel game={game} ui={ui} onFocus={(id) => map?.focusOn(id)} />}
      {ui.selected === null && ui.selectedShip !== null && (
        <ShipInfoPanel game={game} ui={ui} onFocus={(id) => map?.focusOn(id)} />
      )}
      {ui.replayOpen ? (
        <ReplayPanel game={game} ui={ui} onFocus={(id) => map?.focusOn(id)} />
      ) : ui.planOpen ? (
        <FlightPlanPanel game={game} ui={ui} onNav={() => toggleNav(game)} />
      ) : null}
      {ui.chronicleOpen && (
        <ChroniclePanel
          game={game}
          ui={ui}
          onFocus={(id) => map?.focusOn(id)}
          onClose={() => game.store.set({ chronicleOpen: false })}
        />
      )}
      {ui.bookOpen && !ui.replayOpen && (
        <HistoryBook
          game={game}
          ui={ui}
          onFocus={(id) => map?.focusOn(id)}
          onClose={() => game.store.set({ bookOpen: false })}
        />
      )}
      <HistoryOverlay game={game} ui={ui} />
      {ui.navOpen && nav && (
        <NavComputer game={game} ui={ui} nav={nav} onClose={() => game.store.set({ navOpen: false })} />
      )}
      <div className="help">
        Drag: rotate · Right-drag: pan · Wheel: zoom · Click: select · Double-click / F: follow · Shift+click:
        measure distance · Space: pause · , . : warp · T: target · N: nav computer · G: ship · H: chronicle ·
        R: replay · B: book · M: map colours · O: orbits · Home: overview · Esc: clear · Ship: N helm · P plan
        · S ships · C crew · D decks · Y refit · A port
      </div>
    </div>
  );
}

/**
 * The live history: load the record of this world, restore the history engine at the start year in a
 * worker, keep it in step with the game clock, and keep game.replay showing its history up to today.
 */
function useLive(game: Game): void {
  useEffect(() => {
    let cancelled = false;
    let live: LiveHistory | null = null;
    const { seed } = game.world.config;
    const count = game.world.habitats.length;
    const base = import.meta.env.BASE_URL ?? "/";
    loadRecord(seed, count, worldCheck(game.world), base)
      .then((rec) => {
        if (cancelled) return;
        if (!rec) {
          game.store.set({ liveMissing: true });
          return;
        }
        live = new LiveHistory(rec, seed, count, game.start.year, game.start.home, base);
        game.live = live;
        live.onEnlisted = (hands) => {
          for (const h of hands) game.company.enlisted(Number(h.key), h.person, h.name);
        };
        live.subscribe(() => {
          const ui = game.store.get();
          // The replay shows the live history; while it is open, keep the day it shows.
          if (live!.view && live!.view !== game.replay) {
            const old = game.replay;
            if (old && ui.replayOpen) live!.view.seek(Math.min(old.day, live!.view.days));
            game.replay = live!.view;
          }
          game.store.set({ liveVersion: ui.liveVersion + 1 });
        });
        game.store.set({ liveVersion: game.store.get().liveVersion + 1 });
      })
      .catch((err: unknown) => {
        console.warn("No recorded history for the live game:", err);
        if (!cancelled) game.store.set({ liveMissing: true });
      });
    const id = setInterval(() => {
      if (!live) return;
      const ui = game.store.get();
      // The engine runs a little ahead of the clock (the clock waits for it, NavMap.frame): half a
      // second of the current warp, so high warp is limited only by what the engine sustains.
      const lead = ui.paused ? 1 : Math.max(2, (WARP_LEVELS[ui.warpIndex]! / DAY) * 0.5);
      live.advanceTo(dayOfT(game.clock.t) + Math.min(lead, DAYS_PER_YEAR));
      if (!ui.replayOpen) live.refresh();
    }, 100);
    return () => {
      cancelled = true;
      clearInterval(id);
      live?.dispose();
      game.live = null;
    };
  }, [game]);
}

/** Close the replay: the history shown returns to today. */
export function closeReplay(game: Game): void {
  const rp = game.replay;
  if (rp) {
    rp.playing = false;
    rp.seek(rp.days);
  }
  game.store.set({ replayOpen: false, replayView: null });
}

/** Pause the clock when the autopilot reports an arrival, so high warp does not race past it. */
function useArrivalPause(game: Game): void {
  const seen = useRef(game.ship.eventCount);
  useEffect(() => {
    const id = setInterval(() => {
      const { events, eventCount } = game.ship;
      if (eventCount === seen.current) return;
      const fresh = events.slice(-Math.min(eventCount - seen.current, events.length));
      seen.current = eventCount;
      const s = game.store.get();
      if (fresh.some((e) => e.kind !== "info"))
        game.store.set({ paused: true, warpIndex: Math.min(s.warpIndex, 3) });
      // A voyage reached a refuelling stop: open the navigation computer on the next leg.
      if (fresh.some((e) => e.text.startsWith("Refuelled for the next leg")))
        game.store.set({ navOpen: true });
      game.store.set({ shipVersion: game.store.get().shipVersion + 1 });
    }, 100);
    return () => clearInterval(id);
  }, [game]);
}

/**
 * Keeps game.reach current while something shows it (the reach map, the navigation computer or a
 * habitat panel): recomputed in the nav worker every game day (the windows move with the orbits), and
 * when the ship docks or leaves, its propellant changes or the ports' welcome changes.
 */
function useReach(game: Game, nav: NavClient | null): void {
  const last = useRef("");
  useEffect(() => {
    if (!nav) return;
    let busy = false;
    const id = setInterval(() => {
      const ui = game.store.get();
      if (busy || !(ui.mapMode === "reach" || ui.navOpen || ui.selected !== null)) return;
      const { ship } = game;
      const st = game.live?.state ?? null;
      // Windows move with the orbits: a fresh estimate every game day, docked or in flight.
      const where = `${ship.dockedAt ?? "flight"}:${Math.floor(game.clock.t / DAY)}`;
      const sp = ship.spec;
      const key = `${where}|${sp.dryMass}:${sp.propellantCapacity}:${sp.sail.area}:${sp.ion.thrust}:${sp.ion.isp}|${Math.round(ship.propellant / 1000)}|${st ? `${st.repVersion}:${st.flag}:${Math.floor(st.day / 365)}` : "-"}`;
      if (key === last.current) return;
      last.current = key;
      const n = game.world.habitats.length;
      const ports = new Uint8Array(n);
      for (let i = 0; i < n; i++) {
        if (st && !welcomeIn(st, i)) continue;
        ports[i] = !st || st.owner[i]! >= 0 ? 2 : 1;
      }
      busy = true;
      nav
        .request<"reach">({
          type: "reach",
          req: {
            spec: ship.spec,
            elements: game.world.habitats.map((h) => h.elements),
            origin: ship.dockedAt ?? orbitOfState(ship.state.r, ship.state.v),
            propellant: ship.propellant,
            ports,
            t: game.clock.t,
            originLongitude: Math.atan2(ship.state.r[1], ship.state.r[0]),
          },
        })
        .then((r) => {
          game.reach = r.reach;
          game.store.set({ reachVersion: game.store.get().reachVersion + 1 });
        })
        .catch(() => (last.current = ""))
        .finally(() => (busy = false));
    }, 300);
    return () => clearInterval(id);
  }, [game, nav]);
}

/** The ship's company lives with the clock. */
function useCrew(game: Game): void {
  useEffect(() => {
    const id = setInterval(() => {
      crewTick(game);
      game.contacts.update(game);
    }, 100);
    return () => clearInterval(id);
  }, [game]);
}

/** Re-render a component at a fixed rate (for values driven by the simulation clock). */
export function useTicker(hz: number): number {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setTick((t) => t + 1), 1000 / hz);
    return () => clearInterval(id);
  }, [hz]);
  return tick;
}
