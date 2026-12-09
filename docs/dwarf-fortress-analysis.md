# What Dwarf Fortress's world generation can teach the Congregation

*Dwarf Fortress* (Tarn and Zach Adams, Bay 12 Games, since 2002/2006) generates a whole world and then
runs its history for up to hundreds of years before play begins. Civilizations spread, found sites,
fight wars, and produce historical figures, artifacts and megabeasts. **Legends mode** lets the player
read all of it, and the history connects to play: the goblin warlord who sacks your fortress has a past
you can look up. This note looks at what is published about how that works and what our society model
(docs/society-model.md) can reuse. It ends with prioritized suggestions, and in particular with what
would improve each habitat's historical log.

## 1. How Dwarf Fortress builds its history

What is publicly documented (DF wiki, developer logs, interviews, and the chapters by Tarn Adams in
*Game AI Pro* and *Procedural Storytelling in Game Design*):

1. **The map first, then history on it.**
   - Terrain, climate, rivers, biomes and resources are generated, and worlds that fail **rejection
     criteria** are thrown away and redrawn (for example too few volcanoes, or not enough of some
     biome).
   - Then civilizations are placed and the history runs year by year, up to a chosen end year. Its
     density is set by parameters: number of civilizations and sites, megabeasts, "savagery".
2. **History as a strategy game the computer plays with itself.**
   - Entities (civilizations, site governments, religions, bandit groups and later merchant companies)
     found sites, grow, trade, form and break relations and make war.
   - Adams has described history generation as the game essentially playing a strategy game against
     itself. The detail is coarse, at the level of sites and populations.
3. **Historical figures.**
   - A world tracks tens of thousands of named individuals: rulers, heroes, necromancers, megabeasts,
     vampires.
   - Each has relationships, positions, skills, goals, kills, and links to entities and sites.
   - Historical events are recorded mostly as "figure X did Y to Z at site S in year N". This is what
     makes Legends read like stories instead of statistics.
4. **Events and event collections.**
   - Atomic historical events (a figure dies, a site changes hands, an artifact is created or stolen)
     are grouped into **collections**: wars contain battles, battles contain duels, plus abductions,
     beast attacks, site conquests, purges and so on.
   - Legends mode and the XML export are organized around these collections.
5. **Artifacts.**
   - Masterwork items are named and get a **provenance**: who made them, who took them, where they are
     now.
   - From version 0.42 they can be stolen and recovered, and they motivate quests.
6. **Knowledge and rumour.**
   - Since about version 0.40 there is a knowledge system. Historical figures know what they witnessed
     or were told, and **rumours** of specific events spread outward from witnesses through travellers,
     visitors and the player.
   - In the current version rumours are true, apart from cases involving secret identities.
   - Fortresses learn about the world through migrants, caravans and visitors.
7. **Ethics, values, positions and intrigue.**
   - Civilizations have ethics (how they view killing, theft and so on) and values. Conflicting ethics
     breed hostility.
   - They have positions (monarch, general, law-giver) with succession.
   - The "villains" update (0.47) added schemers who build networks of agents, run plots, corrupt
     officials and sponsor others' crimes.
8. **Myths and creation.**
   - The Steam-era versions generate myths and creation stories as part of the world. Adams has spoken
     of a future overhaul with editable worlds and myths.
9. **Level of detail on demand.**
   - The world is abstracted almost everywhere. Detail is loaded only around the player, and figures
     who are off-screen act in simplified form.
   - That is how a world can be both large and deep.

On narrative, Tarn Adams (in *Procedural Storytelling in Game Design*, Short & Adams, 2019) argues for
emergent narrative: the simulation produces fragments of story, and the player composes them. Jason
Grinblat's chapter in the same book (on *Caves of Qud*) adds two ideas:
- generate the events first and invent their meaning afterwards ("rationalization");
- keep a history readable by tying each event to a cause, a place and a person.

## 2. What the Congregation already does in this spirit

| Dwarf Fortress | Congregation today |
| -------------- | ------------------ |
| Map, then history on it, played out before play | Habitats and orbits, then 600 years of the Occupation (`Society.runHistory`), pregenerated and shipped (`npm run pregen`) |
| Entities that found sites, trade, ally, war | Polities with governments and ideologies; colonies, trade, alliances, wars, unions, secessions |
| Opinions between entities | Directed trust and suspicion, infamy, blocs |
| Event collections | Wars (with captures, dead and outcome), epidemics (with reach and dead), factions (with cause, members and fate) |
| Artifacts with provenance | Named artifacts found in ruins and cracked baubles, with an owner list, carried off in conquest |
| Plots and sponsored crimes | Factions secretly backed by hostile polities and revealed when they rise |
| Legends mode | The chronicle (polities, blocs, wars, factions, epidemics, artifacts, timeline, history) and each habitat's history; `ownersAt(year)` redraws the map of any year |
| Fortress learns from migrants and caravans | Epidemics ride the merchant routes; ships carry disease in play |

## 3. Suggestions, by value for effort

### A. For each habitat's historical log (highest value) — implemented

> Implemented in full (docs/society-model.md §14): decadal records with a chart in the habitat panel,
> significance scores, notable events and epithets for habitats and polities, renaming on conquest with
> former names, famines and flares as named collections, and a cause and agent on every line.

1. **Store each habitat's past compactly.**
   - Today a habitat's past is its owner changes, its events and its minor incidents.
   - Add a decadal record per habitat: population, integrity and prosperity, plus agriculture and
     industry as 8-bit values. For 10,000 habitats and 60 decades this is under 2 MB raw, and much less
     if only settled decades are stored.
   - The habitat panel could then show a sparkline of its rise and fall, and Legends-style questions
     become answerable ("when was this place at its height?").
2. **Significance and epithets.**
   - Score every event by how much it changed the habitat (deaths as a share of population, change of
     owner, artifacts gained or lost).
   - Show the top few as "notable", and derive epithets from them: *Ashfall* after a flare that killed
     half its people, *the Twice-Taken* after two conquests, *Plaguehome* for an epidemic's origin.
   - Polities and wars can earn names the same way ("the Hungry Years" for a famine collection).
3. **Name changes.** DF sites keep their history across conquests. When a habitat changes hands the
   victor may rename it (a mutated name in the victor's capital's style). Store the old names so its
   history reads "Wenlidell Wheel (called Dunmar Second 498–540)".
4. **Group incidents into event collections.**
   - Famines (a hydroponic collapse plus the hunger and relief that follow) and great flares are already
     separate incidents. Make them collections the way wars and epidemics are: start, end, habitats
     struck, dead, helpers.
   - The habitat log would then say "struck by the Famine of 512 (fed by railgun from X and Y)".
5. **Causes on every line.** Following Grinblat, attach a cause and an agent to each event:
   - "seceded because of the famine of 512, backed by the Hegemony of N";
   - "rammed by the *Patient Heron* of the League of M".

   The data is already there (grievance cause, sponsor, culprit polity). It just needs to be carried
   into the event text and kept as structured fields for queries.

### B. Historical figures (high value, moderate effort) — implemented

> Implemented (docs/society-model.md §14): about 7,000 notable people with deeds, heads of state with
> succession and epithets, contested successions that raise factions, captains, admirals, physicians,
> bauble-breakers and restorers, and polity grudges that fade and can start wars of vengeance.

6. **A few thousand notable people, not millions.**
   - Founders of colonies, heads of polities (with succession), faction leaders, captains of named
     sunjammers (the fleet's ships could keep their captains' names), plague doctors and bauble
     crackers.
   - Each gets a birth and death year, a home habitat, a position and a short list of deeds. Events
     reference them.
   - This is the single change that most makes Legends read like stories.
7. **Succession crises.** When a leader dies, a weak claim, or a rival in another habitat, can start
   a faction ("the Loyalists of the late Director"). This gives factions a political cause besides
   grievance.
8. **Personal grudges.** DF figures hold grudges and seek vengeance.
   - Replace part of the aggregate grievance with specific remembered wrongs: [year, wrong, against
     whom], which decay.
   - A faction or a war can then be fought *for* something remembered ("the vengeance war for the
     ramming of 421").

### C. Knowledge travels by ship (high value for gameplay)

9. **Rumours on the sunjammer routes.**
   - In DF, news spreads from witnesses through travellers. Here, news of an event should reach a
     habitat only when a ship from a place that knows it arrives, or after the light delay for what is
     broadcast.
   - What a port knows about prices, wars and the player's deeds would then lag realistically, and a
     player who runs faster than the news can profit or escape.
   - It also gives the player's reputation (docs §9) a geography: a deed is known where the rumour has
     reached.
10. **Information as goods.** Star charts, data cores and rumours of uncracked baubles can be sold.
    This is the exotics category made playable.

### D. Values, ethics and myth (medium value)

11. **Ethics per polity.**
    - Attitudes to bauble cracking (sacred or salvage), artifact trade, quarantine and railgun relief to
      foreigners.
    - Conflicting ethics add suspicion: a creed that holds baubles sacred is outraged when a neighbour
      cracks one. This makes bauble windfalls a diplomatic event, as DF makes artifacts a cause of
      conflict.
12. **Myths of the earlier Occupations.** Each cradle gets a generated account of why the Occupations
    fell and what the baubles are. Polities inherit it, mutate it and fight over it, which feeds
    ideology and ethics.

### E. Agents and level of detail (later phases)

13. **Roaming agents as megabeast analogues.**
    - Pirate fleets and derelict hunters that raid along the routes, become notorious (infamy without a
      polity) and can be hunted or joined.
    - They are the counterpart of DF's megabeasts and bandits, and they generate events in quiet
      regions.
14. **Refugees and migration.** War, plague and famine send people along the routes to friendly
    habitats, carrying culture and sometimes disease (DF migrant waves).
15. **Detail on demand.** Keep the abstract yearly model everywhere. Around the player's ship, run the
    figures, ships and incidents of nearby habitats in more detail, the way DF loads only the region
    around the player.

### F. World creation (low effort)

16. **Rejection criteria and world parameters.**
    - Let `pregen` reject and redraw worlds whose history is dull or degenerate: for example no state
      over 100 habitats, fewer than 5 epidemics, or one hegemon holding everything.
    - Expose DF-style parameters: history length, number of cradles, incident rates (a "savagery"
      dial), sunjammer reach.
17. **Legends export.** Write the chronicle as JSON or XML, like DF's legends export, so players and
    tools can make maps and timelines of a world.

## 4. Suggested order

1. ~~Group incidents into collections, and give every line a cause and an agent (A4–A5).~~ Done.
2. ~~Store a decadal record per habitat and show it in the panel (A1), plus significance and epithets
   (A2).~~ Done.
3. ~~Notable figures and succession (B6–B7), grudges (B8).~~ Done.
4. Rumours on the routes, tied to the player's reputation (C9). Bones (alien skulls with a reach in
   AU) are already traded, ready to carry news faster than ships.
5. Ethics and myth (D11–D12), then agents and migration (E13–E14).

## Sources

- [Dwarf Fortress — Wikipedia](https://en.wikipedia.org/wiki/Dwarf_Fortress)
- [Tarn Adams — Wikipedia](https://en.wikipedia.org/wiki/Tarn_Adams)
- [World generation (DF wiki)](https://www.dwarffortresswiki.org/index.php/World) and
  [v0.31 Advanced world generation](https://www.dwarffortresswiki.org/index.php/v0.31:Advanced_world_generation)
- [Rumor (DF wiki)](https://www.dwarffortresswiki.org/index.php/Rumor),
  [Knowledge (DF wiki)](https://dwarffortresswiki.org/Knowledge),
  [World activities (DF wiki)](https://dwarffortresswiki.org/World%20activities)
- [Bay 12 development log, 2013](https://www.bay12games.com/dwarves/dev_2013.html)
- T. Adams, "Simulation Principles from Dwarf Fortress", *Game AI Pro* ch. 41
  ([CRC](https://www.taylorfrancis.com/books/9781482254808/chapters/10.1201/b18373-47))
- T. Short & T. Adams (eds.), *Procedural Storytelling in Game Design*, CRC Press 2019
  ([publisher](https://www.routledge.com/Procedural-Storytelling-in-Game-Design-1st-Edition/Short-Adams/p/book/9781138595309)),
  especially Adams, "Emergent Narrative in Dwarf Fortress", and Grinblat, "Generating Histories"
- [Interview: the making of Dwarf Fortress (Game Developer)](https://gamedeveloper.com/design/interview-the-making-of-dwarf-fortress)
- [Dwarf Fortress' creator on how he's 42% towards simulating existence (PC Gamer)](https://pcgamer.com/dwarf-fortress-creator-on-how-hes-42-towards-simulating-existence)
- [2006: Dwarf Fortress (50 Years of Text Games)](https://if50.substack.com/p/2006-dwarf-fortress)
