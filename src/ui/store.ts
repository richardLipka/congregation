import { HABITAT_TYPES, type HabitatType } from "../sim/habitat";

/** Time-warp levels in simulated seconds per real second. */
export const WARP_LEVELS = [1, 60, 3600, 86_400, 604_800, 2_592_000, 31_557_600] as const;
export const WARP_LABELS = ["1×", "1 min/s", "1 h/s", "1 d/s", "1 wk/s", "30 d/s", "1 yr/s"] as const;

export interface UiState {
  warpIndex: number;
  paused: boolean;
  selected: number | null;
  /** Second habitat for the distance / light-delay ruler. */
  rulerTarget: number | null;
  hovered: number | null;
  follow: boolean;
  /** Camera follows the player's ship. */
  followShip: boolean;
  /** Bumped when the ship's plan/target/dock state changes so React re-renders. */
  shipVersion: number;
  visibleTypes: Record<HabitatType, boolean>;
  showOrbits: boolean;
  /** Navigation computer panel open. */
  navOpen: boolean;
  fps: number;
}

type Listener = () => void;

/** Minimal observable store; React subscribes via useSyncExternalStore, the renderer reads get() per frame. */
export class Store<T extends object> {
  private listeners = new Set<Listener>();
  constructor(private state: T) {}
  get = (): T => this.state;
  set = (patch: Partial<T>): void => {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((l) => l());
  };
  subscribe = (l: Listener): (() => void) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };
}

export function createUiStore(): Store<UiState> {
  return new Store<UiState>({
    warpIndex: 3,
    paused: false,
    selected: null,
    rulerTarget: null,
    hovered: null,
    follow: false,
    followShip: false,
    shipVersion: 0,
    visibleTypes: Object.fromEntries(HABITAT_TYPES.map((t) => [t, true])) as Record<HabitatType, boolean>,
    showOrbits: true,
    navOpen: false,
    fps: 0,
  });
}

/** Simulation clock: mutated every frame, deliberately outside React state. */
export interface Clock {
  t: number;
}
