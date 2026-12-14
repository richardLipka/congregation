# Society, economy and history model

> **Superseded.** This yearly model was removed when the history engine became the one live world
> (history-engine-design.md, Milestone 10). Its ideas (goods and prices, merchants, factions, railgun
> relief, reputation) live on there; this document is kept as the record of the first model.

The Congregation is not empty. Before the game starts we simulate the history of the current
**Occupation**: a few surviving enclaves (*cradles*) relearn sail-craft and spread across the habitats
left by earlier Occupations. Some habitats prosper, some trade, some form alliances and fight wars, and
some fall to ruin. The same simulation keeps running once you play, so the world changes while you fly.

This document gives the model: the state, the yearly update and the parameters. It is meant to stay
small enough to reason about and to tune, and deterministic (seeded) so a world seed always produces the
same history. Code: `src/sim/society/`.

## 1. Scales and time

| Quantity            | Value                                                                    |
| ------------------- | ------------------------------------------------------------------------ |
| Step                | 1 year                                                                   |
| History before play | 600 years by default (`historyYears`), the game starts in that year      |
| Habitats            | all of them; baubles are sealed and never settled                        |
| Cradles             | 5 by default: spread across the disc, prefer large cylinders/swallowers   |
| Contact network     | each habitat links to its 6 nearest orbital neighbours + 1 long-range partner (within ±0.5 AU) |
| Habitats            | 10,000 by default; the past of the default world is stored (§10)         |

Ships are sunjammers: sail-driven and slow. A voyage between two habitats takes the brachistochrone
time for the current separation and the sail technology of the sender:

`τ = 2 √(d / a_s)`, with `a_s = 0.5 + 1.5·culture` mm/s².

So 1 AU takes about 0.6–1.1 years. Separation `d` comes from the exact ephemeris every year, so
habitats drift into and out of easy contact as their orbits phase (conjunction seasons matter for trade
and war). Contact strength between linked habitats is `w = 1 / (1 + (τ/τ₀)²)`, with `τ₀` = 0.6 yr.

## 2. Habitat state

| Variable         | Range    | Meaning                                                                       |
| ---------------- | -------- | ----------------------------------------------------------------------------- |
| `P`              | people   | population                                                                    |
| `capacity`       | people   | population at full restoration (from area and density, world generator)      |
| `integrity` Q    | 0–1      | how much of the ruined habitat has been restored; carrying capacity is `capacity·Q` |
| `agriculture` Ag | 0–1      | developed food production, relative to the habitat's potential                 |
| `industry` In    | 0–1      | developed manufacturing and shipyards                                         |
| `culture` Cu     | 0–1      | education, institutions, arts and technology (also sail technology)            |
| `wealth` W       | quoins/person | reserves; `finances = W / (W + W_ref)`                                   |
| `cooperation` Co | 0–1      | openness and trust: how readily it trades and allies                          |
| `trade` Tr       | 0–1      | trade openness: yearly trade value relative to its economy (EMA)              |
| `loyalty`        | 0–1      | attachment to its polity; low loyalty leads to secession                      |
| `polity`         | id       | who governs it                                                               |

The six **prosperity indices** shown in the game are Industry, Agriculture, Culture, Finances,
Cooperation and Trade, each 0–100. **Prosperity** is their weighted geometric mean (agriculture and
industry 20 % each, the other four 15 %), so a habitat cannot prosper on one strength alone.

### Potentials (what a habitat is good at)

Each type has a natural potential, scaled by sunlight `s = clamp(1 AU / r, 0.3, 1.6)`:

| Type      | Agriculture potential | Industry potential | Notes                                          |
| --------- | --------------------- | ------------------ | ---------------------------------------------- |
| Cylinder  | 0.9·s                 | 0.6                | mirrors and windows: farms                     |
| Swallower | 0.7·s                 | 0.75               | true-ish gravity, deep soil, power from the hole |
| Rock      | 0.4·s                 | 1.0                | raw material, foundries                        |
| Bauble    | –                     | –                  | sealed vaults; source of relics, never settled |

Outer habitats (r > 2.5 AU, beyond the frost line) have volatiles (ice, propellant) to sell; inner
ones have more sunlight for farms. This gives the Congregation a natural division of labour.

## 3. Yearly update of a habitat

1. **Development.** Effort `E = 0.03·(0.4 + Cu)·(1 − strain)`, where strain is the burden of war.
   Agriculture and industry move toward their potential:
   `Ag += E·wₐ·(potₐ − Ag)` and `In += E·wᵢ·(potᵢ − In)`. The weights `wₐ`, `wᵢ` come from the
   government type, and food shortage raises `wₐ`.
   Restoration: `Q += 0.015·In·(1 − Q)`. Artifacts held by the habitat (§7) raise the targets:
   a fusion lamp +0.2 agriculture potential, a forge swarm +0.2 industry, an archive core +0.12 culture
   target, a repair swarm 2.5× restoration.
2. **Food.** Self-sufficiency is `f = Ag / 0.45`. Imports from trade and railgun relief (§7) add to
   it, and `f_eff = min(1.2, f + imports + relief)`.
3. **Population (logistic).** `P += r·P·(1 − P/K)`, with `K = capacity·Q·min(1, f_eff)` and
   `r = 0.035·(0.6 + 0.4·Cu)`. If `P > K` the excess dies off or emigrates at 10 %/yr; when that is
   hunger (`f_eff < 1`) the starving habitat gains **grievance** (§6). War casualties, incidents and
   catastrophes come on top.
4. **Output and wealth.** Output per person is `y = (0.35·Ag + 0.65·In)·(0.6 + 0.6·Cu)`.
   `W += y·0.15 + tradeProfit − warSpending − 0.03·W`.
5. **Culture** drifts to `0.5·prosperity + 0.3·(best trade partner's culture) + 0.2·gov bias`, at
   2 %/yr, and loses 5 %/yr while the habitat is a war front.
6. **Cooperation** drifts to the government baseline, gains from trade and loses 10 %/yr at war.
7. **Loyalty** drifts to
   `0.75 + govBias + 0.5·(bond − 0.5) − 0.7·max(0, τ_capital − 0.45) − 0.4·|Cu − Cu_capital| + 0.3·(prosperity − 0.5) − 0.3·warWeariness − 0.6·grievance`.
   This is **cohesion by easy travel**. `bond` is the strongest contact `w` with a fellow member of the
   same polity this year, and `τ_capital` is the voyage time to the capital in years. A state holds
   together however large it is, as long as its worlds can reach each other and the capital easily
   (about 0.45 yr, which covers roughly 150–300 habitats at present sail technology). Worlds that drift
   out of easy reach as the orbits phase grow restless.

## 4. Trade

For each link `(i, j)` between settled habitats, per year:

`V = k_T · w_ij · c_ij · √(Y_i·Y_j) · Co_i · Co_j · ρ(polity_i, polity_j)`

* `Y = P·y` is economic size.
* `c_ij = 0.25 + |(Ag_i − In_i) − (Ag_j − In_j)|` is complementarity: a farm habitat and a foundry
  trade more than two farms.
* `ρ` = 1 within a polity, 0.9 between allies, 0.55 between neutrals and 0 between enemies (a blockade).

Each side earns profit `0.1·V`. Food flows from the side with more agriculture: it adds
`0.5·V/Y·(Ag_i − Ag_j)` to the importer's `f`. Culture diffuses along strong links. `Tr` is the EMA of
`ΣV / Y`. Trade volume also spawns visible **trade convoys** (sunjammers) on the map.

## 5. Settlement (spreading humans)

A settled habitat with `P/K > 0.3`, `In > 0.25` and enough wealth sends a colony expedition with
probability `0.25·(P/K − 0.3)` per year. It picks a target by sampling unsettled habitats within sail
range (by orbital radius, up to ~0.6 AU at the start and widening with culture) and scoring each by
`capacity·Q·potential·w`. The expedition carries `min(3 % of P, 30,000)` colonists, costs wealth, and
arrives after the voyage time `τ`. The target is reserved while the ship is in flight. The colony joins
the mother's polity, or becomes independent with a probability that grows once it lies beyond easy
reach of the capital, and with the government's laxity: `(0.005 + 0.15·max(0, τ_capital − 0.45))·laxity`.

At the start of the Occupation habitats are ruins: `Q` is drawn from 0.05–0.6 (cradles 0.8). New
colonists must restore them, so the best-preserved worlds fill first.

## 6. Polities, alliances and wars

A **polity** is a set of habitats with a capital, a government type, an ideology (a 2-vector) and
relations with other polities in contact.

| Government      | Trade | Aggression | Cooperation | Development bias       |
| --------------- | ----- | ---------- | ----------- | ---------------------- |
| Mercantile league | ++  | low        | high        | trade, finances        |
| Directorate     | +     | medium     | medium      | industry, culture      |
| Syndicate       | +     | medium     | low         | finances               |
| Creed           | –     | medium     | medium      | culture, loyalty       |
| Hegemony        | –     | high       | low         | industry, military     |
| Commonwealth    | +     | low        | high        | agriculture, loyalty   |

**Reputation between polities.** Every polity holds a directed **trust** `T[a→b]` and **suspicion**
`S[a→b]`, both 0–1, toward each polity it is in contact with. They are separate because a neighbour
can be trusted and still feared. Each year, for polities in contact, they move 10 % of the way to

* `T* = 0.05 + 0.6·tradeShare + 0.35·ideologySimilarity + 0.25·commonEnemy + 0.15·allied − 0.3·infamy_b`
* `S* = 0.2·borderFriction + 0.45·aggression_b + 0.25·(b stronger than a) + 0.3·(1 − similarity) + 0.35·infamy_b + 0.5·atWar − 0.25·tradeShare`

with noise. Out of contact, both fade by 2 %/yr, and the dead are forgotten. `relation(a, b)` (shown
in the UI) is mean trust minus mean suspicion.

**Infamy** is a polity's reputation with everyone. It rises by 0.3 for starting a war, 0.1 for breaking
an alliance and 0.02 per conquered habitat, and decays 3 %/yr. Shocks act at once: the victim of an
attack trusts the aggressor at a fifth of the old value and suspects it at 0.95, and the victim's allies
grow more suspicious too.

* **Alliance** when both trust each other above 0.55, neither suspects the other above 0.4, and both
  governments cooperate. It breaks when trust falls below 0.3 or suspicion rises above 0.55. The side
  that trusted less broke faith: it gains infamy and loses half of the other's trust.
* **War** is considered by a side that suspects the other above 0.7 while trusting it below 0.25, if it
  is strong enough with its allies: `power_A / power_B > 1.25 − 0.4·aggression`. The chance is
  `5 %·(0.5 + aggression)` per year, and a 20-year truce follows any peace (peace cuts suspicion by 40 %;
  trust must be rebuilt). Allies with a good relation to the attacked side join.
* **Blocs** ("communities") are connected groups of three or more allied polities. The chronicle lists
  them with their combined weight and the mean trust between members.
* **Power** of a habitat is `√P·(0.3 + In)·(0.5 + finances)`. A polity's power is the sum over its
  members, with members far from the front counting less.
* **Fighting** (yearly): front habitats are linked members of opposing sides. Fronts lose 1–3 % of
  population, industry and integrity, and both sides spend 6 % of wealth. Each front habitat of the
  weaker side is captured with probability `0.12·(ratio − 1)·exp(−far/0.15)`, where `far` is how many
  voyage years the habitat lies beyond the winner's easy reach (0.45 yr from its capital). Force is hard
  to project, so a great power cannot simply reconquer every breakaway on the far side of the
  Congregation. A capture changes the habitat's polity and loyalty, raises the loser's suspicion of the
  winner and adds to the winner's infamy.
* **Peace** comes when war weariness (losses plus spending) passes a threshold that depends on the
  government. Terms are tribute from the loser, captured habitats kept, and a truce.
* **Grievance and factions** (`factionStep`). Events leave each habitat a **grievance** against its own
  polity, with a cause: famine (starving with no relief), plague deaths, war (fronts, conquest), neglect
  (a collision with one of its own ships), solar flares. Grievance fades 15 %/yr and costs loyalty.
  A habitat with grievance ≥ 0.35 may found a **faction** (5 %/yr); one that is merely disloyal
  (loyalty < 0.2, a remote world) does so at a third of that rate, with the cause "distance".
  - **One sunjammer flight.** A faction recruits the aggrieved (grievance ≥ 0.2) and disloyal
    (loyalty < 0.35) habitats of its polity that lie within **one sunjammer flight (0.45 yr) of its
    seat**, found by a spatial search of current positions: a polity's worlds are interleaved with
    others', so the contact network alone would miss them. Every year, members that have drifted
    beyond one flight (orbits phase), changed hands or been reconciled leave. A faction needs three
    habitats to form; one that dwindles below two is gone.
  - **Government response.** A cooperative government buys peace (concessions cut members'
    grievance); an aggressive one cracks down (grievance falls, loyalty too).
  - **Rising.** A faction of at least 5 habitats whose members' mean loyalty is below 0.25 rises with
    3 %/yr and **secedes** as a new polity (mutated government; parent and rebels suspect each
    other; an aggressive parent not already in two wars may start a civil war). A smaller one only
    riots, which kills 1 % and vents some loyalty. A faction whose grievances are met dissolves.
  - **Foreign backing.** A rival polity in contact that deeply distrusts the faction's government may
    secretly back it. When the faction rises, the backer is revealed: the new state trusts it and
    allies with it, the old one suspects it (+0.25) and the backer gains infamy.
* **Union and federation**: a polity may join an ally at least 1.5 times its size when they trust each
  other (> 0.65), suspect little (< 0.2) and are within easy reach of each other (many strong links
  relative to the smaller one's size). Tiny states (≤ 8 habitats) may shelter with a friendly neighbour
  under looser conditions, without a formal alliance. Large cohesive states therefore grow peacefully as
  well as by conquest.
* **Busy states:** a polity already fighting two wars starts no new one (allies can still drag it in).
* A polity with no habitats left is **extinct**.

**Catastrophes** strike rarely (3 per 100,000 habitat-years): spin-bearing or air-plant failure, or
swallower instability. They kill 30–100 % of the population and wreck integrity. Habitats can be lost
again, becoming ruins for later exploration.

## 7. Incidents, epidemics and railgun relief

Every year brings accidents and windfalls (`incidentsStep`). They are the raw material of trust
between polities and of grievance within them, and they fill each habitat's own history.

| Incident | Rate | Effect | Trust and grievance |
| -------- | ---- | ------ | ------------------- |
| **Solar flare** | 15 %/yr | strength `m` log-uniform 0.003–0.1; a habitat at `r` AU loses `m/r²·(1.2 − 0.7·Q)` of its people (≤ 80 %), twice that share of its crops, and some integrity | flare grievance; crop loss leads to famine and relief |
| **Collision** | 4·10⁻⁴ per habitat-year × traffic / mean traffic | a sunjammer from a trading partner (chosen by traffic) strikes: 0.5–10.5 % dead, 3–23 % integrity | foreign ship: victim suspects its polity (+0.05–0.25); a cooperative or friendly polity pays reparations and keeps some trust, otherwise more suspicion. Home ship: neglect grievance |
| **Hydroponic collapse** | 10⁻³·(1.3 − Cu) per habitat-year | agriculture falls to 15–45 % | famine unless relieved |
| **Bauble cracked** | 1.2·10⁻³·(Cu·In of the best settled neighbour) per sealed bauble-year | +1 exotic stock, wealth, culture; an artifact half the time | allies' trust +0.03, others' suspicion +0.04 (envy) |
| **Equipment found** | 1.5·10⁻⁴·(1 − Q)·(0.3 + In) per habitat-year | an artifact from an earlier Occupation in the unrestored sections | — |
| **Epidemic** | 5 %/yr | see below | importers suspect exporters' polities (+0.04); plague grievance |

**Artifacts** are named (the Weeping Lamp, the Ninth Codex…), have a kind and an effect (§3), and keep
a list of the polities that have held them. When a habitat is captured, each artifact there is carried
off to the victor's capital with 40 % chance, which the loser resents (+0.1 suspicion).

**Epidemics** start at a crowded, busy port and **ride the sunjammer routes**. Each year a sick
habitat infects a partner with probability `1 − exp(−0.9·infectivity·prevalence·V/V̄)`, where `V` is
the trade volume of the link (the merchant flights between them) relative to the mean, times
`(1 − immunity)`. Enemies do not trade, so war is a quarantine. A habitat is sick for three years
(prevalence 0.3, 0.5, 0.2), losing `prevalence·lethality·(1.3 − Cu)` of its people each year, then
immune (0.9, fading 4 %/yr); survivors of one epidemic never catch it again. Infectivity attenuates
15 %/yr, so an epidemic burns out after 10–30 years, typically reaching tens to a thousand habitats.
In play the merchant fleet carries the disease explicitly: a ship leaving a sick port is infected with
the port's prevalence, and on arrival infects the port with chance `0.5·infectivity·(1 − immunity)`.

**Railgun relief.** A habitat short of food by more than a tenth of its need is supplied by contact
neighbours **of its own polity or an allied one** within railgun range (0.35 AU, current distance),
which fire cargo containers of food from their surplus beyond 115 % of their own need (each gives at
most half its surplus). Help from home raises loyalty; help across borders raises the receiver's trust
in the donor in proportion to the share of its people fed. Near the start of play the largest
shipments appear on the map as container streams (amber) flying at 25 km/s.



## 8. Economy for play (Phase 4)

* **Quoins** are the currency, and polity wealth `W` is counted in them.
* **Goods:** 84 kinds in seven categories of twelve (`src/sim/society/goods.ts`): provisions (grain
  meal, tank fish, kaf beans…), manufactures (bench fabricators, spin bearings, medical kits…),
  volatiles (water ice, helium-3, xenon…), luxuries (spun silk, art glass, music recordings…), exotics
  (bauble shards, lattice crystals, phantom-weave cloth, relic engines…), **ship parts** (sail film,
  rigging cable, spars, winches, hull patches, launch ion motors and fuel cells, airlocks, vacuum suits,
  gyros, flare shielding, sighting instruments) and **bones**: the skulls of long-dead aliens through
  which a trained bone-reader hears other bones across the void, from a splinter bone (0.1 AU) to a
  deep-listener skull (10 AU). Each bone carries its reach, ready for the rumour system (news that
  travels by bone as well as by ship). The category sets the base price and the broad supply and demand
  of a habitat:

  | Commodity | Supply                     | Demand              |
  | --------- | -------------------------- | ------------------- |
  | Food      | `Ag·potₐ·P`                | `0.45·P`            |
  | Goods     | `In·P`                     | `0.5·P·(0.5 + Cu)`  |
  | Volatiles | rocks and frost-line habitats | ship traffic, industry |
  | Luxuries  | `Cu·P`                     | `W·P`               |
  | Exotics   | sealed and cracked baubles nearby, finds | `Cu·W·P`  |
  | Ship parts | industry with learning    | sunjammer traffic (trade openness) |
  | Bones     | ruins, cracked baubles, finds | the learned and rich |

  Each good then has a value (0.5–3× the category base) and a **source**: farms, foundries, culture,
  inner or outer orbits, a habitat kind (rock, cylinder, swallower), baubles or relics. A habitat that
  makes a good offers up to 1.7× its category's supply of it; one that does not, 0.3×.
* **Prices** are `p = base·value·(demand/(supply·made))^0.5`, clamped to ¼–4×, then pulled toward the
  base price by trade openness (arbitrage). The spread between neighbours is the player's profit.
* **Information lag:** markets are known at a distance only through ships and signals. Prices seen
  from afar are as old as the light delay (minutes to an hour), and news of wars travels with ships.
* **Market feedback:** merchant ships buying a good raise its local price and selling lowers it
  (`price·exp(−shift)`, with shifts relaxing over about 0.2 yr). The fleet therefore keeps neighbouring
  markets roughly level, and the remaining spreads are opportunities.
* **Player hooks:** contracts (deliver colonists, food or relics), escorting convoys, running
  blockades and selling to the side at war, all weighed against the player's reputation (§8).

## 9. The player's reputation

The player has the same two numbers with every polity: **trust** and **suspicion**
(`src/sim/society/reputation.ts`).

* **Baseline:** the polity governing the home port is the player's flag. Its own people trust the player
  (0.7 trust, 0.05 suspicion). Other polities pass on half of their trust and suspicion of the flag
  (`0.25 + 0.5·T`, `0.1 + 0.5·S`), and treat the ship as an enemy (suspicion ≥ 0.8) while at war with it.
* **Deeds** add offsets that fade with a 3-year time constant. Docking earns 0.04 of the host's trust,
  but every polity at war with the host grows 0.06 more suspicious of a ship that trades with its enemy.
* **Standing** labels from `trust − suspicion`: Honoured (> 0.4), Trusted (> 0.15), Tolerated
  (> −0.15), Suspected, and Unwelcome when suspicion exceeds trust by more than 0.45. Unwelcome ports
  refuse docking, through the ship controller's dock guard.

## 10. The merchant fleet and visible traffic

About **1500 named sunjammers** live in the present (`src/sim/society/fleet.ts`). Each has a flag, a home
port, a hold of 200–4000 t and a sail of 0.6–1.6 mm/s². Home ports are drawn in proportion to
`√P·(0.2 + In + trade)`. Docked, a ship samples 16 settled habitats that are near it *now* (a spatial
grid of current positions, refreshed every 5 days) plus its home. It skips ports at war with its flag,
ports that suspect its flag much more than they trust it, and runs longer than easy reach (0.45 yr). Then
it picks the good and destination with the best `margin·units / voyage days`, with a slight bias
toward home. Bulk goods fill the hold; luxuries come in lots of at most 300 t and exotics 30 t, and a
lot of 150 t of luxuries or 15 t of exotics moves a price as much as 1000 t of bulk goods (ship parts
come in lots of up to 400 t, bones by the handful). With nothing worth carrying it sails home in ballast
or waits. It stays 4–20 days in port. Its sails, rigging and launch **wear** by 0.6 per year of
sailing; in port, a ship worn by a quarter or more refits with ship parts (3 % of its hold per unit of
wear, mostly sail film and rigging), which raises their local price. Each ship has a named captain.
A ship whose state falls sails under the flag of its port.

Merchant voyages, colony ships and war fleets are **voyages** `{from, to, depart, arrive, kind}`. The
map draws them on ballistic transfer arcs, using the Lambert solution for the voyage, as the mean path of
the sunjammer. Merchants can be clicked for their own panel. Later (Phase 5) they become real ships with
sensor signatures that can be intercepted.

## 11. Stored history

Speed does not matter at startup, because a world's past is computed once and shipped with the game:

* `npm run pregen` (`tools/pregenerate.mjs`, run through Vite's SSR loader) runs the full history,
  launches the fleet half a year before play, sails it to t = 0, and writes
  `public/worlds/w{seed}-{count}.json`. That is about 13 MB, or 4 MB gzipped, for 10,000 habitats, and
  takes about 10 s (the legends of §14 add about 4 MB).
* The file holds the society snapshot (typed arrays in base64, polities, wars, events, trust and
  suspicion, alliances, truces, RNG state, yearly statistics) and the fleet snapshot. A world checksum
  ensures a history is only applied to its own world.
* The past is queryable. Every change of a habitat's polity is logged as `[year, habitat, polity]`, so
  `ownersAt(year)` rebuilds the political map of any year. Yearly totals and per-polity series feed the
  timeline. Ordinary settlements are not logged as events; `settled[]` and `founder[]` record them and
  `eventsOf()` recreates the line. Minor incidents (collisions, hydroponic failures, flares, the arrival
  of an epidemic, the end of a famine, riots) go to a compact ledger of `[year, habitat, kind, value,
  other, extra]` rows, which `eventsOf()` turns into lines of the habitat's history, with the name the
  habitat bore that year. Epidemics, factions (living ones, those
  that seceded or grew to five habitats) and artifacts with their owners are stored too.
* The game fetches the file for its seed and count. Worlds without one (any other `?seed=` or
  `?count=`) simulate their history in the browser in slices, then launch the fleet. The result is
  identical, because the simulation is deterministic.

## 12. Tuning knobs

All rates live in `src/sim/society/params.ts`. The unit tests check that the model behaves well for
several seeds:

* 60–95 % of settleable habitats are settled by the start of play;
* several polities survive, with alliances and at least one war in the history;
* populations stay within capacity and are never NaN;
* the history of a 3,000-habitat world takes a few seconds;
* restoring a snapshot continues exactly as the original would, and the fleet is deterministic.

Typical result for 10,000 habitats after 600 years: about 90 % of settleable habitats settled, about
2 bn people, 900–1050 living polities, and 1,500–2,500 wars in the chronicle (most of them small; no
polity fights more than about five at once). States are now held to what one sunjammer flight can keep
together: the largest hold 250–400 habitats, followed by many of 80–150, many small states and
hundreds of one-world remnants. About 550–600 factions have risen and seceded (a quarter backed by a
rival), and some 230 stir at the start of play. About 20–30 epidemics, 100–140 artifacts and 70–90
cracked baubles are remembered. About 1300 of the 1500 merchants are under sail at any time. The
legends (§14) hold about 7,000 notable people (4,600 heads of state, 2,200 faction leaders, and
claimants, captains, admirals, physicians, bauble-breakers and restorers), about 2,000 famines (some
130 of them great and named) and 75 flares, about 230 renamed habitats, some 25 contested successions
that raised a faction, and a few dozen wars of vengeance.

## 13. What you see in the game

* **Habitat panel → Society:** polity and government, population and restoration, when and from where it
  was settled, loyalty, war and alliance status, the six indices and prosperity as bars, local market
  market (the four goods it sells cheapest and buys dearest, all 84 on request), its affairs (epidemic,
  faction membership, grievance, railgun relief received or sent, artifacts held) and the habitat's own
  history, including minor incidents. Its legend: the epithet its history earned, its former names,
  a chart of its people by decade (click a decade to see the political map of that year), its most
  notable events and its people of note (click one for their deeds). Under the polity: its epithet,
  its head of state and the grudge it holds most strongly. A bauble's panel says whether it has been
  cracked.
* **Habitat panel → your standing** with the habitat's polity, and the merchants in port or inbound.
* **Map colours (M):** by type, by polity, by prosperity, by your standing, or by plague (sick,
  recovered, untouched). The political view uses
  at most three hues: with a habitat selected they show its polity, its allies and its enemies; otherwise
  the three largest polities. Everything else is "other" grey, so the colours stay distinguishable. The
  standing view is a diverging scale from Unwelcome (orange) through Tolerated (grey) to Honoured
  (blue).
* **Chronicle (H):**
  - Polities: the living polities with their infamy and your standing.
  - Blocs.
  - Wars: every war with its sides, cause, captures, dead and outcome.
  - Factions: those stirring now (cause, size, seat) and those that seceded, with their backers.
  - Epidemics: every epidemic with its origin, reach, dead and lethality.
  - Disasters: the great famines (years, habitats, dead, the polities whose railguns fed the hungry)
    and every solar flare.
  - Artifacts: where each was found, where it is now and how many polities have held it.
  - People: the notable people, living heads of large states first, filterable by role.
  - Timeline: charts of population, polities, the largest state, wars, sick habitats and factions. A year slider, or a click on a
    chart, shows the political map as it was in that year.
  - History: a filterable list of major events.

  Clicking a polity flies to its capital.
* **Traffic:** merchants (grey-blue), colony ships (white), war fleets (red) and railgun food
  containers (amber) move along their transfer arcs with a short trail. Click a merchant for its flag,
  route, captain, cargo (tonnes of which good), the wear of its rigging and what it has spent on parts,
any disease it carries, and its ledger.

## 14. Legends: people, collections, wrongs and records

Following *Dwarf Fortress* (docs/dwarf-fortress-analysis.md, suggestions A and B), the history keeps
the material of stories, not just statistics (`src/sim/society/chronicle.ts` and the "Legends" part of
`society.ts`). Every line of a habitat's history names a cause and, where there is one, an agent.

* **Notable people.** A few thousand named people, not millions: the head of every polity (founders of
  cradles and colonies, and their successors), faction leaders once a faction counts five habitats,
  claimants, the captains of sunjammers that ram a habitat, admirals who win a war of three or more
  captures, physicians honoured when a large epidemic burns out, bauble-breakers and restorers who find
  artifacts. Each has a birth year, a span (58–98 years), a home habitat, a role, an office with its
  years and up to eight deeds. A head earns an epithet when leaving office: the Conqueror (8 or more
  captures, twice the losses), the Unlucky, the Warlike (5 wars started), the Great (doubled the state),
  the Long-Reigning (45 years), the Brief.
* **Succession.** When a head dies of age or falls with the capital (a 40 % chance when the capital is
  taken), an heir succeeds; in syndicates and hegemonies the office passes within the family. In a
  state of six or more habitats a succession may be contested (chance 0.25·(1 + war weariness), ×1.3
  where the office is hereditary). A claimant then appears on the state's most restless habitat; the
  claim aggrieves the restless within one flight of it (grievance 0.35·(1.2 − loyalty), cause
  "succession"), who raise a faction named for the claimant's house ("the Marrow Partisans"). If that
  faction secedes, the claimant is proclaimed head of the new state. Successions of states of ten or
  more habitats are chronicled.
* **Remembered wrongs (grudges).** A polity remembers specific wrongs against another, each with a
  weight that fades 3 % a year: a ramming left unpaid (0.25–0.75), a habitat taken (0.2) or the capital
  taken (0.7), an artifact carried off (0.5), an epidemic their ships brought (0.1), a broken alliance
  (0.4), a rebellion (0.5), a rival's hand in a rising (0.6), defeat in a war (0.2–0.7). A polity keeps
  its five strongest. When it considers war against the polity it holds a grudge against, the grudge
  adds `0.3·weight` to its suspicion and takes as much from its trust, and the war is fought "to avenge"
  that wrong. Retaking a lost habitat, or winning a war of vengeance, avenges it. Every other war gets a
  cause from the situation: the defender's infamy, heresy (creeds), fear of a stronger power, ideals too
  far apart, dominion (hegemonies), markets (leagues and syndicates) or contested lanes.
* **Grievances with causes.** A habitat's main grievance (§6) now remembers its wrong: the famine, the
  epidemic, the war, the flare, the unpunished wreck or the claim behind it. A faction keeps the wrong
  that started it, and its rising says so ("rises over the Lean Years of Wenlidell").
* **Event collections.** Famines are collections like wars and epidemics. A habitat whose people starve
  (at least 50 dead and 0.2 % of its people in a year) joins the famine of a starving neighbour or
  starts one; the famine records its cause (failed gardens, war, an epidemic), its habitats, its dead
  and the polities and habitats whose railguns fed the hungry. It ends after two years without
  starvation. A famine with 50,000 dead or four habitats is named ("the Lean Years of Wenlidell", "the
  Dark Gardens of…") and chronicled. Each solar flare is a collection too ("the Great Flare of 412",
  "the Burning of 455" when it kills 30 % somewhere).
* **Renaming.** A conqueror renames a taken habitat with a 30 % chance, grafting the first syllable of
  its own capital onto the old name ("Wenlidell" taken by Dunmar becomes "Dunlidell"), or restores the
  habitat's first name if it founded it. Old lines of the history keep the name of their year, and the
  panel lists former names with their years.
* **Decadal records.** Every tenth year each settled habitat's population (one byte on a log scale,
  about 9 % per step), restoration, prosperity, agriculture and industry are stored (8 bytes per habitat
  and decade, about 1.5 MB for 10,000 habitats). The panel draws its rise and fall and names its height.
* **Significance and epithets.** Each event is scored by how much it changed the habitat: a cradle (2),
  a secession it led (1.3), a capture (1.2), a catastrophe (0.6 + 2·share), a cracked bauble, an
  artifact, a renaming, and deaths as a share of its people for flares, famines, plague and collisions.
  The top three (score ≥ 0.6) are its notable events. Epithets come from the same history: the Cradle,
  the Twice- and Thrice-Taken, the Much-Conquered, Mother of Worlds (25 colonies), the Fruitful, the
  Scorched (a flare killed a quarter), the Starveling, the Plague Port, the Fevered, Bauble-breaker, the
  Reliquary (two artifacts), the Rebel, of Many Names, the Wreck-Scarred, the Unbroken. Polities earn
  epithets from their deeds: the Conquering, the Faithless, the Warlike, the Bountiful (a million
  foreigners fed by railgun), the Diminished, the Unforgiving, the Ancient.

