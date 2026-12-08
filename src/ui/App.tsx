import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { NavMap } from "../render/NavMap";
import type { Game } from "../game";
import { TopBar } from "./TopBar";
import { SidePanel } from "./SidePanel";
import { HabitatPanel } from "./HabitatPanel";
import { FlightPlanPanel } from "./FlightPlanPanel";
import { bump } from "./shipActions";
import { WARP_LEVELS } from "./store";

export function App({ game }: { game: Game }) {
  const host = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<NavMap | null>(null);
  const ui = useSyncExternalStore(game.store.subscribe, game.store.get);

  useEffect(() => {
    const m = new NavMap(host.current!, game.world, game.eph, game.store, game.clock, game.ship);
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
        game.store.set({ selected: null, rulerTarget: null, follow: false });
      } else if (e.key === "Home") {
        map?.overview();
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
      <FlightPlanPanel game={game} ui={ui} />
      <div className="help">
        Drag: rotate · Right-drag: pan · Wheel: zoom · Click: select · Double-click / F: follow · Shift+click:
        measure distance · Space: pause · , . : warp · O: orbits · Home: overview · Esc: clear
      </div>
    </div>
  );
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
