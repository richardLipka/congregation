import { HABITAT_TYPES, type HabitatType } from "../sim/habitat";
import type { MapMode } from "../render/societyColors";

/** Time-warp levels in simulated seconds per real second. */
export const WARP_LEVELS = [1, 60, 3600, 86_400, 604_800, 2_592_000, 31_557_600] as const;
export const WARP_LABELS = ["1×", "1 min/s", "1 h/s", "1 d/s", "1 wk/s", "30 d/s", "1 yr/s"] as const;

/** Ship stations opened from the station bar. */
export type Station = "crew" | "contacts" | "decks" | "refit" | "port";

export interface UiState {
  warpIndex: number;
  paused: boolean;
  selected: number | null;
  /** Merchant ship (fleet id) shown in the ship info panel. */
  selectedShip: number | null;
  /** Second habitat for the distance / light-delay ruler. */
  rulerTarget: number | null;
  hovered: number | null;
  follow: boolean;
  /** Camera follows the player's ship. */
  followShip: boolean;
  /** Bumped when the ship's plan/target/dock state changes so React re-renders. */
  shipVersion: number;
  /** Bumped when a new reach estimate (game.reach) arrives. */
  reachVersion: number;
  visibleTypes: Record<HabitatType, boolean>;
  showOrbits: boolean;
  /** Navigation computer panel open. */
  navOpen: boolean;
  /** The ship station open beside the map (one at a time; the navigation computer is the helm). */
  station: Station | null;
  /** Flight plan panel shown. */
  planOpen: boolean;
  /** What habitat markers are coloured by. */
  mapMode: MapMode;
  /** Chronicle (polities, wars, history) panel open. */
  chronicleOpen: boolean;
  /** The book of the Occupation (dynasties and charts, up to today). */
  bookOpen: boolean;
  /** Show sunjammer traffic on the map. */
  showTraffic: boolean;
  /** Year shown on the political map from the timeline (null = the present). */
  historyView: number | null;
  /** Replay of the recorded history (history engine) open: the map shows the replay day. */
  replayOpen: boolean;
  /** Polity whose view the replay map shows (what it believed), or null for the truth. */
  replayView: number | null;
  /** The replay map marks habitats with an outbreak of plague. */
  replayPlague: boolean;
  /** Colour the replay map by faith. */
  replayFaith: boolean;
  /** Bumped when the live history changes (its status or its view of today). */
  liveVersion: number;
  /** No recorded history ships for this world (no live history, no replay). */
  liveMissing: boolean;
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
    selectedShip: null,
    rulerTarget: null,
    hovered: null,
    follow: false,
    followShip: false,
    shipVersion: 0,
    reachVersion: 0,
    visibleTypes: Object.fromEntries(HABITAT_TYPES.map((t) => [t, true])) as Record<HabitatType, boolean>,
    showOrbits: true,
    navOpen: false,
    station: null,
    planOpen: true,
    mapMode: "type",
    chronicleOpen: false,
    bookOpen: false,
    showTraffic: true,
    historyView: null,
    replayOpen: false,
    replayView: null,
    replayPlague: false,
    replayFaith: false,
    liveVersion: 0,
    liveMissing: false,
    fps: 0,
  });
}

/** Simulation clock: mutated every frame, deliberately outside React state. */
export interface Clock {
  t: number;
}
