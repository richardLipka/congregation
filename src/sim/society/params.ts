/** Tunable rates of the society model (docs/society-model.md). All rates are per year. */
export const SOCIETY = {
  historyYears: 600,
  cradles: 5,

  // Contact network
  neighbourLinks: 6,
  longLinks: 1,
  /** Voyage time at which contact strength halves (years). */
  contactTau: 0.6,

  // Habitat development
  developRate: 0.03,
  restoreRate: 0.015,
  foodNeed: 0.45,
  growthRate: 0.035,
  overshootLoss: 0.1,
  savingRate: 0.15,
  wealthDecay: 0.03,
  wealthRef: 2,
  cultureRate: 0.02,
  coopRate: 0.05,
  loyaltyRate: 0.1,

  // Trade
  tradeK: 0.3,
  tradeProfit: 0.25,
  tradeRef: 0.3,
  rhoSame: 1,
  rhoAllied: 0.9,
  rhoNeutral: 0.55,

  // Settlement
  colonyThreshold: 0.3,
  colonyMinIndustry: 0.25,
  colonyChance: 0.6,
  colonyShare: 0.03,
  colonyMax: 30_000,
  colonyCost: 0.4,
  /** Sail range for colony targets (AU of semi-major axis), plus culture bonus. */
  colonyRange: 0.25,
  colonyRangeCulture: 0.5,

  // Diplomacy and war
  relationRate: 0.1,
  relationNoise: 0.08,
  /** Alliance needs mutual trust above this and suspicion below that; it breaks past the second pair. */
  allianceTrust: 0.55,
  allianceSuspicion: 0.4,
  allianceBreakTrust: 0.3,
  allianceBreakSuspicion: 0.55,
  /** War is considered by a side whose suspicion exceeds warSuspicion while its trust is below warTrust. */
  warSuspicion: 0.7,
  warTrust: 0.25,
  infamyDecay: 0.03,
  warChance: 0.05,
  truceYears: 20,
  joinWar: 0.5,
  /** A polity already fighting this many wars starts no new one. */
  maxOpenWars: 2,
  frontCasualties: 0.01,
  frontCasualtiesRandom: 0.02,
  warSpending: 0.06,
  captureRate: 0.12,
  /** Capture chance falls by e per this many voyage years beyond easy reach of the capital. */
  projectionYears: 0.15,
  maxWarYears: 40,
  /** Most habitats a single secession takes along. */
  secessionMinRegion: 5,
  unionSizeRatio: 1.5,
  unionTinyMembers: 8,
  unionTinyChance: 0.2,
  unionTrust: 0.65,
  unionSuspicion: 0.2,
  unionChance: 0.06,

  catastropheChance: 3e-5,

  /** Chance that a new colony goes independent: (base + perYear·voyage years to the capital)·laxity. */
  independenceBase: 0.005,
  independencePerYear: 0.15,
  /** Loyalty lost per year of voyage time to the capital beyond easy reach (years). */
  loyaltyDistance: 0.7,
  loyaltyEasyReach: 0.45,
  /** Loyalty gained from strong contact with fellow members (cohesion by easy travel). */
  loyaltyBond: 0.5,

  // Railgun relief: fellow and allied habitats fire food containers to the hungry.
  /** Longest railgun shot (AU, current distance) and container speed (m/s). */
  railRange: 0.35,
  railSpeed: 25_000,
  /** Food sufficiency a supplier keeps for itself before it ships the rest. */
  reliefKeep: 1.15,

  // Incidents
  /** Chance of a solar flare per year; flare strength (share killed at 1 AU, bare hull) is log-uniform. */
  flareChance: 0.15,
  flareMin: 0.003,
  flareMax: 0.1,
  /** Chance per habitat and year of a sunjammer collision, at average traffic. */
  collisionChance: 4e-4,
  /** Chance per habitat and year that its hydroponics collapse (higher with little culture). */
  hydroChance: 1e-3,
  /** Chance per sealed bauble and year that a skilled neighbour cracks it. */
  crackChance: 1.2e-3,
  /** Chance per habitat and year of finding Occupation equipment in its unrestored parts. */
  findChance: 1.5e-4,
  /** Chance per year of an outbreak, and how readily it rides the trade routes. */
  plagueChance: 0.05,
  plagueSpread: 0.9,
  /** Yearly loss of a disease's infectivity as it attenuates and people learn to avoid it. */
  plagueAttenuation: 0.15,
  immunityDecay: 0.04,

  // Grievance and factions
  grievanceDecay: 0.15,
  /** Loyalty lost per unit of grievance. */
  grievanceLoyalty: 0.6,
  famineGrievance: 4,
  frontGrievance: 0.02,
  /** A habitat this aggrieved may found a faction... */
  factionGrievance: 0.35,
  /** ...or this disloyal (remote worlds out of easy reach of the capital). */
  factionLoyalty: 0.2,
  factionChance: 0.05,
  /** Relative chance for a habitat that is only disloyal (remote), not aggrieved by events. */
  remoteFactionShare: 0.3,
  /** Grievance above, or loyalty below, which a habitat joins a faction within reach. */
  factionJoin: 0.2,
  factionJoinLoyalty: 0.35,
  factionMax: 1500,
  /** A faction needs this many habitats to be founded. */
  factionMin: 3,
  /** One sunjammer flight (years): the reach of a faction and of a merchant's run. */
  flightYears: 0.45,
  /** A faction this disloyal on average may rise and secede. */
  revoltLoyalty: 0.25,
  revoltChance: 0.03,

  // Legends: notable people, succession, remembered wrongs, renaming (docs/society-model.md §14)
  /** Chance that a head's death brings a contested succession (× (1 + war weariness), more where the
   * office is hereditary), in polities of at least crisisMinMembers habitats. */
  crisisChance: 0.25,
  crisisMinMembers: 6,
  /** Grievance a claim stirs in the restless habitats within a flight of the claimant. */
  crisisGrievance: 0.35,
  /** Successions are chronicled in polities of at least this many habitats. */
  successionLogMembers: 10,
  /** Yearly fading of remembered wrongs, and how much a wrong adds to the suspicion that starts a war. */
  grudgeDecay: 0.03,
  grudgeWar: 0.3,
  /** Chance that conquerors rename a habitat they take. */
  renameChance: 0.3,
  /** A famine with this many dead (or four habitats struck) earns a name of its own. */
  greatFamine: 50_000,
} as const;

export const GOVERNMENTS = [
  "league",
  "directorate",
  "syndicate",
  "creed",
  "hegemony",
  "commonwealth",
] as const;
export type Government = (typeof GOVERNMENTS)[number];

export interface GovernmentTraits {
  label: string;
  nouns: readonly string[];
  trade: number;
  aggression: number;
  coop: number;
  /** Development weights for agriculture and industry. */
  wa: number;
  wi: number;
  cultureBias: number;
  wealthBias: number;
  loyaltyBias: number;
  /** How readily distant colonies go their own way. */
  laxity: number;
  /** War weariness the polity tolerates before suing for peace. */
  weariness: number;
}

export const GOV: Record<Government, GovernmentTraits> = {
  league: {
    label: "Mercantile league",
    nouns: ["League", "Exchange", "Hanse"],
    trade: 1.3,
    aggression: 0.15,
    coop: 0.8,
    wa: 1,
    wi: 1,
    cultureBias: 0.5,
    wealthBias: 1.3,
    loyaltyBias: 0,
    laxity: 1.2,
    weariness: 0.6,
  },
  directorate: {
    label: "Directorate",
    nouns: ["Directorate", "Bureau", "Office"],
    trade: 1,
    aggression: 0.4,
    coop: 0.55,
    wa: 0.9,
    wi: 1.3,
    cultureBias: 0.7,
    wealthBias: 1,
    loyaltyBias: 0.05,
    laxity: 0.8,
    weariness: 0.9,
  },
  syndicate: {
    label: "Syndicate",
    nouns: ["Syndicate", "Combine", "Concern"],
    trade: 1.1,
    aggression: 0.45,
    coop: 0.35,
    wa: 0.9,
    wi: 1.1,
    cultureBias: 0.3,
    wealthBias: 1.4,
    loyaltyBias: -0.05,
    laxity: 1,
    weariness: 0.8,
  },
  creed: {
    label: "Creed",
    nouns: ["Creed", "Communion", "Covenant"],
    trade: 0.8,
    aggression: 0.5,
    coop: 0.5,
    wa: 1.1,
    wi: 0.9,
    cultureBias: 0.8,
    wealthBias: 0.8,
    loyaltyBias: 0.15,
    laxity: 0.6,
    weariness: 1.2,
  },
  hegemony: {
    label: "Hegemony",
    nouns: ["Hegemony", "Dominion", "Mandate"],
    trade: 0.8,
    aggression: 0.85,
    coop: 0.3,
    wa: 0.9,
    wi: 1.3,
    cultureBias: 0.4,
    wealthBias: 1,
    loyaltyBias: 0,
    laxity: 0.5,
    weariness: 1.4,
  },
  commonwealth: {
    label: "Commonwealth",
    nouns: ["Commonwealth", "Assembly", "Concord"],
    trade: 1.1,
    aggression: 0.15,
    coop: 0.85,
    wa: 1.3,
    wi: 0.9,
    cultureBias: 0.6,
    wealthBias: 1,
    loyaltyBias: 0.1,
    laxity: 1,
    weariness: 0.7,
  },
};
