/**
 * Fittings of a sunjammer (docs/ship-systems-design.md §2): everything aboard besides the sail, the ion
 * drive, its power plant and the propellant tanks. Each kind of fitting costs mass, power, heat, deck
 * tiles, crew and quoins, so quarters, holds, radiators and guns all draw on the one budget that sets how
 * fast the ship sails.
 *
 * Units: kg, W, J, m² (deck tiles are 1 m² under a 2.5 m deckhead), quoins.
 */

export const ROLES = [
  "captain",
  "navigator",
  "sailhand",
  "engineer",
  "gunner",
  "armsman",
  "surgeon",
  "cook",
  "augur",
  "fieldReader",
  "salvager",
  "boneReader",
] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_LABEL: Record<Role, string> = {
  captain: "Captain",
  navigator: "Navigator",
  sailhand: "Sail hands",
  engineer: "Engineers",
  gunner: "Gunners",
  armsman: "Armsmen",
  surgeon: "Surgeon",
  cook: "Cook",
  augur: "Augur",
  fieldReader: "Field-reader",
  salvager: "Salvagers",
  boneReader: "Bone reader",
};

/** At most this many hands sail a sunjammer (the crew are all named people). */
export const MAX_CREW = 20;

export const FITTING_GROUPS = ["quarters", "life", "holds", "power", "guns", "specialists"] as const;
export type FittingGroup = (typeof FITTING_GROUPS)[number];

export const GROUP_LABEL: Record<FittingGroup, string> = {
  quarters: "Quarters",
  life: "Life support",
  holds: "Holds",
  power: "Power and heat",
  guns: "Guns",
  specialists: "Specialists",
};

export type HoldKind = "bulk" | "pressurized" | "cold" | "shielded";

export interface GunSpec {
  /** Slug mass (kg) and muzzle speed (m/s). */
  slug: number;
  speed: number;
  /** Electrical-to-kinetic efficiency. */
  efficiency: number;
  /** Most shots a minute the mechanism allows. */
  cadence: number;
  /** Heat the barrel can soak before it must cool (J). */
  barrelHeat: number;
}

export interface FittingKind {
  key: string;
  label: string;
  group: FittingGroup;
  /**
   * How much the ship depends on it, 0–3: 3 vital (losing it cripples or kills the ship: bridge,
   * reactor, air, magazine, pulse stores, the bone chamber), 2 important, 1 useful, 0 expendable (holds,
   * sinks). Vital rooms belong deep inside, shielded by the expendable ones (deck.ts exposure).
   */
  vital: number;
  note: string;
  /** Mass of one, fitted and loaded with what it normally holds (stores, slugs, sink medium) (kg). */
  mass: number;
  /** Deck tiles inside the hull (0: mounted outside). */
  tiles: number;
  /** Electrical draw while running (W); negative for a source. */
  power: number;
  /** Waste heat beyond its electrical draw (W) (a reactor's losses). */
  heat: number;
  /** Heat shed by a radiator (W, in full sunlight it is a little less; ignored here). */
  shed?: number;
  /** Heat a sink can soak and give back slowly (J). */
  sink?: number;
  /** Energy held for the guns (J). */
  pulse?: number;
  /** Berths: crew it sleeps, and whether in their own cabin. */
  berths?: number;
  cabin?: boolean;
  /** Berths in spin gravity (a ring). */
  gravity?: number;
  /** Life support for this many people: air regenerated, water recycled, fresh food grown. */
  air?: number;
  water?: number;
  food?: number;
  /** Stores it holds: food, water and oxygen (kg), counted in its mass when full. */
  stores?: number;
  /** Cargo: volume (m³) and kind. */
  hold?: number;
  holdKind?: HoldKind;
  /** A gun. */
  gun?: GunSpec;
  /** Slugs it holds (a magazine). */
  slugs?: number;
  /** Crew it needs to run: role and how many (fractions add up across fittings). */
  crew?: [Role, number][];
  /** Price in quoins and ship parts (goods.ts "parts" category units) to fit it. */
  cost: number;
  parts: number;
}

/** Radiator flux, two-sided, emissivity 0.85 (W/m²), at a loop temperature (K). */
export const radiatorFlux = (t: number): number => 2 * 0.85 * 5.670374e-8 * t ** 4;
const RADIATOR_UNIT = 500;

/** Daily needs of one person (kg) (docs/ship-systems-design.md §3). */
export const NEEDS = { oxygen: 0.84, water: 3.5, food: 0.7, scrubber: 1.2 } as const;
/** Water a recycler loses (share of what it handles). */
const RECYCLER_LOSS = 0.02;
/** Food stored with its packaging and water content, per kilogram of dry food. */
const FOOD_STORED = 1.4;

export const FITTINGS: FittingKind[] = [
  // Quarters.
  {
    key: "bridge",
    label: "Bridge",
    group: "quarters",
    vital: 3,
    note: "helm, plot and signals: every ship needs one",
    mass: 6000,
    tiles: 16,
    power: 60e3,
    heat: 0,
    crew: [
      ["captain", 1],
      ["navigator", 1],
    ],
    cost: 4000,
    parts: 30,
  },
  {
    key: "bunkroom",
    label: "Bunk room",
    group: "quarters",
    vital: 2,
    note: "four bunks, shared",
    mass: 2500,
    tiles: 12,
    power: 4e3,
    heat: 0,
    berths: 4,
    cost: 600,
    parts: 4,
  },
  {
    key: "cabin",
    label: "Cabin",
    group: "quarters",
    vital: 2,
    note: "one berth, a door that closes",
    mass: 1800,
    tiles: 8,
    power: 2e3,
    heat: 0,
    berths: 1,
    cabin: true,
    cost: 500,
    parts: 3,
  },
  {
    key: "galley",
    label: "Galley and mess",
    group: "quarters",
    vital: 1,
    note: "hot food and a table: needs a cook",
    mass: 4000,
    tiles: 20,
    power: 25e3,
    heat: 0,
    crew: [["cook", 1]],
    cost: 900,
    parts: 6,
  },
  {
    key: "ring",
    label: "Spun ring",
    group: "quarters",
    vital: 1,
    note: "six berths in spin gravity; a bearing that can be damaged",
    mass: 60000,
    tiles: 40,
    power: 80e3,
    heat: 0,
    gravity: 6,
    berths: 6,
    cabin: true,
    crew: [["engineer", 0.5]],
    cost: 12000,
    parts: 120,
  },
  // Life support.
  {
    key: "airplant",
    label: "Air plant",
    group: "life",
    vital: 3,
    note: "electrolysis and CO₂ beds: air for 10",
    mass: 3000,
    tiles: 8,
    power: 10e3,
    heat: 0,
    air: 10,
    crew: [["engineer", 0.2]],
    cost: 1500,
    parts: 15,
  },
  {
    key: "recycler",
    label: "Water recycler",
    group: "life",
    vital: 2,
    note: "recovers 98 % of the water of 10",
    mass: 2000,
    tiles: 6,
    power: 5e3,
    heat: 0,
    water: 10,
    crew: [["engineer", 0.1]],
    cost: 1000,
    parts: 10,
  },
  {
    key: "hydroponics",
    label: "Hydroponic bay",
    group: "life",
    vital: 1,
    note: "lit racks of beds: fresh food for 2",
    mass: 3500,
    tiles: 20,
    power: 24e3,
    heat: 0,
    food: 2,
    cost: 1200,
    parts: 8,
  },
  {
    key: "stores",
    label: "Store room",
    group: "life",
    vital: 1,
    note: "3 t of food, water and oxygen",
    mass: 1000 + 3000,
    tiles: 6,
    power: 1e3,
    heat: 0,
    stores: 3000,
    cost: 300,
    parts: 2,
  },
  // Holds.
  {
    key: "hold",
    label: "Bulk hold",
    group: "holds",
    vital: 0,
    note: "50 m³, unpressurized",
    mass: 1500,
    tiles: 20,
    power: 0,
    heat: 0,
    hold: 50,
    holdKind: "bulk",
    cost: 400,
    parts: 4,
  },
  {
    key: "pressHold",
    label: "Pressurized hold",
    group: "holds",
    vital: 1,
    note: "40 m³ for passengers, livestock and luxuries",
    mass: 2500,
    tiles: 20,
    power: 3e3,
    heat: 0,
    hold: 40,
    holdKind: "pressurized",
    cost: 800,
    parts: 6,
  },
  {
    key: "coldHold",
    label: "Cold hold",
    group: "holds",
    vital: 0,
    note: "40 m³ kept cold for volatiles",
    mass: 3000,
    tiles: 20,
    power: 20e3,
    heat: 0,
    hold: 40,
    holdKind: "cold",
    cost: 1000,
    parts: 8,
  },
  {
    key: "vault",
    label: "Shielded vault",
    group: "holds",
    vital: 1,
    note: "10 m³ for exotics and bones, shielded and locked",
    mass: 6000,
    tiles: 8,
    power: 2e3,
    heat: 0,
    hold: 10,
    holdKind: "shielded",
    cost: 3000,
    parts: 20,
  },
  // Power and heat.
  {
    key: "radiator",
    label: "Radiator, 500 K",
    group: "power",
    vital: 0,
    note: `${RADIATOR_UNIT} m² of panels: cool and dim`,
    mass: RADIATOR_UNIT * 5,
    tiles: 0,
    power: 2e3,
    heat: 0,
    shed: RADIATOR_UNIT * radiatorFlux(500),
    cost: 700,
    parts: 6,
  },
  {
    key: "hotRadiator",
    label: "Radiator, 700 K",
    group: "power",
    vital: 0,
    note: `${RADIATOR_UNIT} m² run hot: four times the heat, bright in infrared, more wear`,
    mass: RADIATOR_UNIT * 8,
    tiles: 0,
    power: 6e3,
    heat: 0,
    shed: RADIATOR_UNIT * radiatorFlux(700),
    crew: [["engineer", 0.25]],
    cost: 1800,
    parts: 16,
  },
  {
    key: "sink",
    label: "Heat sink",
    group: "power",
    vital: 0,
    note: "2 t of wax and water: soaks a burst of heat",
    mass: 2500,
    tiles: 4,
    power: 0,
    heat: 0,
    sink: 2000 * 2.6e6,
    cost: 300,
    parts: 2,
  },
  {
    key: "reactor",
    label: "Reactor",
    group: "power",
    vital: 3,
    note: "20 MW for guns and the dark far from the Sun; 40 MW of waste heat",
    mass: 60000,
    tiles: 16,
    power: -20e6,
    heat: 40e6,
    crew: [["engineer", 1]],
    cost: 30000,
    parts: 200,
  },
  {
    key: "pulse",
    label: "Pulse store",
    group: "power",
    vital: 3,
    note: "flywheels holding 200 MJ for the guns",
    mass: 4000,
    tiles: 6,
    power: 5e3,
    heat: 0,
    pulse: 200e6,
    cost: 2500,
    parts: 25,
  },
  // Guns.
  {
    key: "lightGun",
    label: "Light railgun",
    group: "guns",
    vital: 0,
    note: "0.1 kg at 6 km/s: point defence and sails",
    mass: 4000,
    tiles: 0,
    power: 2e3,
    heat: 0,
    gun: { slug: 0.1, speed: 6000, efficiency: 0.35, cadence: 30, barrelHeat: 30e6 },
    crew: [["gunner", 0.5]],
    cost: 3000,
    parts: 25,
  },
  {
    key: "gun",
    label: "Railgun",
    group: "guns",
    vital: 0,
    note: "1 kg at 10 km/s: 93 MJ of waste heat a shot",
    mass: 15000,
    tiles: 0,
    power: 5e3,
    heat: 0,
    gun: { slug: 1, speed: 10000, efficiency: 0.35, cadence: 6, barrelHeat: 500e6 },
    crew: [["gunner", 0.5]],
    cost: 9000,
    parts: 80,
  },
  {
    key: "heavyGun",
    label: "Heavy railgun",
    group: "guns",
    vital: 0,
    note: "5 kg at 10 km/s: hulls at long range",
    mass: 50000,
    tiles: 0,
    power: 10e3,
    heat: 0,
    gun: { slug: 5, speed: 10000, efficiency: 0.35, cadence: 2, barrelHeat: 2e9 },
    crew: [["gunner", 1]],
    cost: 25000,
    parts: 220,
  },
  {
    key: "magazine",
    label: "Magazine",
    group: "guns",
    vital: 3,
    note: "racks of 200 slugs of mixed weight (1 t)",
    mass: 1500,
    tiles: 6,
    power: 0,
    heat: 0,
    slugs: 200,
    cost: 400,
    parts: 3,
  },
  {
    key: "armoury",
    label: "Armoury",
    group: "guns",
    vital: 2,
    note: "suits, blades and short guns for four armsmen",
    mass: 2000,
    tiles: 8,
    power: 2e3,
    heat: 0,
    crew: [["armsman", 4]],
    cost: 1500,
    parts: 6,
  },
  // Specialists.
  {
    key: "infirmary",
    label: "Infirmary",
    group: "specialists",
    vital: 2,
    note: "a surgeon and two cots",
    mass: 3000,
    tiles: 12,
    power: 8e3,
    heat: 0,
    crew: [["surgeon", 1]],
    cost: 2000,
    parts: 10,
  },
  {
    key: "workshop",
    label: "Workshop",
    group: "specialists",
    vital: 2,
    note: "lathes and spares: repairs at sea",
    mass: 6000,
    tiles: 14,
    power: 40e3,
    heat: 0,
    crew: [["engineer", 0.5]],
    cost: 2500,
    parts: 20,
  },
  {
    key: "observatory",
    label: "Augur's observatory",
    group: "specialists",
    vital: 2,
    note: "telescopes and pattern tables: when the baubles open",
    mass: 4000,
    tiles: 10,
    power: 15e3,
    heat: 0,
    crew: [["augur", 1]],
    cost: 6000,
    parts: 40,
  },
  {
    key: "fieldLab",
    label: "Field laboratory",
    group: "specialists",
    vital: 2,
    note: "instruments to read a bauble's field and what waits inside",
    mass: 5000,
    tiles: 12,
    power: 30e3,
    heat: 0,
    crew: [["fieldReader", 1]],
    cost: 7000,
    parts: 50,
  },
  {
    key: "salvage",
    label: "Salvage bay",
    group: "specialists",
    vital: 1,
    note: "cutters, haulers and a lock for two salvagers",
    mass: 8000,
    tiles: 18,
    power: 20e3,
    heat: 0,
    crew: [["salvager", 2]],
    cost: 4000,
    parts: 30,
  },
  {
    key: "boneChamber",
    label: "Bone chamber",
    group: "specialists",
    vital: 3,
    note: "a skull of the old dead and a quiet room for its reader: instant speech",
    mass: 2500,
    tiles: 6,
    power: 1e3,
    heat: 0,
    crew: [["boneReader", 1]],
    cost: 40000,
    parts: 10,
  },
];

export const FITTING = new Map(FITTINGS.map((f) => [f.key, f]));

/** How many of each fitting a ship carries (by key). */
export type Fittings = Record<string, number>;

/** Mass of the hull frame per deck tile: deck, walls, pressure shell and services (kg). */
export const FRAME_PER_TILE = 350;
/** Hands needed per square kilometre of sail, and engineers per MW of plant. */
const SAIL_PER_HAND = 1e8;
const WATTS_PER_ENGINEER = 40e6;

export interface FittingTotals {
  mass: number;
  tiles: number;
  /** Electrical load while cruising (W) and supply from reactors (W). */
  load: number;
  reactor: number;
  /** Waste heat of the reactors (W). */
  reactorHeat: number;
  shed: number;
  sink: number;
  pulse: number;
  radiatorArea: number;
  berths: number;
  cabins: number;
  gravity: number;
  air: number;
  water: number;
  food: number;
  stores: number;
  hold: Record<HoldKind, number>;
  guns: { kind: FittingKind; count: number }[];
  slugs: number;
  cost: number;
  parts: number;
  /** Crew the fittings need, by role (before the sail and plant). */
  crew: Partial<Record<Role, number>>;
  /** Living space: tiles of quarters, mess and ring. */
  living: number;
  galley: boolean;
}

export function fittingTotals(f: Fittings): FittingTotals {
  const t: FittingTotals = {
    mass: 0,
    tiles: 0,
    load: 0,
    reactor: 0,
    reactorHeat: 0,
    shed: 0,
    sink: 0,
    pulse: 0,
    radiatorArea: 0,
    berths: 0,
    cabins: 0,
    gravity: 0,
    air: 0,
    water: 0,
    food: 0,
    stores: 0,
    hold: { bulk: 0, pressurized: 0, cold: 0, shielded: 0 },
    guns: [],
    slugs: 0,
    cost: 0,
    parts: 0,
    crew: {},
    living: 0,
    galley: false,
  };
  for (const [key, n] of Object.entries(f)) {
    const k = FITTING.get(key);
    if (!k || !(n > 0)) continue;
    t.mass += n * k.mass;
    t.tiles += n * k.tiles;
    if (k.power > 0) t.load += n * k.power;
    else t.reactor -= n * k.power;
    t.reactorHeat += n * k.heat;
    t.shed += n * (k.shed ?? 0);
    if (k.shed) t.radiatorArea += n * RADIATOR_UNIT;
    t.sink += n * (k.sink ?? 0);
    t.pulse += n * (k.pulse ?? 0);
    t.berths += n * (k.berths ?? 0);
    if (k.cabin) t.cabins += n * (k.berths ?? 0);
    t.gravity += n * (k.gravity ?? 0);
    t.air += n * (k.air ?? 0);
    t.water += n * (k.water ?? 0);
    t.food += n * (k.food ?? 0);
    t.stores += n * (k.stores ?? 0);
    if (k.hold && k.holdKind) t.hold[k.holdKind] += n * k.hold;
    if (k.gun) t.guns.push({ kind: k, count: n });
    t.slugs += n * (k.slugs ?? 0);
    t.cost += n * k.cost;
    t.parts += n * k.parts;
    for (const [role, c] of k.crew ?? []) t.crew[role] = (t.crew[role] ?? 0) + n * c;
    if (k.group === "quarters" && k.key !== "bridge") t.living += n * k.tiles;
    if (k.key === "galley") t.galley = true;
  }
  return t;
}

/** Hands the ship needs by role: its fittings, plus sail hands for the sail and engineers for the plant. */
export function crewNeeded(t: FittingTotals, sailArea: number, drivePower: number): Record<Role, number> {
  const need = Object.fromEntries(ROLES.map((r) => [r, 0])) as Record<Role, number>;
  for (const [r, n] of Object.entries(t.crew) as [Role, number][]) need[r] += n;
  need.sailhand += sailArea / SAIL_PER_HAND;
  need.engineer += (drivePower + t.reactor) / WATTS_PER_ENGINEER;
  // Every role that is needed at all needs whole people.
  for (const r of ROLES) need[r] = Math.ceil(need[r] - 1e-9);
  return need;
}

export interface LifeRatings {
  /** Days the stores last for a crew (Infinity: closed loops cover everything). */
  days: number;
  /** Daily use of stores (kg). */
  daily: number;
  /** Which loops are closed. */
  airClosed: boolean;
  waterClosed: boolean;
  /** Share of the food grown fresh aboard. */
  fresh: number;
}

/** How long the stores last for a crew, given the loops that regenerate air and water and grow food. */
export function lifeSupport(t: FittingTotals, crew: number): LifeRatings {
  if (crew <= 0) return { days: Infinity, daily: 0, airClosed: true, waterClosed: true, fresh: 0 };
  const airShare = Math.min(1, t.air / crew);
  const waterShare = Math.min(1, t.water / crew);
  const fresh = Math.min(1, t.food / crew);
  const oxygen = (1 - airShare) * crew * (NEEDS.oxygen + NEEDS.scrubber);
  const water = crew * NEEDS.water * (waterShare * RECYCLER_LOSS + (1 - waterShare));
  const food = (1 - fresh) * crew * NEEDS.food * FOOD_STORED;
  const daily = oxygen + water + food;
  return {
    days: daily > 0 ? t.stores / daily : Infinity,
    daily,
    airClosed: airShare >= 1,
    waterClosed: waterShare >= 1,
    fresh,
  };
}

export interface ComfortRatings {
  /** 0–1 overall, and its parts. */
  comfort: number;
  space: number;
  privacy: number;
  food: number;
  gravity: number;
  /** Living volume per person (m³). */
  volume: number;
}

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);

/**
 * Comfort for a crew: living space (10 m³ a head is cramped, 40 m³ generous), privacy (own cabins), food
 * (a galley with a cook, and fresh food) and time in spin gravity. It sets morale once crews exist.
 */
export function comfortOf(t: FittingTotals, crew: number): ComfortRatings {
  if (crew <= 0) return { comfort: 1, space: 1, privacy: 1, food: 1, gravity: 1, volume: Infinity };
  const volume = (t.living * 2.5) / crew;
  const space = clamp01((volume - 10) / 30);
  const privacy = clamp01(t.cabins / crew);
  const food = (t.galley ? 0.5 : 0) + 0.5 * Math.min(1, t.food / crew);
  const gravity = clamp01(t.gravity / crew);
  return {
    comfort: 0.35 * space + 0.25 * privacy + 0.25 * food + 0.15 * gravity,
    space,
    privacy,
    food,
    gravity,
    volume,
  };
}

export interface GunRatings {
  guns: number;
  /** Kinetic energy of one volley of every gun (J). */
  volley: number;
  /** Shots a minute the mechanisms allow (all guns together), and what heat and power sustain. */
  cadence: number;
  sustained: number;
  /** What limits the sustained rate. */
  limit: "heat" | "power" | "cadence" | "none";
  /** Kinetic energy delivered a minute, sustained (J). */
  weight: number;
  /** Seconds of fire at full cadence before the barrels and sinks are full (Infinity: never). */
  burst: number;
  /** Seconds of fire at full cadence the pulse stores carry beyond the spare power. */
  stored: number;
}

/**
 * The guns' fire: each shot's electrical energy is its kinetic energy over the efficiency, and the rest
 * becomes heat in the barrel. Every gun fires at the same share of its own cadence; that share is the
 * least of what the spare heat-shedding and the spare power allow (docs/ship-systems-design.md §7.1).
 */
export function gunnery(t: FittingTotals, spareHeat: number, sparePower: number): GunRatings {
  let guns = 0;
  let volley = 0;
  let cadence = 0; // shots a minute
  let heat = 0; // W at full cadence
  let power = 0;
  let kinetic = 0;
  let barrel = 0;
  for (const { kind, count } of t.guns) {
    const g = kind.gun!;
    const ke = 0.5 * g.slug * g.speed ** 2;
    const input = ke / g.efficiency;
    const rate = (count * g.cadence) / 60;
    guns += count;
    volley += count * ke;
    cadence += count * g.cadence;
    heat += rate * (input - ke);
    power += rate * input;
    kinetic += rate * ke;
    barrel += count * g.barrelHeat;
  }
  if (guns === 0)
    return { guns, volley, cadence, sustained: 0, limit: "none", weight: 0, burst: 0, stored: 0 };
  const byHeat = Math.max(0, spareHeat) / heat;
  const byPower = Math.max(0, sparePower) / power;
  const share = Math.min(1, byHeat, byPower);
  const limit = share >= 1 ? "cadence" : byHeat <= byPower ? "heat" : "power";
  const surplusHeat = heat - Math.max(0, spareHeat);
  const surplusPower = power - Math.max(0, sparePower);
  return {
    guns,
    volley,
    cadence,
    sustained: share * cadence,
    limit,
    weight: share * kinetic * 60,
    burst: surplusHeat > 0 ? (barrel + t.sink) / surplusHeat : Infinity,
    stored: surplusPower > 0 ? t.pulse / surplusPower : Infinity,
  };
}
