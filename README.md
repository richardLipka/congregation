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

## Status

| Phase                        | State                                                                                                                                                                                                                                                           |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0 Foundation                 | Done: Vite + TypeScript + Vitest + Playwright + ESLint/Prettier, pure deterministic `src/sim` (lint-enforced boundary), CI                                                                                                                                      |
| 1 Orbital system and nav map | First playable: seeded generator (nested orbital lanes, 4 habitat types, exotic lanes, 1-light-hour envelope), exact Kepler ephemeris, 3D map with floating origin, time warp up to 1 yr/s, search, filters, follow, info panel, distance and light-delay ruler |
| 2 Ship flight dynamics       | Done: ion drive + solar sail physics, flight plan editor (timed ion/sail segments), predicted trajectory, closest approach to a target, docking paid in propellant, ship status (propellant, Δv, accelerations, signal delay)                                   |
| 3 Navigation computer        | Done: Lambert porkchop plot screened for the ship's propellant and thrust, suggested routes (fastest / balanced / cheapest) each flown in full by a closed-loop ion + sail autopilot, click any cell to simulate it, engage and the ship flies itself and docks |

## Run

```sh
npm install
npm run dev        # http://localhost:5175  (?seed=13&count=5000, count up to 50000)
npm run check      # lint + format + typecheck + unit tests
npm run test:e2e   # Playwright smoke test
npm run physics:numbers   # prints the habitat / black hole / propulsion tables used in the spec
```

## Controls

Drag to rotate · right-drag to pan · wheel to zoom · click to select · double-click or **F** to follow ·
**Shift+click** to measure distance and light delay · **Space** to pause · **,** **.** to change warp ·
**O** for orbit lines · **Home** for the overview · **Esc** to clear the selection · **T** to set the selected
habitat as navigation target · **N** for the navigation computer · **G** to follow your ship.

Flying: your ship starts docked. Add ion burns and sail segments in the flight plan panel; the ship departs
when the first segment starts. The trajectory is coloured by mode (grey coast, gold sail, cyan ion) and
shows the closest approach to your target. Within 100,000 km of a habitat you can dock, paying the
velocity difference in propellant.

Autopilot: set a target (**T**) and open the navigation computer (**N**, which pauses time). The porkchop
chart shows the impulsive Δv for every departure date and flight time; bright is cheap, hatched is beyond
your ship. Pick one of the suggested routes (or click a cell to simulate it) and press **Engage**. The ship
waits docked until departure, flies the route, docks on arrival and pauses the game.

## Layout

```
src/sim      pure simulation (no DOM, no three.js, seeded RNG only): constants, Kepler, generator, ephemeris
src/sim/ship ship physics: ion + sail forces, integrator, flight plans, prediction, docking
src/sim/nav  navigation: Lambert, sail steering, autopilot guidance, porkchop and route suggestions
src/nav      Web Worker that runs the navigation computer off the main thread
src/render   three.js nav map (floating origin, instanced markers, orbit lines)
src/ui       React HUD and UI store
test         unit and physics validation tests
e2e          Playwright tests
tools        standalone physics calculators
```
