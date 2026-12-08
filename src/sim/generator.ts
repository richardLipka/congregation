import { AU, DEG, LIGHT_HOUR, TWO_PI } from "./constants";
import {
  generatePhysics,
  generatePopulation,
  type Habitat,
  type HabitatType,
  type Lane,
  type LaneClass,
} from "./habitat";
import { NameGenerator } from "./names";
import { Rng } from "./rng";

export interface WorldConfig {
  seed: number;
  habitatCount: number;
  /** Periapsis of the innermost lane (m). */
  inner: number;
  /** Maximum apoapsis of any orbit (m). Two habitats can then never be more than 2× this apart. */
  maxApoapsis: number;
  /** Minimum radial clearance between neighbouring lanes (m). */
  laneGap: number;
  /** Fraction of lanes outside the main disc (inclined, retrograde, eccentric). */
  exoticLaneFraction: number;
}

export const DEFAULT_WORLD_CONFIG: WorldConfig = {
  seed: 13,
  habitatCount: 5000,
  inner: 0.4 * AU,
  // 1 light hour between the two farthest habitats ⇒ every apoapsis ≤ half a light hour (≈3.6 AU).
  maxApoapsis: Math.min(3.6 * AU, LIGHT_HOUR / 2),
  laneGap: 5e7,
  exoticLaneFraction: 0.04,
};

export interface World {
  config: WorldConfig;
  lanes: Lane[];
  habitats: Habitat[];
}

const DISC_TYPES: Record<HabitatType, number> = { cylinder: 35, rock: 30, swallower: 25, bauble: 10 };
const EXOTIC_TYPES: Record<HabitatType, number> = { cylinder: 15, rock: 25, swallower: 15, bauble: 45 };
const MAX_LANE_SIZE = 12;
const MAX_ECCENTRIC_LANES = 3;

/**
 * Generates the Congregation.
 *
 * Habitats live on *lanes*: shared orbits with several habitats spread in phase. Lanes are nested
 * radially so that the apoapsis of one lane plus a clearance is below the periapsis of the next.
 * Because |r₁ − r₂| ≥ |r₂| − |r₁|, this guarantees a minimum separation between any two lanes
 * whatever their inclinations, so habitats never have close encounters and can be propagated as
 * independent two-body orbits forever (design-spec §2.1).
 */
export function generateWorld(partial: Partial<WorldConfig> = {}): World {
  const config: WorldConfig = { ...DEFAULT_WORLD_CONFIG, ...partial };
  const rng = new Rng(config.seed);
  const names = new NameGenerator(new Rng(config.seed ^ 0x5a5a5a5a));

  // 1. Lane sizes.
  const sizes: number[] = [];
  let total = 0;
  while (total < config.habitatCount) {
    let n = 1;
    while (n < MAX_LANE_SIZE && rng.next() < 0.7) n++;
    n = Math.min(n, config.habitatCount - total);
    sizes.push(n);
    total += n;
  }
  const laneCount = sizes.length;

  // 2. Lane classes and raw shapes.
  let eccentricLanes = 0;
  const classes: LaneClass[] = sizes.map(() => {
    if (rng.next() >= config.exoticLaneFraction) return "disc";
    const r = rng.next();
    if (r < 0.1 && eccentricLanes < MAX_ECCENTRIC_LANES) {
      eccentricLanes++;
      return "eccentric";
    }
    return r < 0.65 ? "inclined" : "retrograde";
  });
  const rawE = classes.map((cls) =>
    cls === "eccentric" ? rng.range(0.03, 0.06) : cls === "disc" ? rng.range(0, 0.01) : rng.range(0, 0.02),
  );
  const spacingWeight = classes.map(() => rng.range(0.5, 1.5));

  // 3. Radial packing.
  const span = config.maxApoapsis - config.inner;
  const gap = Math.min(config.laneGap, (span * 0.5) / laneCount);
  let halfWidth = rawE.map((e, k) => e * (config.inner + ((k + 0.5) / laneCount) * span));
  const bandTotal = halfWidth.reduce((s, h) => s + 2 * h, 0);
  const bandBudget = (span - laneCount * gap) * 0.7;
  if (bandTotal > bandBudget) {
    const scale = bandBudget / bandTotal;
    halfWidth = halfWidth.map((h) => h * scale);
  }
  const used = halfWidth.reduce((s, h) => s + 2 * h, 0) + laneCount * gap;
  const extraTotal = (span - used) * (1 - 1e-9);
  const weightSum = spacingWeight.reduce((s, w) => s + w, 0);

  const lanes: Lane[] = [];
  const habitats: Habitat[] = [];
  let r = config.inner;
  for (let k = 0; k < laneCount; k++) {
    const h = halfWidth[k]!;
    const a = r + h;
    const e = h / a;
    r = a + h + gap + (extraTotal * spacingWeight[k]!) / weightSum;

    const cls = classes[k]!;
    let inc: number;
    if (cls === "inclined") inc = rng.range(8, 45) * DEG;
    else if (cls === "retrograde") inc = rng.range(150, 178) * DEG;
    else if (cls === "eccentric") inc = rng.range(0, 12) * DEG;
    else inc = Math.min(Math.abs(rng.normal()) * 1.0, 4) * DEG;

    const lane: Lane = {
      id: k,
      cls,
      elements: { a, e, i: inc, raan: rng.range(0, TWO_PI), argp: rng.range(0, TWO_PI) },
      habitats: [],
    };

    // 4. Habitats spread in phase along the lane.
    const n = sizes[k]!;
    const spacing = TWO_PI / n;
    const laneM0 = rng.range(0, TWO_PI);
    const typeWeights = cls === "disc" ? DISC_TYPES : EXOTIC_TYPES;
    for (let j = 0; j < n; j++) {
      const jitter = n > 1 ? rng.range(-0.15, 0.15) * spacing : 0;
      const type = rng.weighted(typeWeights);
      const physics = generatePhysics(type, rng);
      const habitat: Habitat = {
        id: habitats.length,
        name: names.next(),
        type,
        laneId: k,
        elements: { ...lane.elements, m0: (laneM0 + j * spacing + jitter) % TWO_PI },
        physics,
        population: generatePopulation(type, physics, rng),
      };
      lane.habitats.push(habitat.id);
      habitats.push(habitat);
    }
    lanes.push(lane);
  }

  return { config: { ...config, laneGap: gap }, lanes, habitats };
}
