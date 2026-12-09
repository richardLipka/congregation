import { G, G0, TWO_PI } from "./constants";
import type { OrbitalElements } from "./kepler";
import type { Rng } from "./rng";

export const HABITAT_TYPES = ["cylinder", "rock", "swallower", "bauble"] as const;
export type HabitatType = (typeof HABITAT_TYPES)[number];

export const HABITAT_TYPE_LABEL: Record<HabitatType, string> = {
  cylinder: "Spun cylinder",
  rock: "Hollow rock",
  swallower: "Swallower sphere",
  bauble: "Bauble",
};

/** Orbit class of a lane. Exotic lanes sit outside the thin main disc (design-spec §2). */
export type LaneClass = "disc" | "inclined" | "retrograde" | "eccentric";

export interface Lane {
  id: number;
  cls: LaneClass;
  elements: Omit<OrbitalElements, "m0">;
  /** Ids of habitats sharing this orbit, spread in phase so they never meet. */
  habitats: number[];
}

/** Physical description; which fields are set depends on the type. */
export interface HabitatPhysics {
  /** Characteristic radius in metres (sphere/rock radius, cylinder radius, bauble field radius). */
  radius: number;
  /** Cylinder length (m). */
  length?: number;
  /** Total mass (kg); for swallowers this is dominated by the black hole. */
  mass: number;
  /** Gravity at the main living surface in m/s². */
  surfaceGravity: number;
  /** Spin period (s) for spun habitats. */
  spinPeriod?: number;
  /** Black hole mass and Schwarzschild radius for swallower spheres. */
  holeMass?: number;
  holeRadius?: number;
}

export interface Habitat {
  id: number;
  name: string;
  type: HabitatType;
  laneId: number;
  elements: OrbitalElements;
  physics: HabitatPhysics;
  /** Population the habitat can hold once fully restored (area × density); the society sim sets the actual population. */
  capacity: number;
}

const ROCK_DENSITY = 2500;
const STEEL_DENSITY = 7900;

/** Spin rate needed for gravity g at radius r: ω = √(g/r). */
export function spinPeriodFor(g: number, r: number): number {
  return TWO_PI / Math.sqrt(g / r);
}

/** Black-hole mass that gives surface gravity g on a sphere of radius R: M = gR²/G (design-spec §3.3). */
export function swallowerHoleMass(g: number, R: number): number {
  return (g * R * R) / G;
}

export function schwarzschildRadius(mass: number): number {
  const c = 299_792_458;
  return (2 * G * mass) / (c * c);
}

export function generatePhysics(type: HabitatType, rng: Rng): HabitatPhysics {
  switch (type) {
    case "swallower": {
      const R = rng.logRange(500, 20_000);
      const g = rng.range(0.5, 1.0) * G0;
      const holeMass = swallowerHoleMass(g, R);
      const shellMass = 4 * Math.PI * R * R * 100 * ROCK_DENSITY;
      return {
        radius: R,
        mass: holeMass + shellMass,
        surfaceGravity: g,
        holeMass,
        holeRadius: schwarzschildRadius(holeMass),
      };
    }
    case "cylinder": {
      const r = rng.logRange(250, 4_000);
      const length = r * rng.range(2, 10);
      const g = rng.range(0.3, 1.0) * G0;
      const shellMass = TWO_PI * r * length * 5 * STEEL_DENSITY;
      return { radius: r, length, mass: shellMass, surfaceGravity: g, spinPeriod: spinPeriodFor(g, r) };
    }
    case "rock": {
      const R = rng.logRange(300, 5_000);
      const living = 0.8 * R;
      const g = rng.range(0.1, 0.4) * G0;
      const hollowFraction = rng.range(0.3, 0.7);
      const mass = (4 / 3) * Math.PI * R ** 3 * ROCK_DENSITY * (1 - hollowFraction);
      return { radius: R, mass, surfaceGravity: g, spinPeriod: spinPeriodFor(g, living) };
    }
    case "bauble": {
      const R = rng.logRange(100, 3_000);
      return { radius: R, mass: (4 / 3) * Math.PI * R ** 3 * ROCK_DENSITY * 0.5, surfaceGravity: 0 };
    }
  }
}

export function generateCapacity(type: HabitatType, physics: HabitatPhysics, rng: Rng): number {
  if (type === "bauble") return 0;
  const area =
    type === "cylinder"
      ? TWO_PI * physics.radius * (physics.length ?? physics.radius)
      : 4 * Math.PI * physics.radius ** 2;
  // Between sparse (100/km²) and crowded (20,000/km²).
  return Math.round((area / 1e6) * rng.logRange(100, 20_000));
}
