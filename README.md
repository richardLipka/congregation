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
| 2 Ship flight dynamics       | Next                                                                                                                                                                                                                                                            |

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
**O** for orbit lines · **Home** for the overview · **Esc** to clear the selection.

## Layout

```
src/sim      pure simulation (no DOM, no three.js, seeded RNG only): constants, Kepler, generator, ephemeris
src/render   three.js nav map (floating origin, instanced markers, orbit lines)
src/ui       React HUD and UI store
test         unit and physics validation tests
e2e          Playwright tests
tools        standalone physics calculators
```
