import { AU, DAY } from "../constants";
import { checkLayout, type DeckCheck } from "./deck";
import {
  MAX_CREW,
  ROLES,
  comfortOf,
  crewNeeded,
  fittingTotals,
  gunnery,
  lifeSupport,
  type ComfortRatings,
  type FittingTotals,
  type GunRatings,
  type HoldKind,
  type LifeRatings,
  type Role,
} from "./parts";
import {
  characteristicAcceleration,
  deltaVRemaining,
  ionPower,
  massBreakdown,
  solarPressure,
  specOf,
  type MassBreakdown,
  type ShipDesign,
} from "./spec";

/** Goods are reckoned at this density when a hold's laden mass is estimated (kg/m³). */
export const NOMINAL_CARGO_DENSITY = 400;

export interface ShipRatings {
  mass: MassBreakdown;
  totals: FittingTotals;
  /** Full: dry and a full tank (kg; the crew's few tonnes are left out); laden adds full holds. */
  full: number;
  laden: number;
  flight: {
    /** Characteristic sail acceleration, full and laden (m/s²). */
    sail: number;
    sailLaden: number;
    /** Ion acceleration and Δv, full (m/s², m/s). */
    ion: number;
    deltaV: number;
  };
  crew: { needed: Record<Role, number>; total: number; berths: number; over: boolean };
  life: LifeRatings;
  comfort: ComfortRatings;
  cargo: { volume: number; byKind: Record<HoldKind, number>; mass: number };
  power: {
    /** Drive plant at 1 AU (W), reactors (W), hotel load (W). */
    plant: number;
    reactor: number;
    load: number;
  };
  heat: {
    /** Radiators' capacity (W), and waste heat cruising at full thrust and in a fight (W). */
    shed: number;
    cruise: number;
    combat: number;
    /** Spare capacity at full thrust (negative: the drive must throttle) and in a fight. */
    cruiseMargin: number;
    combatMargin: number;
    radiatorArea: number;
  };
  guns: GunRatings;
  /** Price of the fittings in quoins and ship parts. */
  cost: number;
  parts: number;
  /** The deck plan's check (null for a design without one). */
  deck: DeckCheck | null;
  /** Problems that keep the design from sailing. */
  faults: string[];
}

/**
 * Everything a captain compares between designs (docs/ship-systems-design.md §2): flight, crew, life
 * support, comfort, cargo, power, heat and guns. In a fight the drive is idle, so its plant feeds the
 * guns and its waste heat is spared for them; reactors run at full output.
 */
export function rate(d: ShipDesign): ShipRatings {
  const mass = massBreakdown(d);
  const totals = fittingTotals(d.fittings ?? {});
  const spec = specOf(d);
  const plant = ionPower(spec.ion);
  const needed = crewNeeded(totals, d.sailArea, plant);
  const crew = ROLES.reduce((n, r) => n + needed[r], 0);
  const full = mass.dry + d.propellantCapacity;
  const volume = Object.values(totals.hold).reduce((a, b) => a + b, 0);
  const cargoMass = volume * NOMINAL_CARGO_DENSITY;
  const laden = full + cargoMass;
  const driveWaste = plant * (1 - d.ionEfficiency);
  const cruise = driveWaste + totals.load;
  const combat = totals.load + totals.reactorHeat;
  const guns = gunnery(totals, totals.shed - combat, plant + totals.reactor - totals.load);
  const life = lifeSupport(totals, crew);
  const faults: string[] = [];
  if (!d.fittings?.bridge) faults.push("no bridge");
  if (crew > MAX_CREW) faults.push(`needs ${crew} crew, more than ${MAX_CREW}`);
  if (totals.berths < crew) faults.push(`berths for ${totals.berths} of ${crew} crew`);
  if (totals.shed < totals.load) faults.push("radiators cannot shed even the hotel load");
  if (life.days < 30) faults.push(`stores last only ${Math.floor(life.days)} days`);
  if (mass.hull < 0) faults.push("negative plating");
  const deck = d.deck ? checkLayout(d.deck, d.fittings ?? {}) : null;
  if (deck) {
    const unplaced = Object.values(deck.unplaced).reduce((a, b) => a + b, 0);
    if (unplaced) faults.push(`${unplaced} room${unplaced > 1 ? "s" : ""} not on the deck plan`);
    if (deck.cutOff.length)
      faults.push(`${deck.cutOff.length} room${deck.cutOff.length > 1 ? "s" : ""} cut off from the bridge`);
  }
  return {
    mass,
    totals,
    full,
    laden,
    flight: {
      sail: characteristicAcceleration(spec, full),
      sailLaden: characteristicAcceleration(spec, laden),
      ion: spec.ion.thrust / full,
      deltaV: deltaVRemaining(spec, full),
    },
    crew: { needed, total: crew, berths: totals.berths, over: crew > MAX_CREW },
    life,
    comfort: comfortOf(totals, crew),
    cargo: { volume, byKind: totals.hold, mass: cargoMass },
    power: { plant, reactor: totals.reactor, load: totals.load },
    heat: {
      shed: totals.shed,
      cruise,
      combat,
      cruiseMargin: totals.shed - cruise,
      combatMargin: totals.shed - combat,
      radiatorArea: totals.radiatorArea,
    },
    guns,
    cost: totals.cost,
    parts: totals.parts,
    deck,
    faults,
  };
}

/** Sail Δv a month at 1 AU (m/s), the figure the refit yard shows. */
export const sailMonth = (a: number): number => a * 30 * DAY;
export const SAIL_PRESSURE_1AU = solarPressure(AU);
