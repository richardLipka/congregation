# History engine: 800 years of the Occupation, day by day

Design for a new offline simulation that writes the history of the current Occupation. It covers 800
years at a daily step, with every ship flying a real transfer between real orbits. Leaders with traits
run their polities. Baubles open on hidden cycles that polities learn over decades, and mining them
brings wealth, power, plague and disaster. The game replays that history at any speed, jumps between
epochs, and lets the player start in any year.

This replaces the yearly model of [society-model.md](society-model.md) as the source of the past. That
model keeps running live play until the new engine's light mode (§13) takes over. Its ideas carry over:
habitat potentials, goods and prices, factions, legends, reputation.

Decisions taken with the author (December 2026):

| Area | Decision |
|---|---|
| Engine | New offline engine in Node, daily step; may run overnight; output in the hundreds of MB, loaded in chunks |
| Game | Replays the history with speed control and epoch jumps; the player can start in any year |
| Leaders | Traits, personal goals, opinions and memory; courts with heirs, advisers and plotting rivals |
| Settlement | A few cradle habitats; colony ships fly real transfers |
| War | Warships fly real transfers; battles and sieges resolved by a battle model |
| News | Leaders act on what they know; radio is fast but limited (§7); goods, people and proof go by ship; bone links are instant |
| Baubles | Hidden schedules of overlapping cycles plus drift; observers narrow each polity's model; pattern maps are secrets |
| Finds | Exotic materials, ghost tech, forgotten technology, exotic weapons, cloaking, strange plants (food, life-extending drugs, mind-altering), bones for faster-than-light links, AI cores, charts |
| Dangers | Plagues and blights, trapped crews, eruptions, waking baubles, hostile AIs |
| Other actors | Faiths and cults, guilds and companies, pirates and outcasts, scholars and pattern-keepers, slave hunters, AI systems of earlier Occupations |
| Replay | Map at any date, leaders and dynasties, bauble atlas, charts linked to the chronicle |
| Settlement pace | Set by the economy, not by a target curve. Collapses and crashes empty habitats, and outlying ones are harder to resettle, so a frontier persists |
| Population | No target: whatever the model gives, flagged only when absurd |
| Trade records | Larger convoys are recorded as ships on their real arcs; all trade is kept as yearly totals per lane |
| Rumours | Both honest errors (growing with distance and the age of news) and lies planted on purpose by treacherous rulers and spymasters |
| Knowledge in the replay | With a realm in focus, a "their view" switch colours the map by what that realm believed on that day, fading what it had not heard of lately |
| Lasting frontier | Left to milestone 6: plagues, blights and bauble disasters empty habitats late in the history |
| War scale | Fewer, bigger wars: fewer declarations, more coalitions, longer wars between large realms, so wars read as eras |

---

## 1. Scale and budget

| Quantity | Value |
|---|---|
| Span | 800 years = 292,200 days |
| Habitats | 10,000 (default world, seed 13): about 3,400 cylinders, 3,000 rocks, 2,500 swallowers, 1,100 baubles |
| Ships in flight | peaks of 5,000–20,000 (merchants, colonists, fleets, miners, couriers, pirates) |
| Voyages over the history | about 2–4 million |
| Named people | about 200,000–500,000 over the history (leaders, courts, admirals, captains, scholars, prophets, guild masters, pirate and hunter chiefs, miners of note) |
| Run time | target 2–8 h on a desktop (worker threads); hard limit one night |
| Output | target ≤ 500 MB for what is deployed (GitHub Pages: 1 GB per site, 100 MB per file); the full run may keep more locally |

The daily step does not mean daily work for everything. Most of the state changes on its own cadence,
and the daily loop only touches what is due (§3). Per simulated day the budget is about 0.1 s
(8 h ÷ 292,200 days).

Because the light time across the system is at most about an hour, light lag does not matter at a daily
step. What does matter is who can hear what, and what must travel by ship (§7).

## 2. Architecture

```
src/hist/              the engine: pure TypeScript, no DOM; runs in Node (offline) and in a worker (light mode)
  clock.ts             day counter, calendar (Occupation year/day), event queue (binary heap by day)
  state.ts             the world state: typed arrays per habitat, tables of polities, people, ships…
  physics/             ephemeris (reuses src/sim/ephemeris), transfer service (Lambert + sail budget), conics
  habitat/             demography, economy, goods, plague (SEIR), blights
  people/              people, traits, opinions, memories, courts, succession, aging
  polity/              government, laws, council decisions, diplomacy, war
  ships/               voyages: plan, depart, arrive, intercept, lose
  baubles/             hidden cycles, observation, belief models, expeditions, deposits, finds, dangers
  actors/              faiths, guilds, scholars, pirates, slave hunters, AI systems
  info/                knowledge stores, radio, couriers, bone links
  record/              output writers: keyframes, layers, voyages, events, people, beliefs
tools/history.mjs      offline runner: seed, years, worker pool, progress, health report (§12)
public/history/<world>/ output chunks the game loads (§11)
src/ui/replay/         replay mode: timeline, speed, epoch jumps, dynasty, atlas and chart views
```

The engine is deterministic. One seed gives one history, whatever the number of worker threads. Every
random draw comes from a seeded stream keyed by (system, entity, day). Results from workers are merged
in request order, never in completion order.

Parallel work goes to a pool of worker threads, using only pure functions of a frozen input. That covers
transfer planning, the monthly habitat economy (one shard of habitats per worker) and belief updates.
Decisions, diplomacy and events stay on the main thread, in a fixed order.

## 3. The daily loop

Each day:

1. **Pop due events** from the queue in (day, priority, sequence) order: arrivals, departures, bauble
   openings and closings, battles, births and deaths, news deliveries, scheduled decisions.
2. **Habitats due this day**: each habitat updates monthly, staggered by `id mod 30` so the load is even.
   The update covers demography, production, consumption, prices, unrest, faith shares and guild
   holdings.
3. **Epidemics and blights**: a daily SEIR step, only for habitats with an active outbreak (§9.4).
4. **Councils due this day**: each polity holds a council monthly, staggered, plus at once when urgent
   news arrives. This is where its leader decides (§5).
5. **Other actors due this day**, on monthly cadences: guilds, faiths, scholars, pirates, hunters, AIs.
6. **Ships**: nothing to do between events. Positions are analytic along stored conics (§4).
7. **Records**: monthly map layers, event rows as they happen, a yearly keyframe (§11).

Yearly work runs on the first day of the year: aging and health of people, records and statistics, and
the slow drift of bauble cycles.

## 4. Physics: ships and transfers

Every voyage is a real transfer between two moving bodies:

- **Planning**: the transfer service searches departure date × flight time on a coarse grid (about 16 × 12
  cells around the reach estimate's window), solving Lambert for each cell. It costs each cell with the
  sail budget of `sailBudget.ts`, for the ship's design and drive policy (sail first for merchants and
  colonists, ion + sail for fleets and couriers). It picks by the actor's priority: cheapest, fastest or
  balanced. About 200 Lambert solutions per plan, a few milliseconds.
- **Flight record**: departure day, arrival day, the transfer conic (Keplerian elements of the coast
  arc), Δv, propellant and sail share. Between events the ship is on that conic, so its position at any
  instant is analytic. The replay draws traffic from these records without integrating anything.
- **Finite burns**: the departure and arrival arcs (the sail-first spreading of §4 of
  [navigation-sails.md](navigation-sails.md)) are represented by their duration, not integrated. Full
  low-thrust guidance (`autopilot.ts`) stays reserved for the player's ship. A sample of history voyages is
  flown with it in the health report to check that the planner's estimates hold.
- **Reach**: `reach.ts` gives every actor its graph of reachable ports and refuelling stops. It is
  recomputed when a fleet's design or a port's status changes, and cached per design class.
- **Ship designs**: from `ShipDesign` (hull, sail area and film, power plant, tanks). Exotic materials
  and forgotten technology improve the film density, the specific power and the specific impulse, so
  better tech literally reaches further.
- **Interception**: possible only against a known trajectory (a detected fleet, a predictable merchant,
  a bauble expedition whose window is known). The interceptor plans a Lambert transfer to the target's
  conic at a chosen point, so pirates hunt along lanes and timed routes, and cloaked ships cannot be
  hunted.

## 5. People and leaders

### 5.1 People

Only notable people are individuals: rulers and their courts, heirs, admirals, captains of note,
scholars, prophets, guild masters, pirate and hunter chiefs, AI speakers, and miners who survived
something. Everyone else is a habitat's population, in age cohorts.

A person has:

| Field | Notes |
|---|---|
| Identity | name, birth day and habitat, family (parents, spouse, children), dynasty, faith |
| Age and health | yearly mortality by age; illness from epidemics; life-extending drugs (§9.3) slow aging and bring dependence |
| Skills | diplomacy, martial, stewardship, intrigue, learning (0–20), grown by roles and education |
| Traits | 3–5 from the catalogue below, some inherited, some acquired by events (scarred, zealot, drug-bound) |
| Goals | 1–3 active goals (§5.3) |
| Opinions | of other people, −100…100: base from traits and faith, plus memories that decay |
| Memories | typed records ("killed my brother", "saved my habitat", "broke a treaty") with weight and half-life; grudges are memories with long half-lives |
| Office | ruler, heir, chancellor, admiral, spymaster, pattern-keeper, high priest, guild master, captain… |
| Knowledge | what they know, as references into their polity's knowledge store plus private secrets (§7) |

### 5.2 Traits

About 24 traits in opposed pairs and singles, each a set of weights on decision considerations (§5.4):

| Trait | Leans toward |
|---|---|
| Ambitious / Content | expansion, office-seeking; keeping what is held |
| Bold / Cautious | war and risky expeditions; defence, observation before mining |
| Cruel / Merciful | sacking, purges, slavery; amnesty, relief |
| Honourable / Treacherous | keeping treaties; breaking them when it pays |
| Greedy / Generous | taxes, monopolies, mining; relief, gifts, alliances |
| Zealous / Cynical | faith goals, holy wars, bans; pragmatism |
| Curious / Traditional | scholars, forgotten tech, baubles; old laws, suspicion of novelty |
| Paranoid / Trusting | spies, purges, distrust of news; open diplomacy |
| Wrathful / Patient | vengeance wars on grudges; waiting for windows |
| Charismatic | stronger opinions and recruitment |
| Sickly / Robust | health |
| Scarred (acquired) | after battle or disaster: Bold or Cautious drift |
| Drug-bound (acquired) | life extension at a price: needs supply, may wage war for it |
| Bone-touched (acquired) | after long bone use: visions, faith drift, sometimes madness |

### 5.3 Goals

A leader keeps 1–3 goals, chosen at accession and when circumstances change. The choice is weighted by
traits and the state of the polity:

- **Conquer** a named habitat or polity (Ambitious, Wrathful; grudges).
- **Secure** borders, a lane, a supply (Cautious).
- **Enrich**: a monopoly, a mining concession, a trade route (Greedy).
- **Master a bauble**: map its cycle, then mine it (Curious, Greedy).
- **Avenge** a grudge (Wrathful).
- **Spread the faith**, or **purge** a heresy (Zealous).
- **Found a dynasty**: secure an heir and win legitimacy (most rulers).
- **Prolong life**: secure the life-extending drug (old or Drug-bound rulers).
- **Abolish slavery**, or **profit from it** (Merciful; Cruel and Greedy).
- **Unite** a bloc (Charismatic, Ambitious).

### 5.4 Decisions

At each council the ruler, advised by the court, chooses at most one or two major actions and any number
of minor ones from a catalogue. Each action has:

- **Preconditions**: what the polity knows, its resources, its laws.
- **Value terms**: expected gain in wealth, security, legitimacy, faith, knowledge and goal progress,
  each estimated from the polity's knowledge, not the true state.
- **Risk terms**: losses, war risk, plague risk, the variance of the outcome.

Utility = Σ value·w_value(traits, goals) − Σ risk·w_risk(Bold/Cautious) + opinion terms (toward the
target's leader) + adviser influence (each adviser pushes their own preference in proportion to the
ruler's opinion of them and their skill). The choice is a softmax over utilities, with a temperature
that is low for Cautious rulers and high for Bold or mad ones. That gives characterful, not optimal,
play.

Action catalogue (major actions, which start long processes):

| Group | Actions |
|---|---|
| Expansion | send colonists; claim a habitat; buy a habitat; vassalise |
| Diplomacy | propose alliance, truce, marriage, trade pact, non-aggression; demand tribute; insult; break a treaty |
| War | mobilise; strike (plan a fleet transfer, §6); blockade; sue for peace; hire pirates (letters of marque) |
| Baubles | post observers; buy, steal or trade a pattern map; license or ban mining; send an expedition (§8) |
| Economy | raise or lower taxes; grant a monopoly to a guild; borrow from a guild; build ships; railgun relief |
| Faith | adopt or reform a faith; declare a holy war; persecute; tolerate |
| Knowledge | fund an academy; commission research on a forgotten tech; burn knowledge |
| Interior | appoint, dismiss, purge; designate an heir; reform the government; make or end slavery |
| Intrigue | spy on, sabotage or assassinate; incite a faction; bribe |

### 5.5 Courts, succession and plots

- Each polity has a court: ruler, heir(s), spouse, chancellor, admiral, spymaster, high priest and
  pattern-keeper, plus favourites.
- **Succession** follows the government type: heredity (primogeniture or chosen heir), election by
  council, appointment by a guild board or a faith's synod, or an AI's choice. Weak claims and disliked
  heirs lead to contested successions, regencies and civil wars (the existing faction model, with
  people).
- **Plots**: courtiers with low opinion of the ruler, high intrigue and ambition form plots: coups,
  assassinations, secession. Spymasters may discover them, depending on intrigue and paranoia.

### 5.6 Polities and governments

Government types: dynastic monarchy, council republic, theocracy, company state (ruled by a guild), pirate
confederacy, AI-steward polity. The type changes how succession works, who advises, and which actions are
available.

Laws are switches set by decisions: bauble policy (open, licensed, forbidden), slavery (forbidden,
tolerated, practised), drug policy, bone use, faith tolerance and conscription. They change unrest,
legitimacy, faith relations and the economy.

## 6. War

- **Forces**: warships are ships, built from designs at shipyards (industry), crewed from the
  population, and led by admirals (people). A fleet is a group of ships travelling together on one
  transfer.
- **Strike**: a war council picks a target and a window. The transfer service plans the fleet's voyage,
  so a strike against a far habitat takes months and must wait for its window.
- **Detection**: a departing fleet's drive plumes are seen by every habitat within sensor range
  (a function of its tech) at once, which reaches the polities by radio (§7). The target may mobilise,
  ask allies or prepare an interception. Cloaked fleets (§9.3) are seen only on arrival.
- **Interception**: a defender can plan a transfer to meet the attacking fleet's conic before it
  arrives. If it reaches the meeting point in time, a battle happens there.
- **Battle model**: a Lanchester square law on effective strength. Effective strength = ships ×
  firepower × tech multiplier × admiral factor (martial, Bold/Cautious, Scarred) × surprise (cloaked or
  undetected) × supply. Battles last one or a few days and can end in a retreat with partial losses.
  Exotic weapons raise firepower sharply and cause scandal. Each battle is recorded: who, where, ships
  lost, admirals killed or made famous.
- **Siege**: an attacker at a habitat blockades it. Trade stops and railgun relief may be intercepted.
  The habitat holds out by food stores, morale and garrison. Surrender, storming or relief by an allied
  fleet ends the siege. Captured habitats change owner, and may be sacked, enslaved (slave-hunting
  polities) or purged, depending on the victor's traits.
- **Ends of war**: peace terms (habitats, tribute, a pattern map, a relic, a marriage), truces, and
  vassalage. Memories and grudges are written to everyone involved.

## 7. Information

Each polity, guild, faith and pirate band has a **knowledge store**: facts with the day learned, the
source and a confidence. Leaders decide on their store, never on the true state.

| Channel | Speed | What it carries | Limits |
|---|---|---|---|
| Radio | the same day (light time ≤ about 1 hour) | news, prices, announcements, sightings | only between habitats with long-range transmitters (a tech level); open to anyone listening, so no secrets; claims are unverified (confidence < 1) |
| Ship | the voyage time | goods, people, proof, secrets, pattern maps, artifacts, envoys | can be intercepted, lost, delayed; couriers are fast small ships on ion transfers |
| Bone link | instant | anything, privately | needs a matched pair of bones (§9.3) and bone readers at both ends; rare and valuable; bones can be stolen, lost or go silent |

Consequences:

- Small or poor habitats hear the system only through passing ships.
- Secrets (bauble pattern maps, plots, military plans, forgotten tech) spread only by ship or bone, and
  by theft.
- Radio rumours can be false. Pirates and spymasters plant them, and Paranoid rulers discount them.
- Wars can start, or fail to end, on outdated or false news.

## 8. Baubles

### 8.1 Hidden cycles

Each bauble's field opens on a hidden schedule. It has 2–4 cycles with periods P_k (from 30 days to 40
years, log-uniform), phases φ_k and weights w_k. Its openness is

  s(t) = Σ w_k · cos(2π t / P_k(t) + φ_k),

and it is open while s(t) > θ. Each period drifts slowly (dP_k/dt, up to a few per cent per century), and
rare **stutters** shift a phase. The result is openings that look regular for a while, then wander.
Typical openings last days to weeks, and the gaps between them range from months to decades. A few
baubles hardly ever open.

Each bauble also has hidden **depths**: deposits in layers (§9), each with a yield table, a depletion
rate and a danger profile. Deeper layers are reached only by repeated expeditions during long openings.

### 8.2 Observation

A polity learns a bauble's schedule only by watching it. An observer is a crewed post: a ship on station,
or a habitat close enough (within a sensor range that grows with tech). Each day under observation adds
whether the field was open or closed to the observer's record. Observers cost upkeep, and can be driven
off by pirates or rivals.

Scholars (§10) can also infer from old records, which are found in ruins, bought or stolen.

### 8.3 Belief models

Each polity (and each academy) that observes a bauble holds a **belief**: a particle set of about 64
candidate schedules (periods, phases, weights, threshold). Each observed interval reweights the particles
by how well they explain it. Resampling with small jitter keeps the set alive. From the belief come:

- the **predicted next openings**, as windows with a probability;
- a **confidence** that grows with the number of openings seen and shrinks with drift and stutters.

A belief is a pattern map. It is stored in the knowledge store and can be traded, sold, stolen, inherited,
captured or burned. The bauble atlas in the replay shows the true schedule against each holder's belief
over time.

Cost: about 1,100 baubles × a few interested polities × 64 particles, updated only when an observation
interval ends, so it is cheap.

### 8.4 Expeditions

A mining expedition is a voyage planned to arrive just before a predicted opening and leave before the
predicted closing. Its outcome depends on how good the belief was:

- **Arrives in time**: mining for the open days at the depth reached; yields drawn from the layer's table.
- **Early**: waits on station (upkeep, exposure to pirates).
- **Late, or misses**: wasted voyage; sometimes enters as the field closes and is **trapped**. Trapped
  crews may be found alive at a later opening, which makes a legend and gives them a trait.
- **Dangers** may strike while inside (§9.5).

Expeditions may be sent by polities, guilds (licensed or not), faiths (pilgrimages) and pirates. Forced
labour from slave hunters raises yields and casualties alike.

## 9. Finds and dangers

### 9.1 How finds work

Each find has a category, a rarity, an effect, a holder and a story. Common finds are counted as stock;
rare ones are individual items with names (the existing artifact model, extended).

### 9.2 Effects on a polity

Finds change a polity's state through effects with durations: industry, wealth, ship tech (sail film,
specific power, specific impulse), firepower, detection or stealth, health, lifespan, faith, legitimacy
and knowledge. Monopolies on a find (a drug, bones) become trade goods, guild charters and reasons for
war.

### 9.3 Catalogue

| Category | Examples | Effect | Social consequences |
|---|---|---|---|
| Exotic materials | lattice crystal, phantom weave, null-film | better sails (lower film density), drives (Isp), hulls; industry and wealth | mining rushes, guild monopolies |
| Ghost tech | named devices: a weather heart, a mend-engine, a singing lens | a lasting edge in one field for its holder | coveted; wars and thefts for it; legends |
| Forgotten technology | inscriptions, schematics, a sealed library | unlocks a technology once scholars decode it (years); spreads by theft, trade and teaching | scholars gain power; burnings by Traditional or Zealous rulers |
| Exotic weapons | a spine lance, a gravity sling, a quiet plague-seed | large firepower multiplier, or a weapon of terror | scandal: trust collapses with neighbours; arms races; bans by faiths |
| Cloaking | veil cloth, a shadow hull | fleets and ships undetected (§6, §7) | surprise attacks, smuggling, pirate golden ages |
| Strange plants: food | glass wheat, void moss | farming boost, famine relief | spreads by trade; may carry a blight (§9.5) |
| Strange plants: drugs | the long leaf (slows aging), dream resin | the long leaf adds decades to life, with dependence; dream resin feeds cults | ageing rulers, gerontocracies, wars over supply, addiction |
| Bones | matched bones | instant private link between two holders (§7) | bone-reader guilds, espionage, faith doctrines for and against |
| AI cores | dormant minds of an earlier Occupation | may wake (§10.6) | AI stewards, cults, catastrophes |
| Charts and records | an earlier Occupation's bauble records | a head start on another bauble's belief | scholars, theft |

### 9.4 Plague

Some layers carry a pathogen reservoir. Miners may bring it home, so plague starts where expeditions
return. It spreads along real ship traffic: every arriving ship from an infected habitat may carry it,
with a probability from the outbreak's prevalence and the voyage length against the incubation time.

Each outbreak has a daily SEIR model per habitat: its own incubation, contagiousness and lethality,
partial immunity afterwards, and mutation on long chains. Responses are decisions: quarantine (stops
trade, angers people), physicians (learning), faith rites, blame (persecuting miners, a faith or a
neighbour, which creates grudges). The long leaf can make a disease worse or better (a hidden property
found by scholars).

### 9.5 Other dangers

| Danger | What happens |
|---|---|
| Blight | spores on plants or crews ruin farms in the habitat and its trade partners; famine follows |
| Trapped crew | the field closes on an expedition (§8.4) |
| Eruption | an opening ejects matter and destroys ships on station |
| Waking | rarely, a bauble flares for days: nearby habitats damaged, the bauble's schedule changes |
| Hostile AI | an AI core wakes with goals of its own (§10.6) |
| Cursed find | an artifact that brings bad luck: a legend that steers decisions, with hidden real effects (radiation, mind drift) |

## 10. Other actors

All actors use the same people, decisions (§5.4, with their own action catalogues), knowledge stores and
ships.

### 10.1 Faiths and cults

- **Doctrines**: a few switches that leaders and laws react to. Are baubles sacred, to be left alone, or
  gifts to be mined? Are bones holy or damned? The doctrines also cover AIs (gods, demons or tools),
  slavery, the long leaf, and tolerance of other faiths.
- Each habitat has faith shares. They spread through contact and missionaries, and by conversion of
  rulers, which can change a polity's official faith.
- Events: schisms over doctrine, prophets (people with Charismatic and Zealous traits), holy wars,
  pilgrimages to baubles, inquisitions and persecutions.
- Bauble cults grow around frequently opening baubles and around dream resin.

### 10.2 Guilds and companies

- Mining consortia, shipping houses, bone-reader guilds, shipyards and drug cartels.
- They own ships, hold charters (monopolies granted by polities), lend money, hire mercenaries and
  pirates, and buy pattern maps.
- They can grow into company states and run habitats. Debt can make them kingmakers.

### 10.3 Pirates and outcasts

- Bases on fringe rocks, out-of-plane lanes and abandoned habitats. They are made up of exiles, deserters,
  fugitives from slavers and failed factions.
- They intercept along predictable trajectories (§4): merchants on known lanes, expeditions to known
  windows. They also raid weak habitats and sell loot to guilds.
- They can be hired by polities (letters of marque), hunted down, or turned into pirate confederacies.

### 10.4 Scholars and pattern-keepers

- Academies at rich habitats, funded by rulers or guilds. They hold bauble belief records, decode
  forgotten technology and train physicians and bone readers.
- They sell or trade knowledge, are robbed by spies, and are burned by Traditional or Zealous rulers.
  Their archives make some beliefs better than any polity's.

### 10.5 Slave hunters

- Bands and some polities raid weakly defended habitats, capture people and sell them as forced labour,
  mostly to bauble mines and shipyards. Forced labour means high yields and high deaths.
- They provoke abolitionist faiths, wars of liberation, refugees who join pirates or found habitats, and
  long grudges between peoples.
- The topic is handled in the register of the setting: as a cruelty that the chronicle records, never as
  a mechanic to be enjoyed.

### 10.6 AI systems of earlier Occupations

- Found as dormant cores in baubles and ruins. A few dozen exist over a history.
- When woken (mining, scholars, accident), an AI has alien goals (preserve a bauble, rebuild a lost
  network, study humans, sleep again) and a temper (benign, indifferent, hostile).
- AIs can bargain (technology for service), steward a habitat or polity, be worshipped (a faith),
  sabotage, spread machine plague, or be destroyed or re-sealed at a great cost.
- An AI is an actor with a "person" record (speaker, goals, memory) and unusual traits (patient beyond
  measure, literal-minded).

## 11. Output

Everything is written in chunks the game loads on demand: per decade for layers and events, per year
for keyframes. The files are binary (typed arrays, gzip), with JSON indexes.

| Stream | Content | Estimated size |
|---|---|---|
| Keyframes | the full state the live game needs (habitats, polities, people, ships in flight, knowledge, beliefs, RNG) every 50 years, every 25 from year 500 | 22 files, 1.4–21 MB each, 160 MB in all (measured) |
| Map layers | monthly per habitat: owner, population, prosperity, faith, plague state | about 10 KB per month gzipped, about 100 MB |
| Voyages | one record per voyage: actor, kind, departure and arrival days, transfer conic, cargo or force | 2–4 M × about 48 B, about 150 MB |
| Events | structured rows (day, kind, actors, place, values) with text templates | about 50 MB |
| People | all named people: identity, family, traits, offices, key memories, life events | about 50 MB |
| Beliefs | belief snapshots per holder and bauble at each change: predicted windows and confidence | about 20 MB |
| Statistics | per polity, faith and guild series (monthly) for charts | about 20 MB |

That adds up to roughly 400–600 MB. To stay under the deploy budget, the deployed set may thin the
monthly layers to quarterly, or keyframes to every 10 years, and keep the rest local. Starting in a year
between keyframes loads the keyframe before it and runs the engine forward to the start date (§13).

## 12. The runner and the health report

`npm run history -- --seed 13 --years 800` runs the history with a worker pool. It prints progress (year,
days per second, ships in flight, people alive), writes the chunks, and ends with a **health report**
that checks the history makes sense:

- Population curve, number of polities and largest polity share over time. There should be no single
  polity owning everything for centuries, and no total collapse unless that is chosen as a seed's fate.
- Wars per century, their length and casualties.
- Baubles: share ever observed, mapped (confidence > 0.8), mined; mean belief error; trapped crews.
- Plagues: outbreaks per century, their reach and deaths. Finds by category and their holders.
- Reigns: lengths, share ending in coup, war or old age. Effect of the long leaf on reign lengths.
- Actors: faiths, guilds, pirate bands and AIs over time.
- Physics: a sample of voyages flown with the full autopilot against their planned Δv and times.

Each metric has a target band (to be tuned), so a change to the rules can be judged at a glance, and a
short run (100 years, 3,000 habitats) can check it in minutes.

## 13. In the game

- **Replay mode**: a timeline across 800 years with play, pause and speed (from a day per second to a
  decade per second), and jumps to named epochs (wars, plagues, reigns, golden ages, generated from the
  events). The map shows habitats on their real orbits at the chosen date, coloured by owner, faith,
  prosperity or plague, with ships drawn from voyage records.
- **Views**:
  - a leader and dynasty browser (family trees, traits, decisions with their reasons, rivalries);
  - the bauble atlas (true schedule against each holder's belief, expeditions, yields, disasters);
  - charts linked to the chronicle (clicking a spike opens the events).
- **Start in any year**: the player picks a date; the game loads the nearest earlier keyframe and runs
  the engine forward in a worker to that day (at most 5 years, so the light mode must manage about 5
  years in a minute). From there the world continues live.
- **The live world**: the same engine runs on in a worker for the whole game; there is no second
  model. The worker sends the state of the world (see Milestone 10) and the game clock waits for it:
  time warp is limited to what the engine sustains, and the clock never runs ahead of the world.

## 14. Build order

Each milestone ends with a run that produces a history and a replay to look at.

1. **Skeleton and replay**: clock, event queue, transfer service, voyages on conics. Cradles send colony
   ships; habitats are settled when ships arrive. Writer for voyages and layers; a replay mode with
   timeline, speed and epoch jumps. *Check: settlement spreads along reachable orbits and windows.*
2. **Habitats and polities**: port demography, economy, goods and trade from the society model to the
   monthly cadence. Merchant voyages on real transfers. Polities form and capture habitats (simple rules
   for now). *Check: the map at year 200 looks plausible; trade follows windows.*
3. **People and leaders**: people, traits, goals, opinions and memories, courts, succession, councils
   with utility decisions; diplomacy. *Check: reigns, successions and alliances in the report and the
   dynasty browser.*
4. **War**: fleets, detection, interception, battles, sieges, peace terms. *Check: wars per century and
   their geography.*
5. **Information**: knowledge stores, radio limits, ships and couriers, false rumours. *Check: decisions
   made on stale or false news appear in the chronicle.*
6. **Baubles**: hidden cycles, observers, belief particles, pattern maps as assets, expeditions, deposits,
   finds, dangers, plague SEIR along traffic, blights. *Check: the bauble atlas; mapping takes decades;
   mining changes polities; plagues start at mines.*
7. **Other actors**: faiths, guilds, scholars, pirates, slave hunters, AIs. *Check: each shows up in the
   report and the chronicle with plausible frequency.*
8. **Game integration**: keyframes, start in any year, light mode, the views of §13.
9. **Tuning and long runs**: full 800-year runs at 10,000 habitats, health targets, performance (worker
   pool, profiling), deploy budget.

Milestones 1–3 give a playable "history viewer" on their own. Each later milestone adds a system to it.

**Status.** Milestones 1–9 are implemented (`src/hist`, `tools/history.mjs`, `src/ui/ReplayPanel.tsx`,
`src/ui/StartScreen.tsx`, `src/ui/HistoryBook.tsx`).

Milestone 1, skeleton and replay:

- **Clock and queue:** a daily clock with an event queue (binary heap by day, then scheduling order).
- **Transfers:** a transfer service searching departure dates × flight times of Lambert transfers, each
  costed with the sail-first budget. Colony ships get 12 × 10 cells; convoys get a quicker 6 × 4 search.
- **Recording:** voyages with their transfer conics, ownership and population logs, events and yearly
  statistics, written as `index.json` and `history.bin` (format 2).
- **Replay:** a timeline, speeds, epoch jumps, polity colours on the replay day, and ships drawn on their
  conics.

Milestone 2, habitats and polities (`engine.ts`, `lanes.ts`, `params.ts`):

- **Monthly habitat update** (staggered over 30 days):
  - agriculture and industry grow toward their potentials;
  - integrity is restored by industry and wealth, and worn by age, poverty, isolation from trade and
    small size;
  - population follows food and housing (logistic growth, overshoot losses, famine);
  - wealth, tax, culture, unrest and loyalty to the capital (which falls with Δv beyond easy rule).
- **Trade lanes** link each habitat to its six cheapest neighbours:
  - volume follows output, complementarity, Δv, politics (same realm, allied, neutral, embargoed) and a
    transfer-window factor from the two orbits' phasing, so trade swells and ebbs with synodic windows;
  - food flows from farm worlds to the others;
  - the larger cargoes sail as convoys on real transfers (about 300 a year recorded), and every lane's
    yearly total is kept.
- **Settlement by the economy:** a habitat sends colonists when crowded and rich enough. Settlers carry
  half their home's development, and targets are scored by size, state, potential, Δv and taint.
- **Collapses and a frontier.** A habitat empties when its people die or flee, and settlers shun it for
  decades (taint fades with a 120-year half-life). Causes:
  - farm failures and breaches;
  - great solar storms, which strike inner habitats hardest;
  - financial crashes that spread to dependent trade partners as depressions;
  - flight from habitats below critical integrity.
- **Polities change by simple rules:**
  - disloyal, restless habitats secede with their disloyal neighbours;
  - far colonies declare independence;
  - a capital that is lost moves;
  - empty realms end.

Milestone 3, people and leaders (`people.ts`, `council.ts`):

- **Notable people** (rulers, consorts, children, heirs and four council seats) with:
  - 22 traits in opposed pairs;
  - five skills;
  - opinions from traits, kinship and fading memories (grudges fade slowly);
  - Gompertz ageing.
- **Monthly councils:** the ruler picks one action by a softmax over utilities shaped by traits, goals
  and opinions:
  - colony drives, restoration, academies, famine relief, taxes;
  - letting a restless habitat go, purges;
  - alliances, trade pacts, dynastic marriages, embargoes;
  - demands that small neighbours submit.
  Dealings with one neighbour wait eight years.
- **Succession:** by heredity or by council election. Minors rule with regents. A rival claimant may
  split the realm. A ruler whose consort reigns elsewhere may unite the crowns.
- **Plots:** they grow among disaffected, scheming courtiers. Spymasters may uncover them. They end in
  coups, assassinations or executions. Rulers earn epithets at the end of their reigns.
- **Replay:** the realm in focus (government, ruler with age and traits, allies, past rulers and how
  each reign ended), convoys in amber, emptied habitats in dull red, and epochs for great storms,
  depressions and great splits.

Milestone 4, war (`war.ts`):

- **Navies:** each realm keeps warships up to what its industry and people allow (industry × √people),
  and builds them at its councils, more readily at war or under bold, ambitious or paranoid rulers.
- **Declaring war:** a ruler may go to war over a grudge, an embargo, a refused demand or plain
  ambition. Ambition alone needs the upper hand (strength 1.3 times the enemy's with allies counted).
  Allies answer the call (the honourable and the friendly more often), and an ally that does not is an
  ally no more. Split realms go to war over the succession, and realms often fight to keep habitats that
  broke away. Wars are named after the defender's capital, with "Second", "Third"… when they recur.
- **Fleets:** a realm at war sends most of its navy against the most valuable enemy habitat it can
  reach, flying a real transfer recorded as a voyage. The defender hears of the launch at once (radio)
  and races its own fleet there, or stands guard if the habitat is its base.
- **Battles:** Lanchester's square law on effective strength (ships × tech from culture × admiral skill
  and boldness × chance, with a home advantage). The winner's losses follow the square law and the
  loser loses 60–100 %. Losing admirals may fall, and survivors may come back scarred.
- **Sieges:** an undefended habitat is besieged. Its trade stops and its unrest grows until it falls
  (after about 240 days × its integrity, stores and status), is relieved by a fleet, or peace comes.
  Cruel victors sack what they take.
- **Peace:** weariness grows with time and losses and weighs more on small realms. A weary side sues
  for peace, which is accepted when the other side is weary or winning. Outcomes are victories or white
  peace, with tribute, 15-year truces and grudges. Wars are recorded with their sides, battles and
  conquests. Every battle is recorded with ships, losses and admirals.
- **Replay:** war fleets in red, wars of the realm in focus, a count of wars on the replay day, and
  epochs for the great wars.

Milestone 5, information (`news.ts`):

- **Knowledge stores:** each realm keeps what it knows of other realms' navies, with the day the news
  is from and its source. Courts weigh an enemy as they believe it to be. Holdings, rulers, wars and
  peace are public; navies are secret.
- **Traders:** every month that trade flows along a lane between two realms, each hears true news of
  the other, as old as a merchant's voyage. Each realm keeps four years of its navy's history so that
  news can be old.
- **Spymasters:** the court's spymaster sends couriers to enemies, rivals and embargoed realms. They
  succeed more often with skill in intrigue.
- **Guesses:** without fresh news, a court blends what it last heard (trust halves in 1.5 years) with a
  guess from the realm's size. The guess has honest errors, larger with distance and for realms
  without radio.
- **Radio:** capitals of culture 0.7 or more keep long-range transmitters. They guess better and can
  spread rumours. Gains and losses are recorded.
- **Rumours:** treacherous courts and skilled spymasters plant lies by radio, every eight years at
  most. They tell a realm that dislikes their enemy that the enemy has lost its fleet (a lure), or tell
  their enemies that they are stronger than they are. Paranoid rulers rarely believe them, a caught
  rumour is resented, and traders' news undoes a rumour after about eight months.
- **Misjudged wars:** when a court goes to war believing itself much stronger than it is, the war is
  marked, and the chronicle says why: news of the enemy's fleet so many months old, or rumours spread
  by a third realm.
- **Detection (from §6):** a launch is seen when a habitat of the target's realm lies within sensor
  range (0.25 AU × tech). Only then does the defender race a fleet to meet it. An unseen fleet is
  known when it starts its siege; the realm may then send its navy to lift the siege.
- **Fewer, bigger wars:** after a war a realm keeps the peace for ten years. Ambition needs six
  habitats and a believed edge of 1.8. Grudges need a strong dislike. Allies answer the call more
  often, and neighbours that fear or hate a side join on their own (coalitions of up to about ten).
  Weariness grows more slowly, and peace needs more of it.
- **Replay "their view":** with a realm in focus, a switch colours the map as that realm knew it.
  Realms that both keep transmitters see each other as they are. Others are shown as last heard from
  traders (from the recorded lane trade) and faded by the age of the news. Realms never heard of are
  marked. This is drawn from the recorded trade and radio, an approximation of the knowledge store.

Milestone 6, baubles, finds and plague (`baubles.ts`, `plague.ts`):

- **Hidden schedules:** each of the 1,118 baubles has 2–4 cycles (30 days to 40 years, one usually
  dominant) with slow drift. Its field opens when their sum passes a threshold set for a share of open
  days between 0.2 and 5 %. One in twenty hardly ever opens. Each has 1–4 layers of deposits with
  richness, depth, finds and dangers. A rare waking (a flare that damages nearby habitats) scrambles
  its schedule.
- **Watching:** a realm watches a bauble when it holds a habitat within 1,500 m/s of it with the
  culture to keep an observatory (0.45). Every opening it sees goes into its pattern map.
- **Maps:** instead of a particle set, a map keeps the openings seen. It takes the candidate period
  that explains the most of them, without predicting openings that failed to come. Its confidence
  grows with the openings explained and the years of watching (about 20), so mapping takes decades and
  irregular baubles stay uncertain. Allies share maps, spymasters steal them, a fallen realm's maps go
  to whoever took its capital, and old charts found in baubles give records from before the
  Occupation.
- **Expeditions:** a realm with a map at least 50 % sure plans a real transfer (with a latest arrival)
  to arrive before the predicted opening. The crew mines while the field is open and leaves at the
  predicted close. A field that closes early may trap them; trapped crews sometimes walk out at a
  later opening. The haul lands when the crew comes home: treasury, wealth, and industry from exotic
  materials. An empty voyage is wasted.
- **Finds:** rare finds are named artifacts with lasting effects while held: ghost tech and exotic
  weapons (war strength; weapons anger neighbours), cloaking (fleets unseen), forgotten technology
  (culture once scholars decipher it), glass wheat (farms), the long leaf (courts live longer), dream
  resin (calm), matched bones (one goes to an ally) and charts. Artifacts stay at the habitat they are
  kept at, so they are captured with it.
- **Dangers:** eruptions destroy expeditions, and blights come home with miners and spread along
  lanes.
- **Plague:** some layers carry pathogens, so plague starts where expeditions come home. Each strain
  has its own transmission, incubation, illness and lethality. Within a habitat an outbreak follows a
  daily infection model (susceptible, exposed, infectious, recovered), stepped a month at a time. It
  spreads along lanes and with arriving ships, mutates on long chains, and leaves immunity for
  decades. Culture lowers lethality. Rulers quarantine stricken habitats (no trade, angry people) and
  blame the realm a plague came from.
- **Replay:** selecting a bauble shows the atlas (open or closed, its openings of the last 80 years, the
  best map's confidence up to that year, who holds maps, finds). Like every view, it shows nothing of
  the days after the replay date. A plague switch marks stricken
  habitats. Expeditions fly in cyan, realms list the artifacts they hold, and the deadliest plagues are
  epochs.

Milestone 7, other actors (`faith.ts`, `guilds.ts`, `outlaws.ts`, `scholars.ts`):

- **Faiths:** the cradles land with two or three faiths, each a name and five doctrines. Baubles are
  gifts to mine or sacred. Old minds are tools, gods or demons. Slavery is allowed or abhorred. The long
  leaf is blessed or forbidden. Other faiths are tolerated or to be converted.
  - Every habitat follows one faith with a devotion. Its lanes, and its realm's official faith, press on
    it monthly; colonists carry their faith.
  - A realm's faith is its ruler's. A ruler may convert to the faith of the many, unless zealous or
    traditional.
  - Charismatic, zealous courtiers preach schisms that turn a doctrine, and cults grow around baubles
    that open often.
  - Zealous rulers persecute other faiths. Rulers whose faith converts others wage holy wars on
    neighbours of another faith, and faiths that abhor slavery wage wars of liberation on realms that buy
    slaves.
  - Faiths that hold baubles sacred send no expeditions.
- **Guilds:** guilds grow at the richest habitats of realms of five or more: mining consortia where good
  maps are held, shipyards, bone-readers' guilds, cartels (not under faiths that forbid the leaf), and
  shipping houses.
  - They take a cut of their home's yield, more with a charter (a monopoly a ruler sells).
  - They lend at interest, and buy maps for their hosts.
  - A realm that cannot pay, or will not, defaults: the guild backs a pretender (the ruler's legitimacy
    falls).
  - A guild rich beyond its host may take its home and weakly loyal neighbours, and rule them as a
    company (a syndicate polity with a court of its own).
- **Outlaws:** exiles and deserters of restless or beaten realms take an empty habitat or bare rock in
  reach as a pirate base. Pirates plunder and raid convoys within 2.5 km/s, and take the hauls of
  expeditions passing by.
  - Where the faith allows slavery and the ruler is cruel or greedy, slave hunters rise instead. Such
    rulers may also send raiders themselves.
  - Captives are sold as forced labour to realms whose faith allows it: more people and industry there,
    lasting grudges with the victims, and refugees who join the pirates. The chronicle names it as a
    cruelty.
  - Realms hunt bands that raid them, hire pirates with letters of marque in war, and pirate bands close
    together may join as a confederacy that rules its bases.
- **Scholars:** academies grow at large, learned capitals whose courts fund learning (one per 40
  habitats). They raise the culture around them, decipher forgotten technology sooner, and train
  physicians (plague is 30 % less lethal in their realm). They keep archives of the realm's maps (giving
  back what it loses) and sell copies. Traditional or zealous rulers may burn them.
- **Old minds:** at most 40 dormant cores come out of baubles: brought home by miners, or stirred when a
  bauble wakes. Scholars wake them on purpose.
  - Each has a goal (preserve its bauble, rebuild a lost network, study humans, sleep again) and a temper
    (benign, indifferent, hostile).
  - Benign minds trade knowledge for service and steward their habitats. Hostile ones sabotage and
    spread machine plague. A guardian destroys expeditions to its bauble.
  - Faiths that hold old minds gods worship them (a new faith); realms that fear them seal or destroy
    them at a great cost, and a failed sealing burns the habitat.
- **Replay:** a faith switch colours the map by faith. A selected habitat shows its faith, academy,
  guild hall, outlaw base or old mind, and a realm shows its faith and guilds.

The default world records 800 years in about half an hour (`npm run history`). The health report checks
settlement, polities, collapses, convoys, coups, chronicle density, reign length, wars, wars begun on
stale or false news, conquests, war length, bauble mapping, expeditions, finds, plague, faiths, holy wars,
guilds, company states, raids, slave raids, academies and old minds.

### Milestone 8: game integration (status)

- **Keyframes:** every 50 years the runner writes the engine's whole state (`key-050.bin.gz` …). A
  generic snapshot of the object graph: JSON plus binary typed arrays. Classes are named by their place
  in a registry, so minifying does not break them, and shared references survive. Only objects reached
  twice get an id, repeated short number lists are stored once, and plain objects name their keys
  through a table of shapes. Output-only logs are emptied in a keyframe; their lengths are kept in
  `logBase`, and voyages are kept from the oldest one still in flight. A restored engine continues
  exactly as the original did, and `mergeHistory(record, live)` joins the record before the keyframe
  with what the restored engine lived through. Both are checked by tests. Fallen realms drop their maps
  and news (spymasters no longer steal maps from realms that have fallen). Keyframes of the default
  world run from 1.4 MB at year 50 to 21 MB at year 800 gzipped, mostly realms' bauble maps and people.
- **No future:** the game never shows anything after the current day. A history's `until` is its last
  day (today, in a live game). The replay's timeline ends there, while `historyDays` stays the calendar
  anchor (t = 0 is the first day of year 800). The replay, the book, the start screen and the map draw
  only from records up to that day, and a person appears only once born.
- **Start screen:** the player picks a year (800 by default) and a home habitat among those held in that
  year. They begin as a ship's captain born there, the child of a member of the court of the realm that
  holds it (a person in the engine, recorded as `captain`). `?year=Y&home=H` skips the screen.
- **Live engine:** a worker restores the keyframe before the start year, runs to the start day (showing
  progress) and then follows the game clock. The page asks it for its output every few seconds and
  rebuilds the history view (record + live), which ends today. At the highest warp the engine falls
  behind the clock (about 120 days a second at year 800 with 10,000 habitats); the history then ends on
  the engine's day, which is still never in the future. The old yearly society model still drives the
  economy, merchant fleet and reputation of live play. The two do not agree yet: a realm in the
  chronicle is not the polity the old model shows. They are unified later.
- **The book of the Occupation** (B):
  - Dynasties: realms (living, or found by search), the houses that ruled them and their reigns. A
    person card shows life, traits, skills, reigns, spouse, ancestors and children, all up to today, and
    links to the player's own family.
  - Charts: one measure per year to today (people, habitats held, realms, wars, battles, trade, plague
    and famine deaths, notable people, baubles mapped). Hovering shows a year's value; a click opens that
    year's chronicle.
- **Calendar:** the game clock shows Occupation years (year 800 at t = 0).

### Milestone 9: tuning and long runs (status)

- **Run time:** the default world (10,000 habitats, 800 years) records in 9–15 minutes on one core, far
  inside the 2–8 h budget. A worker pool for one history is not needed: a history is one deterministic
  stream of random draws, so it would only pay off for transfer planning (about a third of the run).
  Several worlds run side by side as separate processes.
- **Speed late in the history:** the engine runs about 110–120 days a second at year 750. The time is
  spread over the monthly court decisions (a third), habitat months and trade (a quarter) and transfer
  planning (a fifth). Realms watching the same bauble often hold the same openings, so each list is
  fitted once per closing (bit-exact, about 10 % faster). Making the Lambert search or the courts faster
  would change the history, so it is left for a later tuning pass.
- **Keyframes:** every 50 years, and every 25 from year 500. The live game catches up at most 24 years:
  about a minute in the worst case (year 774 from the keyframe of 750, keyframe download included), far
  less early in the history.
- **Deploy budget:** the default world serves 196 MB (index 9.5 MB, history 27 MB, keyframes 160 MB;
  the largest file 27 MB), within 500 MB and 100 MB a file. `npm run history -- --strict 1` fails on an
  unhealthy history or on a file or total over budget.
- **Builds:** the history is not kept in git. CI makes it (strict) whenever the engine's sources change
  (`src/hist` apart from the replay and live views, `src/sim`, the runner, the lockfile) and caches it.
  The end-to-end tests and the Pages build restore it, and Pages makes it again if the cache was evicted.
- **Long runs on other worlds:** seeds 7 and 21 at 10,000 habitats.
  - Seed 21 passed every check.
  - Seed 7 drew landing faiths that all tolerated other faiths and abhorred slavery, so it never had a
    holy war or a slave raid.
  - Now the landing peoples always include one creed that converts and one that keeps bonded labour.
    No random draw changes, so worlds that already had both (13, 21) keep exactly the same history.
  - With that, seed 7 passes every check too (21 holy and liberation wars and 76 slave raids a century).
  - All three worlds pass all 27 checks and stay within the deploy budget (196–228 MB each).

Further tuning (faster courts and planning, smaller keyframes) is open.

### Milestone 10: one live world (status)

The yearly society model (`src/sim/society`, its stored histories in `public/worlds` and
`npm run pregen`) is gone. The history engine is the only model of the Congregation, offline and in
play, and it gained the parts of the old model it lacked.

- **Goods, prices and merchants** (`market.ts`, `goods.ts`):
  - 84 goods in seven categories, priced each month from a habitat's indices (industry, agriculture,
    culture, finances, trade and integrity), its food, the baubles near it and the exotics mined.
  - Each habitat keeps a quote every two months for a year back. A merchant knows the prices of a port
    as old as the voyage there, or today's if radio links both realms.
  - Merchant sunjammers (a quarter per settled habitat of note, at most 2,000) sail real transfers to the
    port with the best profit a day: their lane partners, neighbours or home. Selling moves the price for
    a few months. Ships wear and refit with ship parts, may be wrecked, carry plague and news, and land
    food that counts toward a habitat's supply. Old ships are laid up after 40 years.
- **Factions** (`factions.ts`): famine, plague, war, neglect, distance, flares, disputed successions
  and heavy taxes aggrieve a habitat. Aggrieved, disloyal habitats within one flight of each other form
  a faction with a leader, perhaps backed by a hostile neighbour. The court concedes or cracks down. A
  faction reconciles, dwindles, riots or rises: a large one secedes as a new realm under its leader.
- **Incidents** (`incidents.ts`): railgun food relief each month from fellow or allied habitats with
  a surplus, within reach of a railgun; collisions on busy lanes, with reparations or a grudge.
- **Courts** (`court.ts`, `council.ts`):
  - regencies for child rulers (the regent's character rules), which end at 16 or in usurpation;
  - vassals and tribute; habitats bought from a neighbour;
  - blockades in war; government reform;
  - abolishing or allowing slavery; research commissioned from an academy;
  - bribes for a lifted embargo or a pact; sabotage by a spymaster, which can be caught.

  They are weighed quarterly against doing nothing and gated per pair and per realm so they stay rare.
  The court log (`court.log`) records them.
- **The captain's reputation** (`reputation.ts`):
  - Each realm's trust and suspicion of the captain start from how its ruler regards the captain's flag
    (allies, embargoes and war count).
  - Deeds move them and fade over three years. Docking earns a little trust and the host's enemies' suspicion.
    Landing food where people are hungry earns gratitude. Trading with a realm at war is noticed.
  - A realm whose suspicion exceeds its trust by 0.45 closes its ports. The chronicle says so when a
    realm of weight closes or reopens them.
- **The live state** (`liveState.ts`, `liveSnapshot.ts`): the worker sends a snapshot of today
  about once a second: each habitat's owner, people, integrity, prosperity, loyalty, unrest, grievance
  and faction, sieges, blockades and plague; the living realms; the merchant fleet; railgun relief; the
  factions; the captain's standing with every realm. The habitat panel asks for one habitat's market.
  The page sends the captain's deeds back. The map colours, traffic, habitat panel, chronicle, merchant
  ship panel, docking refusals and reach map all read it.
- **The clock waits for the world**: the engine runs half a second of warp ahead of the clock, and the
  clock never passes the engine's day. At high warp the game runs as fast as the engine (about 150–250
  days a second late in the history on one core); the top bar shows ⧗ while it waits.
- **Health checks** added: regencies and habitats bought per century, merchant ships at the end and
  their voyages in the last year, factions per century and factions that rose and seceded.

## 15. Open questions

To settle when their milestone comes:

- **Earlier Occupations**: how much of them should be known (names, eras, why they ended), since AIs,
  ruins and charts come from them?
- **Tone limits**: how explicit should cruelty (sacks, slavery, plague deaths) be in the chronicle text?
- **Seeds**: should more than one default world ship a full history, given the size?
