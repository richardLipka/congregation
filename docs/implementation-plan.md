# Congregation — tech stack and implementation plan

See [design-spec.md](design-spec.md) for the world and physics.

## 1. Is "thousands of habitats" manageable?

Yes, easily, *because habitats do not need N-body integration* (design-spec §2.1):

| Task | Cost for 10,000 habitats | Notes |
|---|---|---|
| Kepler position solve | ~1 ms/frame in JS (float64) | Closed form, exact at any time warp |
| Upload camera-relative positions to GPU | 120 kB/frame | Instanced sprites/meshes, 1 draw call |
| Orbit ellipses | 1 instanced draw call | Ellipse generated in vertex shader from elements |
| Picking / hover | Spatial grid or GPU picking | |
| Close-approach / MOID check at generation | O(n·k) with neighbour bins by *a* | Done once, offline/seeded |

Limits come from *content* and *UI clutter* (labels, LOD, filters), not physics. 100k objects would still be feasible (GPU compute for Kepler). True N-body is used only for the player's ship, NPC ships in focus and, optionally, a few massive bodies.

## 2. Recommended stack

> Full comparison across all game modes (nav map, top-down ship management, isometric habitat tactics, sensor-based combat) is in [technology-analysis.md](technology-analysis.md). Result: one TypeScript codebase, **Three.js for every mode** (perspective for the map, orthographic top-down for the ship, orthographic isometric for habitats/boarding, ortho sensor plot for combat), React for UI, rot.js for grid FOV/pathfinding. Godot 4 is the fallback if the iso spike fails.

| Layer | Choice | Why |
|---|---|---|
| Language | **TypeScript** (strict) | JS preferred; types are essential for units/frames in physics code |
| Build/dev | **Vite** + Vitest + ESLint/Prettier, Playwright for e2e | Same toolchain as your `space-game` |
| 3D rendering | **Three.js** (WebGPU renderer with WebGL2 fallback) | Mature, flexible, good instancing and custom shaders; works for both nav map and later local scenes |
| Simulation core | Pure TS package, **no DOM**, running in a **Web Worker** | Deterministic, testable headless, never blocks rendering. Float64 SoA (`Float64Array`) layout |
| Heavy numerics (later, only if profiling says so) | Rust → WASM (`wasm-bindgen`) for trajectory optimiser | Kepler/Lambert in TS is fast enough; keep the option open |
| UI / HUD | **React** (or Solid) overlay on top of the canvas | Panels, tables, porkchop plots. Game loop stays outside React |
| Charts (porkchop, Δv plots) | Canvas 2D / custom WebGL heatmap | Lightweight |
| Game state (later phases) | ECS: **bitecs** or **koota** | Ships, crew, combat entities |
| Local rigid-body physics (combat, interiors) | **Rapier** (WASM) | Collisions, docking, characters; custom gravity per habitat type (spin + Coriolis, point-mass BH) |
| Persistence | IndexedDB (saves), JSON schemas (zod) for content | |
| Desktop build (optional) | Tauri | Small binary, no Electron bloat |
| Validation | Python notebook with `hapsira`/poliastro or Orekit reference cases | Golden tests for Kepler/Lambert/propagator |

**Alternative considered:** Godot 4 (double-precision build) or Unity would help most in the later FPS-like station exploration. The core of this game is the nav map and simulation, where a web stack is strongest and iteration is fastest. The physics core is engine-agnostic anyway, so it can be ported if that phase ever demands it.

### Precision rules (important for a 7 AU system)
* **All simulation in float64 SI** (m, s, kg). 7 AU = 10¹² m gives ~10⁻⁴ m precision, which is fine.
* **Sim time** is float64 seconds since epoch. Compute mean anomaly as `M0 + n·(t − t0)` reduced mod 2π in float64 before any float32 use.
* **Rendering is camera-relative (floating origin):** subtract the camera position in float64 on the CPU, then send float32 offsets to the GPU. Use a **logarithmic depth buffer** (range from metres to AU).
* Separate **frames**: heliocentric ecliptic (HCI), habitat-local rotating frame (for interiors), and the target's LVLH (for rendezvous/combat).

## 3. Architecture

```
┌──────────── main thread ─────────────┐        ┌──────────── sim worker ─────────────┐
│ Three.js renderer (nav map / local)   │◄──────│ Clock (t, warp, pause)               │
│ React HUD                             │ state  │ Ephemeris: habitat Kepler (SoA)       │
│ Input → commands                      │──────►│ Ship integrator (RK45 + events)       │
│ Interpolation between sim snapshots   │ cmds   │ Planner: Lambert/porkchop, low-thrust │
└───────────────────────────────────────┘        │ Guidance (Q-law / sail steering)      │
                                                 │ Light-delay event bus                 │
                                                 └───────────────────────────────────────┘
```
* Habitat positions can be computed on *both* sides from the same elements (deterministic), so the worker sends only ship state and events, not 10k positions.
* Planner jobs (porkchop, trajectory optimisation) run in a second worker pool so they don't stall the clock.
* Sim core packages: `orbits/` (elements, Kepler, universal variables, Lambert), `integrate/` (RK45/RKF78, events), `forces/` (gravity, sail, ion), `planner/`, `guidance/`, `world/` (generator, habitats), `units/`.

## 4. Phases and milestones

### Phase 0: Foundation (≈1–2 weeks)
* **Technology spikes** (technology-analysis §6): nav map, curved iso map, top-down ship, sensor plot. Confirm or revise the engine choice.
* Vite + TS + Vitest + ESLint + CI repo as workspaces: `sim-core` (no DOM deps), `game`, `ui`, `tools`.
* Constants, unit helpers, vector math in float64 (own small lib, no allocations in hot loops).
* Validation harness: golden cases against reference data (Kepler, Lambert test vectors, energy and angular-momentum conservation).
* **Exit:** `npm test` runs physics golden tests and the headless sim prints positions.

### Phase 1: Orbital system and nav map ← *first playable focus*
1. **World generator** (seeded): habitat types and their distributions, orbits in the 0.4–3.5 AU band plus exotics, MOID rejection, 1-light-hour check, names, factions. Output a JSON file.
2. **Ephemeris:** vectorised Kepler for all habitats at time t.
3. **Nav map renderer:** Sun, instanced habitat markers (type-coloured, screen-space size), instanced orbit ellipses with LOD and fade, ecliptic grid, AU rings, log zoom from 10 AU down to 1,000 km, smooth camera fly-to.
4. **Time control:** pause, 1× … 10⁷×, date display, "jump to date".
5. **Interaction:** hover and select, info panel (type, g, spin, mass, orbit, period), search and filter by type or faction, distance and **light-delay ruler** between any two objects.
6. **Performance target:** 10,000 habitats at 60 fps at all warps on a mid-range laptop.
* **Exit:** an explorable living system you can scrub through time.

### Phase 2: Ship flight dynamics

> **Status (implemented):** ship spec (starter sunjammer: 400 t dry, 200 t propellant, 2 kN / 3,500 s ion drive at 49 MW, 120 km² sail with a꜀ ≈ 1.5 mm/s²), ion and ideal-sail forces (sail force scaled by an efficiency factor; full optical model later), Dormand–Prince 5(4) for powered arcs, exact universal-variable Kepler for coasts, arcs split at plan boundaries and at propellant depletion, flight plans of overlapping ion and sail segments (direction presets plus RTN angles; sail cone/clock angles with presets), predicted trajectory coloured by thrust mode, closest approach to a target, and docking within 100,000 km by paying the velocity match in propellant.
> Deviations: prediction runs on the main thread (a few ms; moves to a worker with the Phase 3 planner); habitat gravity is left out at nav-map scale (≤10⁻⁸ m/s² beyond 1,000 km) and comes with the local/rendezvous frame in Phase 3/5; refuelling is free until the economy exists.

* Ship state, mass model, ion engine (thrust, I_sp, power, propellant), ideal sail (then optical), attitude as a commanded direction (no rotational dynamics yet).
* Integrator with adaptive step and events; switch to exact Kepler while coasting.
* **Trajectory prediction line** (future path with planned burns/sail schedule), recomputed in the worker.
* Manual control: burn nodes (Δv vector, duration), sail-attitude schedule (cone/clock angles over time).
* Near-habitat gravity (point mass for swallowers; spin habitats treated as small masses).
* **Exit:** fly from A to B by hand and see fuel, time and comm delay.

### Phase 3: Navigation computer

> **Status (implemented):** universal-variable Lambert solver; porkchop grid (48 × 48, departure × flight time → impulsive Δv) screened for the ship's propellant (15 % finite-burn margin) and thrust (burn time ≤ half the flight); a closed-loop autopilot that flies each candidate in full with the real ion and sail physics: Lambert velocity-to-be-gained guidance for the transfer (sail steered with the locally optimal cone angle, ion drive makes up the rest), then ZEM/ZEV terminal guidance down to 50,000 km and 100 m/s with propellant left to dock. The autopilot's output is an ordinary flight plan of short steering segments, so the ship executes exactly what was simulated. Suggested routes are Fastest (earliest arrival, Δv cap bisected until the route flies), Balanced (earliest within 30 % of the cheapest) and Cheapest; any porkchop cell can be simulated with a click. Planning runs in a Web Worker (about 0.1–2 s). Engaging docks automatically on arrival and pauses time.
> Later additions: a **Sail first** drive (now the default). It keeps Lambert velocity-to-be-gained guidance for the whole transfer but spreads each velocity change over a horizon (30 % of the time left, at most 60 days) so the sail can give it; sail attitude and duty cycle are chosen to come closest to the wanted acceleration (a sail is throttled by turning it edge-on), and the ion drive only tops up a shortfall of more than 5 % of its thrust. The rendezvous takes at least half the flight, so the sail does much of the braking too. Its routes are screened with the sail credited for 8 % of its full push over the flight, and offered as Fastest, Balanced and Least propellant. From a 1 AU port this uses 16–22 t instead of 45–86 t for 0.8–1.15 AU and 10–25 % less farther out. **Reach** (`src/sim/nav/reach.ts`): each leg is estimated from a Hohmann transfer, a plane change at the faster end and a phasing allowance for near co-orbital pairs (on average within a few per cent of the porkchop minimum, single legs up to 40 % off). A layered search (fewest refuelling stops first, then earliest arrival) over the ports that let the ship dock gives every habitat's number of stops and the route. It runs in the nav worker in about 1 s for 10,000 habitats. It feeds a **Reach** map mode, a line in the habitat panel and navigation computer, and **voyages**: "Sail via stops" targets the first stop; on docking the ship refuels, targets the next and reopens the navigation computer.
> Direction and ship design (see `docs/navigation-sails.md`): sail-first screening now splits each end of a Lambert transfer into its sunward part (ion drive only) and the rest (the sail, as far as its push at that end allows in the time spent on it; `src/sim/nav/sailBudget.ts`), fitted to flown routes without bias (scatter about ±2×); the reach estimate uses the same budget. "Least propellant" flies the six most promising cells and keeps the best. In the rendezvous the ion drive waits for large shortfalls during the first 65 %, since the direction the sail cannot push turns as the ship moves. Ships are built from a `ShipDesign` (hull, sail area × film density, power plant from ion power ÷ specific power, tanks at 5 % of capacity) with four presets, and can be refitted in port.
> A sail-only spiral (Lyapunov orbit matching, then phasing) was tried and dropped. The sail's light pressure is a quarter of the Sun's pull at 1 AU, so it changes the ship's orbital rate, and osculating-element feedback did not converge on phase. Long multi-revolution sail transfers would need that, or a trajectory optimiser.
> Deviations: terminal guidance is heliocentric ZEM/ZEV rather than CW/Hill (the same law works from 10⁷ km down to docking range, and CW returns with the local frame in Phase 5); there is no sail-only autopilot, because a sail cannot brake sunward for a rendezvous (Sail first comes closest); "safest" and hostile-zone avoidance wait for factions in Phase 5; no periodic re-planning in flight yet because the plan is flown open-loop with the same integrator and deviation stays at the metre level.
* Lambert solver and **porkchop plot** (departure × time of flight → Δv) between ship and any habitat.
* Low-thrust estimate: Δv → burn time/propellant; sail-only time estimate; mixed mode.
* **Auto-plan:** choose a porkchop cell, generate a low-thrust trajectory (Sims–Flanagan or shape-based), then a **guidance law** flies it with periodic re-planning.
* Rendezvous terminal phase (CW/Hill) down to docking range.
* Route comparison table: fastest / cheapest / sail-only / safest (min Sun distance, avoids hostile zones).
* **Exit:** "Plot course to X" gives options with ETA, propellant and risk, and the ship flies itself at warp.

### Society and history (added after Phase 3)

> **Status (implemented):** the first yearly model ([society-model.md](society-model.md)) has been
> replaced by the [history engine](history-engine-design.md), which records 800 years of the Occupation
> day by day and runs on in a worker during play as the one live world. It has courts, wars on real
> transfers, baubles, plagues, faiths, guilds, pirates, AIs, factions, markets for 84 goods with merchant
> sunjammers, railgun relief and the captain's reputation with docking refusals (Milestone 10). Its
> prices are the hook for the Phase 4 economy.

### Phase 4: Ship management and economy

> **Design:** [ship-systems-design.md](ship-systems-design.md) analyses the ship model for this phase
> and the next: one budget of mass, power, heat, volume and crew; life support; a crew of 6–20 named
> people; cargo; railguns limited by heat; combat by range bands; damage control; turn-based boarding.
>
> **Done — step 1, fittings and ratings:** 29 fittings (quarters, life support, holds, radiators,
> reactor, pulse stores and sinks, railguns, specialist rooms) cost mass, deck tiles, power, heat, crew
> and quoins. The refit yard shows what they give (crew by role, stores, comfort, cargo, cooling,
> sustained fire and what limits it) and refuses a design that cannot sail. Six archetypes, among them a
> privateer and a bauble-cracker; `npm run ship-balance` compares them (src/sim/ship/parts.ts,
> ratings.ts).
>
> **Done — step 2, deck plan:** the interior fittings are rooms of fixed footprints on a 1 m grid,
> deck by deck, joined by halls and by shafts through every deck. Doors follow from where rooms touch
> each other or a hall, so rooms may open only onto their neighbours; a room the bridge cannot reach
> keeps the ship in port. Every fitting has a vitality (vital, important, useful, expendable), and the
> plan rates how much vital wall faces space: hits come in through the hull. The automatic layout grows
> like an onion: crossing halls, the vital rooms round them, a ring hall with spokes, and the holds,
> stores and sinks outside as the shell. The editor moves, turns and stows rooms, paints halls, adds
> shafts and decks, and shows the hull and any exposed vital room. Halls and shafts add frame mass. The
> same plan, read-only, is the top-down view of the ship (src/sim/ship/deck.ts, src/ui/DeckPlan.tsx).
>
> **Done — step 3, crew and life support:** the ship's company is six to twenty named hands with a
> role, a craft, traits, a wage, morale and health. The hands become people of the live world (born at
> their port, now and then younger kin of the realm's court), and their deaths and desertions enter
> the chronicle. They are signed on in ports, where who is looking for a berth depends on the port
> (augurs and field-readers by the baubles, bone readers hardly anywhere), and paid monthly from the
> captain's purse. Day by day, at any warp, they eat the stores at sea; comfort, fresh food, pay owed
> and months at sea set their morale; unhappy hands desert in port, and hunger or lack of air kills.
> Too few or unskilled sail hands and engineers work the sail and drive below their built figures. The
> augur reads the recorded openings of the baubles (more years and narrower windows with craft) and
> foresees the next; news comes by ship, as old as its voyage to the last port, unless a bone reader
> hears it the day it happens (src/sim/ship/crew.ts, src/hist/crewing.ts, src/crewLoop.ts,
> src/ui/CrewPanel.tsx).
>
> **Done — people in port:** a port's people (harbourmaster, guild factors, brokers, a priest, a
> faction's organiser, a fence near an outlaw base, field-readers at baubles, an officer at a capital or a
> besieged port, talkers) are drawn on docking from the port's record and the live world, for tenures
> that end with time, conquest, plague or raid; nobody is stored but the captain's acquaintances. They
> tell or sell rumours by trust, take a round, and give errands (letters to ports, word to ships)
> (docs/port-people-design.md §8; src/sim/port/people.ts, src/portLoop.ts, src/ui/PortPanel.tsx).
>
> **Done — reach from where things are now, and the ship's stations:** each leg of the reach estimate
> waits for its real window (the phase of the two orbits on the day it would leave, from the ship's
> position in flight), recomputed every game day instead of only on docking or every ten days of
> flight. The ship's stations (helm, flight plan, sunjammers, crew, decks, refit, follow) sit in a bar
> on the left edge, one open at a time, each with a key (N, P, S, C, D, Y, G); the crew's badge shows
> hands asking for help with their goals (src/ui/StationBar.tsx, src/sim/nav/reach.ts windowWait).
> Port people generated on demand are proposed in docs/port-people-design.md.
>
> **Done — crew backgrounds:** every hand has a past drawn from the recorded history near their home
> and in their lifetime: ships they served on, battles their realm fought, raids, risings, plagues,
> bauble openings. From it come knacks (some act now: naming a known ship on sight, sharper augury,
> cheaper stores in their faith's ports), sympathies and antipathies that move morale in port and under
> a flag, a personal goal the hand asks of the captain (left unmet too long, they leave), and rumours
> they tell a captain they trust or sell, some of them false (src/sim/ship/background.ts,
> docs/crew-backgrounds-design.md).
>
> **Done — contacts and intercepts:** other sunjammers are contacts, not the world's truth: seen by the
> ship's instruments (sails shine in sunlight: bigger sails nearer the Sun are seen farther) and tracked
> with an error that shrinks the longer they are watched, or reported by name in port. Merchants keep to
> their transfer arcs, so a contact is a body the navigation computer can aim at: a rendezvous comes
> alongside, a flyby passes close without braking, shadowing follows at a distance; the ship then keeps
> station until it breaks off or the other ship makes port. A close pass identifies the hull (the
> identification minigame is left for the sensor plot of the combat step) (src/contacts.ts,
> src/ui/ContactsPanel.tsx, src/sim/nav/bodies.ts).

* **Top-down ship view** (ortho camera): deck grid, rooms, crew walking (rot.js A\*), jobs and needs (utility AI).
* Ship editor on the same grid; the ship layout is the single model reused by combat damage and boarding maps.
* Modules: reactor, radiators, propellant tanks, sail (area, a_c, damage), holds, crew quarters, sensors, weapons.
* Crew roles (incl. bone reader → instant comms), consumables and morale.
* Quoins economy: markets per habitat, prices propagating at light speed, contracts and bauble-opening schedules.
* Save/load.

### Phase 5: Local space and combat (real-time, pausable)
* Switch from the nav map to a local scene when within ~10⁴ km of a target; the LVLH frame is shared with the global sim.
* **Sensor plot** as the main combat view: emissions (drive plume, radiator IR, sail glint, active radar pings), detection probability, contacts → tracks with uncertainty ellipses, light-lagged positions.
* Fire control: firing solutions on predicted positions (slug/missile travel time + light lag), beams, sail-cutting.
* **Damage control** in the top-down ship view during combat (same sim): breaches, fires, power rerouting, crew repair jobs.
* AI ships using the same guidance and planner code as the player.

### Phase 6: Habitat and bauble exploration
* **Isometric tactical mode** (ortho iso camera, rotatable) using the *same interior grid engine* as ships: turns or pausable realtime, LOS/cover, fog of war; boarding actions reuse it on ship layouts.
* Habitats are big, so tactical maps are **flat local patches** (constant gravity per patch); the whole habitat is a **plan map** for choosing districts and patches.
* Interior scenes per type with correct gravity:
  * cylinder/rock: spin gravity + Coriolis (Rapier with a custom per-body force), weightless at the axis;
  * swallower: radial gravity with 1/r² falloff, pressure canopy, core containment;
  * bauble: timed field opening, salvage, traps.
* Procedural or modular interiors; docking sequence (spin matching).

### Phase 7: Content and narrative
* History layers of Occupations, factions, quests, alien species, ghost-tech items.

## 5. Risks and mitigations
| Risk | Mitigation |
|---|---|
| Low-thrust optimisation is hard to make robust | Ship it as "planner suggests, guidance corrects" and never require an optimal solution. Fall back to Lambert + spiral heuristics |
| Float precision artefacts (jitter at close zoom) | Floating origin + log depth from day 1 |
| Map clutter with 10k objects | LOD: labels only for selected/filtered/near; cluster markers at far zoom |
| Real travel times feel too long | a_c/thrust are tuning knobs; high warp; auto-pilot + event interrupts ("contact!", "bauble opening") |
| Scope creep in later phases | Phases 1–3 form a complete "navigation sandbox" that is valuable on its own |

## 6. Next concrete step
Build the new history engine ([history-engine-design.md](history-engine-design.md)): an offline,
day-by-day simulation of 800 years of the Occupation with leaders, wars on real transfers, baubles with
hidden opening cycles and mining, and a replay mode in the game. Start with its milestone 1 (clock,
transfer service, colony voyages, replay timeline). Phase 4 (ship management and economy) follows, built
on the economy the new engine produces.
