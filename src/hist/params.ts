/**
 * Tunable rates of the history engine (history-engine-design.md). Rates are per year unless named
 * otherwise; the engine applies them monthly.
 */
export const HIST = {
  // ---------------------------------------------------------------- habitats (§3, milestone 2)
  /** Population at the landing, as a share of a cradle's capacity. */
  cradleShare: 0.25,
  /** How fast agriculture and industry approach their potentials, times (0.4 + culture). */
  developRate: 0.03,
  /** Agricultural output that feeds the whole population. */
  foodNeed: 0.45,
  /** Restoration of a habitat's structure, times industry and investment. */
  restoreRate: 0.02,
  /** Structural decay of a habitat (a share of its integrity per year), more when poor. */
  decayRate: 0.004,
  decayPoor: 0.03,
  /** Logistic growth (× (0.6 + 0.4·culture)), and the share of an overshoot lost per year. */
  growthRate: 0.03,
  overshootLoss: 0.15,
  savingRate: 0.15,
  wealthDecay: 0.04,
  /** Wealth (per head) at which a habitat counts as prosperous. */
  wealthRef: 2,
  cultureRate: 0.02,
  loyaltyRate: 0.15,
  unrestDecay: 0.2,
  /** Estimated Δv (m/s) from the capital within which a habitat is easy to rule. */
  easyRuleDv: 2500,
  /** Loyalty lost per km/s beyond easy rule. */
  loyaltyPerKms: 0.12,
  /** A habitat is abandoned when fewer than this many people are left. */
  abandonPop: 80,
  /** Taint of an abandoned habitat (0–1) fades with this half-life (years). */
  taintHalfLife: 120,
  /** Years nobody sends settlers to a habitat after it emptied. */
  shunYears: 25,
  /** Extra structural decay of a habitat cut off from trade (spare parts, specialists). */
  decayIsolated: 0.025,
  /** Trade share of output below which a habitat counts as isolated. */
  isolatedShare: 0.08,

  // ---------------------------------------------------------------- crises
  /** Chance per habitat and year that its hydroponics fail (× (1.5 − culture)). */
  hydroChance: 0.004,
  /** Chance per habitat and year of a structural failure (× (1 − integrity)). */
  breachChance: 0.003,
  /** Chance per year of a great solar storm; its strength (integrity lost at 1 AU) is log-uniform. */
  stormChance: 0.04,
  stormMin: 0.02,
  stormMax: 0.6,
  /** Chance per polity and year of a financial crash (× trade dependence). */
  crashChance: 0.01,
  /** Years a crash lasts (× 0.5–1.5), and the chance it spreads to a partner that depended on it. */
  crashYears: 6,
  crashContagion: 0.9,
  /** Habitats smaller than this cannot keep enough specialists: their structure wears faster. */
  viablePop: 5000,
  decaySmall: 0.03,
  /** Below this integrity life support fails and this share of the people leaves each year. */
  criticalIntegrity: 0.12,
  fleeRate: 0.3,

  // ---------------------------------------------------------------- settlement
  /** A habitat sends colonists once crowded past this share of what it can feed and house… */
  colonyCrowding: 0.6,
  /** …and rich enough to fit a ship: wealth per head. */
  colonyWealth: 0.6,
  /** Chance per month at full crowding and wealth (× the polity's colony drive). */
  colonyRate: 0.05,
  colonistShare: 0.05,
  colonistMax: 20000,
  colonistMin: 300,
  /** Weight of a day against a tonne of propellant when planning a colony voyage. */
  colonyTimeWeight: 0.25,
  /** Target appeal falls by half at this estimated Δv (m/s). */
  colonyDvScale: 2500,
  /** A colony this far from its capital (estimated Δv, m/s) may declare itself independent. */
  independenceDv: 3500,
  independenceChance: 0.25,

  // ---------------------------------------------------------------- trade (lanes and convoys)
  /** Lanes from each habitat to its cheapest neighbours. */
  laneDegree: 6,
  tradeK: 0.2,
  tradeProfit: 0.3,
  /** Trade weight halves at this estimated Δv (m/s). */
  tradeDvScale: 2000,
  /** Trade of a lane while its transfer window is closed, as a share of an open window's. */
  windowFloor: 0.25,
  /** Political factor of trade: same polity, allied or pact, neutral, embargoed. */
  rhoSame: 1,
  rhoAllied: 0.85,
  rhoNeutral: 0.5,
  rhoEmbargo: 0.08,
  /** A convoy sails when a lane's cargo backlog (trade units) reaches this. */
  convoyCargo: 400,
  merchantTimeWeight: 1,
  /** Merchant ships (market.ts): per settled habitat and at most; chance of a wreck per voyage, and of a sickness aboard. */
  merchantsPerHabitat: 0.25,
  merchantMax: 2000,
  merchantWreck: 0.003,
  merchantPlague: 0.3,

  // ---------------------------------------------------------------- polities (simple rules)
  /** A habitat this disloyal and restless may secede, taking disloyal neighbours along. */
  secedeLoyalty: 0.2,
  secedeChance: 0.04,
  /** Grievances (factions.ts): yearly fading; a habitat this aggrieved, or this disloyal, may found a faction (yearly chance). */
  grievanceFade: 0.35,
  factionGrievance: 0.3,
  factionLoyalty: 0.35,
  factionChance: 0.04,
  /** Habitats join a faction this aggrieved or disloyal, within this Δv of its seat (m/s); at least and at most so many. */
  factionJoin: 0.15,
  factionJoinLoyalty: 0.45,
  factionDv: 6000,
  factionMin: 3,
  factionMax: 16,
  /** A faction this disloyal may rise (yearly chance); with this many habitats it secedes, else it riots. */
  revoltLoyalty: 0.3,
  revoltChance: 0.3,
  factionRise: 4,
  /** Railgun relief (incidents.ts): donors keep this much of their need, fire within this Δv (m/s); relief this large is chronicled. */
  reliefKeep: 1.15,
  railDv: 4000,
  reliefNotable: 300_000,
  /** Yearly chance of a collision at a habitat of mean trade; deaths that make it to the chronicle. */
  collisionChance: 0.004,
  collisionNotable: 20_000,
  /** Share of its income a vassal pays its overlord each year. */
  tribute: 0.1,
  /** Small polities (≤ members) beside a much stronger friendly one may join it. */
  joinMembers: 2,
  joinChance: 0.01,

  // ---------------------------------------------------------------- people (milestone 3)
  /** Yearly mortality q(age) = mortA · exp(mortB · (age − 20)), plus mortBase. */
  mortBase: 0.002,
  mortA: 0.0008,
  mortB: 0.085,
  /** Children per year of a married couple of fertile age. */
  fertility: 0.14,
  /** Opinion memories fade with this half-life (years) unless they are grudges. */
  memoryHalfLife: 12,
  grudgeHalfLife: 60,
  // ---------------------------------------------------------------- war (milestone 4)
  /** Industry × √people per warship a realm can keep. */
  navyPerShip: 300,
  /** Weight of a day against a tonne of propellant when planning a war fleet's voyage. */
  fleetTimeWeight: 3,
  /** Years of truce after a peace. */
  truceYears: 15,
  /** War weariness per year (× (1 + habitats lost), / the realm's size); a side gives up near 1. */
  wearyRate: 0.05,
  maxWarYears: 30,
  /** Days an undefended habitat holds out (× (0.3 + integrity) × food; capitals × 1.5). */
  siegeDays: 240,
  // ---------------------------------------------------------------- information (milestone 5)
  /** Culture of a capital that keeps long-range transmitters (hears the system's radio). */
  radioCulture: 0.7,
  /** Half-life of a realm's trust in old news of a navy (years). */
  newsHalfYears: 1.5,
  /** Sensor range for drive plumes (AU, × the watching realm's tech). */
  sensorAU: 0.25,
  /** Days a planted rumour is believed against traders' news, and years between two plantings. */
  rumourHoldDays: 240,
  rumourYears: 8,
  // ---------------------------------------------------------------- baubles and plague (milestone 6)
  /** Δv (m/s) within which a habitat can watch a bauble. */
  watchDv: 1500,
  /** Culture a habitat needs to keep an observatory, and years of watching before a map is trusted. */
  watchCulture: 0.45,
  mapYears: 30,
  /** Confidence a realm needs to send an expedition, and that counts a bauble as mapped. */
  expeditionConf: 0.55,
  /** Days between two expeditions of one realm. */
  expeditionGap: 180,
  /** Yearly chance that a ruler shares a map with an ally. */
  mapShare: 0.08,
  mappedConf: 0.6,
  /** Cost of an expedition (years of the realm's income). */
  expeditionCost: 0.05,
  expeditionTimeWeight: 1,
  /** Chance that a field closing early traps the crew inside. */
  trapChance: 0.35,
  /** Yearly chance that a bauble wakes (flares, and its schedule changes). */
  wakeChance: 0.0003,
  /** Monthly chance that a blight spreads along a lane. */
  blightSpread: 0.012,
  /** Plague spread along a lane (× peak prevalence × 30 days × transmission), and the chance of a mutation. */
  plagueLane: 2,
  mutation: 0.03,
  // ---------------------------------------------------------------- war scale
  /** Years a realm keeps the peace after a war before it may declare another. */
  peaceYears: 10,
  /** Fewest habitats of a realm that goes to war out of ambition, and its believed edge in strength. */
  ambitionMembers: 6,
  ambitionRatio: 1.8,
  /** Base utility of declaring war. */
  warBase: -1.5,
  /** Weariness one side must reach before it accepts the other's peace offer. */
  acceptPeace: 0.7,
  /** Scale of the chance that a neighbour joins a war on its own account. */
  coalitionChance: 1,
  /** Most allies a ruler seeks. */
  maxAllies: 5,
  /** Chance that a realm whose habitats broke away (or whose throne was claimed) goes to war over it. */
  secessionWar: 0.35,
  successionWar: 0.6,
  /** Years between two dealings of a polity with the same neighbour. */
  dealYears: 8,
  /** Softmax temperature of council decisions (× trait modifiers). */
  temperature: 0.35,
  /** Monthly growth of a plot (× intrigue) and the chance a spymaster finds one (× intrigue). */
  plotGrowth: 0.02,
  plotDiscovery: 0.015,
  /** A succession with rival claimants splits a polity of at least this many habitats… */
  civilMinMembers: 4,
  /** …with this chance (× how divided the court is). */
  civilChance: 0.35,

  // Other actors (milestone 7).
  /** Monthly chance a habitat's faith yields to a neighbour's (× its devotion); yearly chance of a
   * prophet (per charismatic, zealous courtier), of persecution (per zealous ruler) and of a bauble cult. */
  conversion: 0.04,
  prophetChance: 0.0015,
  persecution: 0.05,
  cultChance: 0.0004,
  /** Guilds: yearly chance a realm grows one; their cut of a habitat's yield; yearly decay of their
   * wealth; interest; a debt of this many yearly incomes is a default; wealth (× the host's income)
   * that lets a guild take its home. */
  guildChance: 0.03,
  guildCut: 0.01,
  guildDecay: 0.05,
  loanInterest: 0.08,
  defaultIncomes: 3,
  companyWealth: 4,
  /** Outlaws: yearly chance a realm spawns a band (× unrest and defeat); their reach (m/s); monthly
   * chance of a raid; chance pirates take an expedition's haul; ships that make a confederacy. */
  bandChance: 0.03,
  raidDv: 2500,
  raidChance: 0.25,
  interceptChance: 0.15,
  confederacyShips: 25,
  /** Scholars: culture an academy needs; yearly chance a hostile ruler burns one (× hostility). AIs:
   * most over a history, and chance an expedition's haul holds a core, or a waking stirs one. */
  academyCulture: 0.6,
  academyMembers: 4,
  burnChance: 0.01,
  aiMax: 40,
  coreChance: 0.004,
  wakeCore: 0.3,
} as const;
