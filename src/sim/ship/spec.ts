import { AU, C, G0, SUN_LUMINOSITY } from "../constants";

/** Within this distance of a habitat the ship may dock by matching velocity (paid in propellant). */
export const DOCK_RANGE = 1e8;

export interface IonEngineSpec {
  /** Maximum thrust (N). */
  thrust: number;
  /** Specific impulse (s). */
  isp: number;
  /** Electrical-to-jet efficiency η (jet power = F·vₑ / 2η is the electrical load). */
  efficiency: number;
}

export interface SailSpec {
  /** Sail area (m²). */
  area: number;
  /** Fraction of the ideal 2·P·A force actually produced (reflectivity, billowing, wrinkles). */
  efficiency: number;
}

export interface ShipSpec {
  name: string;
  /** Mass without propellant, including sail and payload (kg). */
  dryMass: number;
  propellantCapacity: number;
  ion: IonEngineSpec;
  sail: SailSpec;
}

/**
 * Starter sunjammer: 400 t dry, 200 t propellant, 2 kN ion drive at 3,500 s, 120 km² sail.
 * Gives ~3.3 mm/s² from the ion drive, ~1.5 mm/s² characteristic sail acceleration and ~14 km/s of ion Δv.
 */
export const STARTER_SHIP: ShipSpec = {
  name: "Kestrel Wake",
  dryMass: 4.0e5,
  propellantCapacity: 2.0e5,
  ion: { thrust: 2000, isp: 3500, efficiency: 0.7 },
  sail: { area: 1.2e8, efficiency: 0.85 },
};

export const exhaustVelocity = (ion: IonEngineSpec): number => ion.isp * G0;
export const massFlow = (ion: IonEngineSpec): number => ion.thrust / exhaustVelocity(ion);
/** Electrical power needed at full thrust (W). */
export const ionPower = (ion: IonEngineSpec): number =>
  (ion.thrust * exhaustVelocity(ion)) / (2 * ion.efficiency);

/** Solar radiation pressure on an absorbing surface at distance r (N/m²). */
export const solarPressure = (r: number): number => SUN_LUMINOSITY / (4 * Math.PI * r * r * C);

/** Sail acceleration facing the sun at distance r for total mass m (m/s²). */
export const sailAcceleration = (sail: SailSpec, mass: number, r: number): number =>
  (2 * sail.efficiency * solarPressure(r) * sail.area) / mass;

/** Characteristic acceleration a_c: sail facing the sun at 1 AU. */
export const characteristicAcceleration = (spec: ShipSpec, mass: number): number =>
  sailAcceleration(spec.sail, mass, AU);

/** Ion Δv remaining with the propellant on board (Tsiolkovsky). */
export const deltaVRemaining = (spec: ShipSpec, mass: number): number =>
  exhaustVelocity(spec.ion) * Math.log(mass / spec.dryMass);

/** Propellant needed for a Δv starting at total mass m. */
export const propellantFor = (spec: ShipSpec, mass: number, dv: number): number =>
  mass * (1 - Math.exp(-dv / exhaustVelocity(spec.ion)));
