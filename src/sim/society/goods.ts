/**
 * The merchandise of the Congregation: 84 goods in seven categories, twelve each (docs/society-model.md
 * §8). A category sets the base price and the broad supply and demand of a habitat (Society.prices);
 * each good adds where it is made (its source) and how much of the category's price it fetches.
 *
 * Ship parts keep sunjammers and their launches flying (merchant ships buy them as they wear). Bones are
 * the skulls of long-dead aliens through which a trained bone-reader hears other bones across the void:
 * the Congregation's only faster-than-sail news, graded by how far they reach.
 */

export const CATEGORIES = ["food", "goods", "volatiles", "luxuries", "exotics", "parts", "bones"] as const;
export type Category = (typeof CATEGORIES)[number];

/** Base prices of a category, in quoins per unit. */
export const CATEGORY_PRICE: Record<Category, number> = {
  food: 10,
  goods: 40,
  volatiles: 25,
  luxuries: 120,
  exotics: 900,
  parts: 60,
  bones: 4000,
};

export const CATEGORY_LABEL: Record<Category, string> = {
  food: "Provisions",
  goods: "Manufactures",
  volatiles: "Volatiles",
  luxuries: "Luxuries",
  exotics: "Exotics",
  parts: "Ship parts",
  bones: "Bones",
};

/**
 * Where a good is made. farm/forge/culture follow the habitat's development; inner/outer its orbit;
 * rock/cylinder/swallower its kind; bauble its cracked or neighbouring baubles; relic its finds.
 */
export type Source =
  "farm" | "forge" | "culture" | "inner" | "outer" | "rock" | "cylinder" | "swallower" | "bauble" | "relic";

export interface Good {
  id: number;
  key: string;
  name: string;
  category: Category;
  /** Price relative to the category's base price. */
  value: number;
  source: Source;
  /** Bones: how far a reader hears through it (AU). */
  reach?: number;
}

type Row = [key: string, name: string, value: number, source: Source, reach?: number];

const ROWS: Record<Category, Row[]> = {
  food: [
    ["grain", "grain meal", 0.7, "farm"],
    ["greens", "hydroponic greens", 0.8, "farm"],
    ["protein", "vat protein", 0.9, "forge"],
    ["algae", "algae cake", 0.5, "inner"],
    ["fruit", "orchard fruit", 1.6, "cylinder"],
    ["fish", "tank fish", 1.5, "cylinder"],
    ["mushroom", "dark-grown mushrooms", 1.1, "swallower"],
    ["sugar", "beet sugar", 0.9, "farm"],
    ["honey", "spin-hive honey", 2.2, "cylinder"],
    ["cheese", "aged cheese", 2.0, "culture"],
    ["kaf", "kaf beans", 1.8, "inner"],
    ["salt", "ice-salt", 0.6, "outer"],
  ],
  goods: [
    ["fabricators", "bench fabricators", 1.4, "culture"],
    ["filters", "air filters", 0.6, "forge"],
    ["seals", "pressure seals", 0.8, "forge"],
    ["bearings", "spin bearings", 1.5, "cylinder"],
    ["hullplate", "hull plate", 0.9, "rock"],
    ["tools", "machine tools", 1.3, "rock"],
    ["cells", "solar cells", 1.0, "inner"],
    ["circuits", "printed circuits", 1.6, "culture"],
    ["medkits", "medical kits", 1.7, "culture"],
    ["pumps", "air pumps", 1.0, "forge"],
    ["textiles", "woven textiles", 0.7, "farm"],
    ["lamps", "grow lamps", 1.2, "forge"],
  ],
  volatiles: [
    ["water", "water ice", 0.5, "outer"],
    ["hydrogen", "liquid hydrogen", 0.8, "outer"],
    ["oxygen", "liquid oxygen", 0.9, "rock"],
    ["nitrogen", "nitrogen", 1.0, "outer"],
    ["ammonia", "ammonia", 0.9, "outer"],
    ["methane", "methane", 0.8, "outer"],
    ["co2", "carbon-dioxide ice", 0.6, "outer"],
    ["helium3", "helium-3", 2.4, "outer"],
    ["deuterium", "deuterium", 2.0, "outer"],
    ["xenon", "xenon", 2.2, "swallower"],
    ["argon", "argon", 1.1, "rock"],
    ["sulfur", "sulfur", 0.7, "inner"],
  ],
  luxuries: [
    ["silk", "spun silk", 1.2, "cylinder"],
    ["perfume", "perfume", 1.4, "culture"],
    ["wood", "grown-wood furniture", 1.8, "cylinder"],
    ["glass", "art glass", 1.0, "inner"],
    ["jewels", "cut-gem jewellery", 2.0, "rock"],
    ["spirits", "fine spirits", 0.9, "farm"],
    ["tea", "high-spin tea", 0.8, "farm"],
    ["chocolate", "chocolate", 1.0, "farm"],
    ["records", "music recordings", 0.7, "culture"],
    ["books", "bound books", 1.3, "culture"],
    ["porcelain", "porcelain", 1.1, "rock"],
    ["tailoring", "tailored clothing", 1.2, "culture"],
  ],
  exotics: [
    ["shards", "bauble shards", 0.6, "bauble"],
    ["relics", "relics of the Occupations", 1.0, "relic"],
    ["charts", "Occupation star charts", 0.8, "relic"],
    ["lattice", "lattice crystals", 1.4, "bauble"],
    ["nullglass", "null-glass", 1.6, "bauble"],
    ["weave", "phantom-weave cloth", 2.4, "bauble"],
    ["cores", "sealed data cores", 1.2, "relic"],
    ["metaplate", "metamaterial plate", 1.8, "bauble"],
    ["lenses", "starlight lenses", 1.1, "bauble"],
    ["seeds", "dormant swarm seeds", 2.0, "relic"],
    ["locks", "time-locked caskets", 1.5, "bauble"],
    ["engines", "relic engines", 3.0, "relic"],
  ],
  parts: [
    ["sailfilm", "sail film", 1.0, "forge"],
    ["rigging", "rigging cable", 0.8, "forge"],
    ["spars", "sail spars", 0.9, "rock"],
    ["winches", "rigging winches", 1.1, "forge"],
    ["hullpatch", "hull patches", 0.6, "rock"],
    ["ionmotors", "launch ion motors", 1.8, "culture"],
    ["fuelcells", "launch fuel cells", 1.0, "inner"],
    ["airlocks", "airlock assemblies", 1.3, "forge"],
    ["suits", "vacuum suits", 1.4, "culture"],
    ["gyros", "attitude gyros", 1.5, "cylinder"],
    ["shielding", "flare shielding", 1.2, "rock"],
    ["sighting", "sighting instruments", 2.0, "culture"],
  ],
  bones: [
    ["bone-splinter", "splinter bone", 0.2, "relic", 0.1],
    ["bone-murmur", "murmuring jawbone", 0.3, "relic", 0.2],
    ["bone-tessellate", "tessellate skull", 0.5, "bauble", 0.4],
    ["bone-crested", "crested skull", 0.6, "relic", 0.5],
    ["bone-hollow", "hollow-eyed skull", 0.8, "relic", 0.8],
    ["bone-spiral", "spiral skull", 1.0, "bauble", 1.0],
    ["bone-lantern", "lantern skull", 1.2, "relic", 1.5],
    ["bone-twin", "twin-lobed skull", 1.5, "bauble", 2.0],
    ["bone-glass", "glass-boned skull", 2.0, "bauble", 3.0],
    ["bone-lattice", "lattice skull", 2.6, "relic", 4.0],
    ["bone-choir", "choir skull", 3.5, "bauble", 6.0],
    ["bone-deep", "deep-listener skull", 5.0, "relic", 10.0],
  ],
};

export const GOODS: readonly Good[] = CATEGORIES.flatMap((category) =>
  ROWS[category].map(([key, name, value, source, reach]) => ({
    key,
    name,
    category,
    value,
    source,
    ...(reach !== undefined ? { reach } : {}),
  })),
).map((g, id) => ({ ...g, id }));

export const GOOD_COUNT = GOODS.length;

export const CATEGORY_OF: readonly number[] = GOODS.map((g) => CATEGORIES.indexOf(g.category));

export function goodByKey(key: string): Good | undefined {
  return GOODS.find((g) => g.key === key);
}
