# Congregation (prototype)

A space game set in a swarm of thousands of habitats orbiting an old sun. It takes its mood from
Alastair Reynolds' _Revenger_ (sunjammers, spun worlds, worlds with tiny black holes at their core,
baubles), with honest Newtonian orbital mechanics.

**Play in the browser: https://richardlipka.github.io/congregation/** (deployed automatically after CI
passes on `main`; try `?count=20000` or `?seed=7`).

Design docs:

- [World and physics spec](docs/design-spec.md): system scale, habitat physics (black-hole sizing,
  spin gravity), sails, ion drives and navigation maths
- [Technology analysis](docs/technology-analysis.md): engine choice across all planned game modes
- [Implementation plan](docs/implementation-plan.md): phases and milestones
- [Society, economy and history model](docs/society-model.md): settlement, prosperity indices, trade,
  polities, alliances and wars, incidents, epidemics, railgun relief, factions, 84 goods, legends
  (notable people, succession, grudges, famines, renamed habitats, decadal records, epithets)
- [What Dwarf Fortress's world generation can teach us](docs/dwarf-fortress-analysis.md): published
  techniques and prioritized suggestions for the simulation and each habitat's history
- [Sails, directions and ship design](docs/navigation-sails.md): where the sail helps, how sail size
  changes the push, ship designs
- [History engine design](docs/history-engine-design.md): the planned offline engine for 800 years of
  the Occupation at a daily step: leaders with traits, wars on real transfers, baubles with hidden
  opening cycles, mining, plagues, faiths, guilds, pirates, AIs, and a replay in the game

## Status

| Phase                        | State                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 0 Foundation                 | Done: Vite + TypeScript + Vitest + Playwright + ESLint/Prettier, pure deterministic `src/sim` (lint-enforced boundary), CI                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| 1 Orbital system and nav map | First playable: seeded generator (nested orbital lanes, 4 habitat types, exotic lanes, 1-light-hour envelope), exact Kepler ephemeris, 3D map with floating origin, time warp up to 1 yr/s, search, filters, follow, info panel, distance and light-delay ruler                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| 2 Ship flight dynamics       | Done: ion drive + solar sail physics, flight plan editor (timed ion/sail segments), predicted trajectory, closest approach to a target, docking paid in propellant, ship status (propellant, Δv, accelerations, signal delay)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Society and history          | Done: 600-year history of the Occupation (cradles, sunjammer colonisation, development, trade, polities with trust and suspicion, alliances and blocs, wars, factions within one sunjammer flight that rise and secede, federations, catastrophes; solar flares, collisions, hydroponic collapses, epidemics spread by sunjammers, cracked baubles and artifacts; railgun food relief between fellow and allied habitats; legends with about 7,000 notable people, heads of state and contested successions, grudges and wars of vengeance, named famines and flares, renamed habitats, decadal records and epithets), six prosperity indices per habitat, markets for 84 goods in seven categories (including ship parts that merchants buy as their rigging wears, and alien bones), political/prosperity/standing/plague map views, chronicle with factions, epidemics, artifacts and timeline and a slider into the past, 1500 merchant sunjammers, player reputation; stored per world, keeps running in play |
| 3 Navigation computer        | Done: Lambert porkchop plot screened for the ship's propellant and thrust, suggested routes (fastest / balanced / cheapest or least propellant) each flown in full by a closed-loop autopilot (sail first, ion + sail, or ion), click any cell to simulate it, engage and the ship flies itself and docks; reach map and voyages through refuelling stops                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |

## Run

```sh
npm install
npm run dev        # http://localhost:5175  (?seed=13&count=10000, count up to 50000)
npm run pregen     # store the history of a world: public/worlds/w{seed}-{count}.json (args: seed count …)
npm run check      # lint + format + typecheck + unit tests
npm run test:e2e   # Playwright smoke test
npm run physics:numbers   # prints the habitat / black hole / propulsion tables used in the spec
```

## Controls

Drag to rotate · right-drag to pan · wheel to zoom · click to select · double-click or **F** to follow ·
**Shift+click** to measure distance and light delay · **Space** to pause · **,** **.** to change warp ·
**O** for orbit lines · **Home** for the overview · **Esc** to clear the selection · **T** to set the selected
habitat as navigation target · **N** for the navigation computer · **G** to follow your ship · **H** for
the chronicle · **M** to cycle the map colours (type, polities, prosperity, standing, plague, reach).

Flying: your ship starts docked. Add ion burns and sail segments in the flight plan panel; the ship departs
when the first segment starts. The trajectory is coloured by mode (grey coast, gold sail, cyan ion) and
shows the closest approach to your target. Within 100,000 km of a habitat you can dock, paying the
velocity difference in propellant.

Autopilot: set a target (**T**) and open the navigation computer (**N**, which pauses time). The porkchop
chart shows, for every departure date and flight time, the propellant a sail-first flight should need (or
the impulsive Δv for the other drives); bright is cheap, hatched is beyond your ship. A sail cannot push
sunward, so the cheapest windows sit near the Hohmann flight time (see
[docs/navigation-sails.md](docs/navigation-sails.md)). Pick one of the suggested routes (or click a cell to simulate it) and press **Engage**. The ship
waits docked until departure, flies the route, docks on arrival and pauses the game. The drive defaults to
**Sail first**: the sail does all it can and the ion drive only tops up, so routes are slower but need a
fraction of the propellant; **Ion + sail** and **Ion** fly faster.

Reach: the **Reach** map colours every habitat by how many refuelling stops your ship needs to get there
(an estimate). A habitat's panel names the stops; **Sail via stops** targets the first one, and at each
stop the ship refuels, targets the next and reopens the navigation computer.

Refit: while docked, **⚙ Refit** in the ship panel rebuilds the sunjammer from a design (Starter, Gossamer
clipper, Bulk hauler, Courier) or from its parts: hull, sail area and film density, tanks, ion thrust and
specific impulse, power plant. Dry mass follows from the parts, so a bigger sail or drive also weighs
more; the panel compares the old and new ship and charts sail push against sail area.

Start: the start screen picks the year of the Occupation to begin in (800 by default) and a home
habitat held then; you are a ship's captain born there. `?year=Y&home=H` skips it.

Replay: **⏳ Replay** (**R**) plays back the history of the Occupation from the landing of the cradles
up to the current day, never beyond: a timeline with play, speeds from a day to fifty years per second,
and jumps to epochs. The map shows the system on that day, habitats coloured by who held them (or their
faith), and ships in flight on their real transfer arcs. **📜 Book** (**B**) holds the dynasties (houses,
reigns, people and their families) and charts of the years, each linked to that year's chronicle.

The history is recorded offline by the history engine
([docs/history-engine-design.md](docs/history-engine-design.md)), with keyframes from which the game
resumes it live in a worker:

```powershell
npm run history
```

It takes about ten minutes for the default world and writes `public/history/w13-10000/`; options:
`-- --seed 7 --count 3000 --years 200`, and `-- --strict 1` to fail on an unhealthy or over-budget
history. The output is not kept in git: CI makes it whenever the engine changes, caches it, and the
end-to-end tests and the Pages build use it.

## Layout

```
src/sim      pure simulation (no DOM, no three.js, seeded RNG only): constants, Kepler, generator, ephemeris
src/sim/ship ship physics: ion + sail forces, integrator, flight plans, prediction, docking
src/sim/nav  navigation: Lambert, sail steering, autopilot guidance, porkchop and route suggestions,
             reach and refuelling stops
src/sim/society  history and society: settlement, prosperity, trade, polities, trust/suspicion, wars,
                 incidents, epidemics, railgun relief, factions, artifacts, legends, goods and prices,
                 merchant fleet, player reputation, stored history (snapshots)
public/worlds    pregenerated world histories (npm run pregen)
src/hist     history engine (offline, day by day): calendar, event queue, transfer planning, settlement,
             recording, replay
public/history   recorded histories for the replay (npm run history)
src/nav      Web Worker that runs the navigation computer off the main thread
src/render   three.js nav map (floating origin, instanced markers, orbit lines)
src/ui       React HUD and UI store
test         unit and physics validation tests
e2e          Playwright tests
tools        standalone physics calculators
```
