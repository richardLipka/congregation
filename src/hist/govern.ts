/** Governments of the Congregation: their traits, the titles of their heads, and which pass within a family. */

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

/** How the head of each kind of polity is styled. */
export const HEAD_TITLE: Record<Government, string> = {
  league: "Factor-General",
  directorate: "Director",
  syndicate: "Principal",
  creed: "Hierarch",
  hegemony: "Hegemon",
  commonwealth: "First Speaker",
};

/** Governments whose office passes within a family (heirs keep the family name). */
export const HEREDITARY: Record<Government, boolean> = {
  league: false,
  directorate: false,
  syndicate: true,
  creed: false,
  hegemony: true,
  commonwealth: false,
};
