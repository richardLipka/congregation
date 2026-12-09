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
  /** The parts it was built from, when it comes from a design (the refit yard edits these). */
  design?: ShipDesign;
  /** Mass without propellant, including sail and payload (kg). */
  dryMass: number;
  propellantCapacity: number;
  ion: IonEngineSpec;
  sail: SailSpec;
}

/**
 * What a sunjammer is built from. Its dry mass follows from the parts: a sail weighs its areal density
 * times its area (film and rigging), the power plant that feeds the ion drive weighs its electrical
 * load divided by its specific power, and tanks weigh a share of the propellant they hold. So a bigger
 * sail or a stronger drive also makes the ship heavier, which is what limits them.
 */
export interface ShipDesign {
  name: string;
  /** Hull, crew, holds and cargo (kg). */
  hullMass: number;
  /** Sail area (m²), areal density (kg/m²) and efficiency (share of the ideal 2·P·A force). */
  sailArea: number;
  sailDensity: number;
  sailEfficiency: number;
  /** Propellant capacity (kg). */
  propellantCapacity: number;
  /** Ion drive: thrust (N), specific impulse (s), electrical-to-jet efficiency. */
  ionThrust: number;
  isp: number;
  ionEfficiency: number;
  /** Power plant (arrays and power processing): electrical power per kilogram (W/kg). */
  specificPower: number;
}

/** Tank mass per kilogram of propellant capacity. */
export const TANK_FRACTION = 0.05;

export interface MassBreakdown {
  hull: number;
  sail: number;
  power: number;
  tanks: number;
  dry: number;
}

export function massBreakdown(d: ShipDesign): MassBreakdown {
  const sail = d.sailArea * d.sailDensity;
  const ve = d.isp * G0;
  const power = (d.ionThrust * ve) / (2 * d.ionEfficiency) / d.specificPower;
  const tanks = TANK_FRACTION * d.propellantCapacity;
  return { hull: d.hullMass, sail, power, tanks, dry: d.hullMass + sail + power + tanks };
}

/** The flight characteristics of a design. */
export function specOf(d: ShipDesign): ShipSpec {
  return {
    name: d.name,
    dryMass: massBreakdown(d).dry,
    propellantCapacity: d.propellantCapacity,
    ion: { thrust: d.ionThrust, isp: d.isp, efficiency: d.ionEfficiency },
    sail: { area: d.sailArea, efficiency: d.sailEfficiency },
    design: d,
  };
}

const STARTER_PARTS = {
  sailArea: 1.2e8,
  sailDensity: 0.001,
  sailEfficiency: 0.85,
  propellantCapacity: 2.0e5,
  ionThrust: 2000,
  isp: 3500,
  ionEfficiency: 0.7,
  specificPower: 1000,
};

/**
 * Starter sunjammer: 400 t dry (a 120 km² sail of 1 g/m² is 120 t, the 49 MW power plant 49 t, tanks
 * 10 t), 200 t propellant, 2 kN ion drive at 3,500 s. Gives ~3.3 mm/s² from the ion drive, ~1.5 mm/s²
 * characteristic sail acceleration and ~14 km/s of ion Δv.
 */
export const STARTER_DESIGN: ShipDesign = {
  name: "Kestrel Wake",
  ...STARTER_PARTS,
  hullMass: 4.0e5 - massBreakdown({ name: "", hullMass: 0, ...STARTER_PARTS }).dry,
};

export const STARTER_SHIP: ShipSpec = specOf(STARTER_DESIGN);

/** Ready-made designs for the refit yard. */
export const SHIP_PRESETS: { label: string; note: string; design: ShipDesign }[] = [
  { label: "Starter sunjammer", note: "balanced: sail and ion drive about equal", design: STARTER_DESIGN },
  {
    label: "Gossamer clipper",
    note: "a vast light sail and a small drive: slow to brake, almost no propellant",
    design: {
      ...STARTER_DESIGN,
      name: "Gossamer",
      hullMass: 1.5e5,
      sailArea: 4.0e8,
      sailDensity: 0.0006,
      propellantCapacity: 8.0e4,
      ionThrust: 800,
      isp: 4000,
    },
  },
  {
    label: "Bulk hauler",
    note: "heavy holds: needs a big sail and a big tank to move at all",
    design: {
      ...STARTER_DESIGN,
      name: "Long Haul",
      hullMass: 1.2e6,
      sailArea: 2.5e8,
      propellantCapacity: 5.0e5,
      ionThrust: 6000,
      isp: 3000,
    },
  },
  {
    label: "Courier",
    note: "small sail, strong high-Isp drive and a light hull: fast ion transfers",
    design: {
      ...STARTER_DESIGN,
      name: "Swift Errand",
      hullMass: 1.2e5,
      sailArea: 4.0e7,
      propellantCapacity: 2.5e5,
      ionThrust: 4000,
      isp: 5000,
      specificPower: 1500,
    },
  },
];

/**
 * Characteristic sail acceleration (1 AU, sail facing the Sun) of a design whose sail area is changed:
 * a_c(A) = 2ηP₁·A / (m₀ + σ·A), m₀ being everything but the sail. It rises with area but saturates at
 * 2ηP₁/σ, the sail film's own limit, once the sail outweighs the rest of the ship.
 */
export function sailCurve(d: ShipDesign, area: number, propellant: number): number {
  const rest = massBreakdown(d).dry - d.sailArea * d.sailDensity + propellant;
  return (2 * d.sailEfficiency * solarPressure(AU) * area) / (rest + d.sailDensity * area);
}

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
