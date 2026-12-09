import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { NavMap } from "../render/NavMap";
import type { Game } from "../game";
import { TopBar } from "./TopBar";
import { SidePanel } from "./SidePanel";
import { HabitatPanel } from "./HabitatPanel";
import { FlightPlanPanel } from "./FlightPlanPanel";
import { NavComputer } from "./NavComputer";
import { NavClient } from "../nav/navClient";
import { ChroniclePanel, HistoryOverlay } from "./SocietyViews";
import type { MapMode } from "../render/societyColors";
import { ShipInfoPanel } from "./FleetViews";
import { historyPath, launchFleet, restoreHistory, type WorldHistory } from "../sim/society/history";
import { bump } from "./shipActions";
import { WARP_LEVELS } from "./store";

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
  useHistory(game);

  useEffect(() => {
    const m = new NavMap(host.current!, game.world, game.eph, game.store, game.clock, game.ship, () => ({
      society: game.society,
      fleet: game.fleet,
      reputation: game.reputation,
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
      } else if (e.key === "h") {
        game.store.set({ chronicleOpen: !s.chronicleOpen });
      } else if (e.key === "m") {
        const modes: MapMode[] = ["type", "polity", "prosperity", "standing", "plague"];
        game.store.set({ mapMode: modes[(modes.indexOf(s.mapMode) + 1) % modes.length]! });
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
      <SidePanel
        game={game}
        ui={ui}
        onFocus={(id) => map?.focusOn(id)}
        onFollowShip={() => map?.focusShip()}
      />
      {ui.selected !== null && <HabitatPanel game={game} ui={ui} onFocus={(id) => map?.focusOn(id)} />}
      {ui.selected === null && ui.selectedShip !== null && (
        <ShipInfoPanel game={game} ui={ui} onFocus={(id) => map?.focusOn(id)} />
      )}
      <FlightPlanPanel game={game} ui={ui} onNav={() => toggleNav(game)} />
      {ui.chronicleOpen && (
        <ChroniclePanel
          game={game}
          ui={ui}
          onFocus={(id) => map?.focusOn(id)}
          onClose={() => game.store.set({ chronicleOpen: false })}
        />
      )}
      <HistoryOverlay game={game} ui={ui} />
      {ui.navOpen && nav && (
        <NavComputer game={game} ui={ui} nav={nav} onClose={() => game.store.set({ navOpen: false })} />
      )}
      <div className="help">
        Drag: rotate · Right-drag: pan · Wheel: zoom · Click: select · Double-click / F: follow · Shift+click:
        measure distance · Space: pause · , . : warp · T: target · N: nav computer · G: ship · H: chronicle ·
        M: map colours · O: orbits · Home: overview · Esc: clear
      </div>
    </div>
  );
}

/**
 * Load the stored history of this world (public/worlds, made by npm run pregen). Without one, run the
 * history of the Occupation here in slices so the page stays responsive, reporting progress.
 */
function useHistory(game: Game): void {
  useEffect(() => {
    let cancelled = false;
    const channel = new MessageChannel();
    const { seed } = game.world.config;
    const count = game.world.habitats.length;

    const simulate = () => {
      if (cancelled) return;
      const soc = game.society;
      const H = soc.config.historyYears;
      game.store.set({ historySource: "simulated" });
      // MessageChannel yields without the timer throttling browsers apply to hidden tabs.
      const slice = () => {
        if (cancelled) return;
        const t0 = performance.now();
        const budget = document.hidden ? 250 : 40;
        while (soc.year < H && performance.now() - t0 < budget) soc.step();
        if (soc.year < H) {
          game.store.set({ historyYear: soc.year });
          channel.port2.postMessage(null);
        } else {
          soc.applyNames();
          game.fleet = launchFleet(soc, game.eph, seed);
          game.store.set({ historyYear: soc.year });
        }
      };
      channel.port1.onmessage = slice;
      slice();
    };

    fetch(`${import.meta.env.BASE_URL}${historyPath(seed, count)}`)
      .then((r) => (r.ok && r.headers.get("content-type")?.includes("json") ? r.json() : null))
      .then((h: WorldHistory | null) => {
        if (cancelled) return;
        if (!h) return simulate();
        const { society, fleet } = restoreHistory(game.world, game.eph, h);
        society.applyNames();
        game.society = society;
        game.fleet = fleet;
        game.store.set({ historySource: "stored", historyYear: society.year });
      })
      .catch((err: unknown) => {
        console.warn("Stored history unavailable, simulating:", err);
        simulate();
      });
    return () => {
      cancelled = true;
      channel.port1.close();
    };
  }, [game]);
}

/** Opening the navigation computer pauses time so the transfer windows stay valid while you choose. */
function toggleNav(game: Game): void {
  const open = !game.store.get().navOpen;
  game.store.set(open ? { navOpen: true, paused: true } : { navOpen: false });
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
      game.store.set({ shipVersion: game.store.get().shipVersion + 1 });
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
