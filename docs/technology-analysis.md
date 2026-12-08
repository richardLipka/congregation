# Congregation — technology analysis

Decide the engine and libraries *before* Phase 1, looking at every game mode, not just the nav map.

## 1. What the game needs, mode by mode

| Mode | View | Realtime? | Technical needs |
|---|---|---|---|
| **A. System navigation** | 3D perspective, 10⁻³…10 AU zoom | Time warp, pause | float64 sim, floating origin, log depth, 10k instanced objects + orbit lines, heavy planner UI (porkchop, tables) |
| **B. Ship management** | Top-down cutaway of the ship, crew walking (FTL / Space Haven / RimWorld style) | Pausable realtime | Tile/room grid, crew AI and jobs, pathfinding, resource networks (power, heat, air, propellant), lots of UI panels, sprite animation |
| **C. Habitat exploration** | Isometric tactical (XCOM / Jagged Alliance / Shadowrun-like) on flat local patches; whole habitat as a plan map | Turn-based or pausable | Grid with elevation, line of sight and cover, fog of war, pathfinding, per-patch gravity, camera rotation, level authoring |
| **D. Space combat** | Tactical sensor plot (2D/2.5D, Nebulous/Highfleet/submarine-like), 3D at short range | Pausable realtime, time compression | Sensor model (emissions, detection, light lag, contacts and tracks with uncertainty), firing solutions on predicted positions, projectile/beam travel time, component damage + damage control (links into mode B: crew repair rooms on the ship plan) |
| Shared | — | — | One deterministic sim core, save/load of everything, modding/content data, desktop distribution |

Observations that drive the choice:
1. **It's a UI-heavy simulation game.** Modes A, B and D are mostly *panels, plots, lists and overlays*. The best UI technology is HTML/CSS (React), and engine UIs are weaker for dense data UIs.
2. **Mode B and D share the ship.** The ship plan from B *is* the damage model in D (your `space-game` proved the "construction decides how it fails" idea). The ship should be one data model drawn by two views.
3. **Habitat maps are local and flat.** Habitats are kilometres across, while a tactical map covers ~50–200 m, so curvature is negligible (on a 1 km cylinder a 100 m patch deviates by about 1 m). Tactical maps are **flat local patches** (with elevation and multiple levels); the whole habitat is shown only as a **plan/overview map** (district selection, travel between patches). Gravity per patch is a constant vector and magnitude (e.g. 0.83 g on an upper level of a swallower world), plus a Coriolis tag on spun habitats.
4. **Rendering is never the bottleneck.** None of the modes needs AAA graphics; the hard parts are simulation, AI and UI.

## 2. Candidates

### 2.1 Web stack: TypeScript + Three.js (+ React UI)
* **A:** best fit (full control over precision, instancing, shaders).
* **B:** Three.js with a top-down ortho camera and sprites/quads or low-poly. Fine. Alternatively a 2D layer in PixiJS.
* **C:** ortho camera over 3D tiles/props handles curvature, elevation, rotation and lighting naturally. Grid logic (A\*, LOS, cover) is plain TS.
* **D:** 2D sensor plot in Canvas/SVG/Three, plus a 3D close-range view in the same renderer.
* UI: React/DOM over the canvas, which is the best tool for management screens.
* − You assemble the engine yourself (scenes, input, audio, asset loading). − No visual level editor out of the box.
* + Same toolchain, tests, CI and patterns as `space-game` (deterministic core, golden runs, Playwright). + Runs in the browser for instant playtesting, and Tauri/Electron for Steam.

### 2.2 Web stack: Babylon.js
Comparable to Three.js. It's more of a "batteries-included" engine (GUI, inspector, physics plugins, Recast navmesh plugin) with excellent backward compatibility. Three.js has the larger ecosystem, more examples, and lighter-weight custom-shader work. **Either is viable.** Three.js is slightly better for the custom map rendering; Babylon if you want more built-in.

### 2.3 PixiJS (2D) + Three.js (3D) hybrid
Pixi v8 is excellent for crisp 2D pixel-art (B, and C if drawn as true 2D iso sprites). The cost is **two renderers, two scene graphs and two asset pipelines**, and iso in true 2D fights curvature and elevation. Only worth it if the art direction is hand-drawn pixel art.

### 2.4 Phaser / Excalibur
Good 2D game frameworks, but no real 3D (mode A would need a second engine) and weak iso/elevation support. **Rejected.**

### 2.5 Godot 4
* + Editor, scene system, 2D and 3D, TileMap with isometric layers, navigation, animation tools, good desktop export, and a free license.
* − Mode A needs a custom **double-precision build** (supported, but you build the engine yourself). − Its UI system is decent but tedious for heavy data UIs. − **C# can't be exported to web in Godot 4 stable** (prototype work exists; GDScript web export works), so the browser playtest story is weaker. − Your JS/TS experience and the existing `space-game` code don't transfer.
* **Strongest alternative** if the project shifts toward a desktop-only, editor-driven, art-heavy game.

### 2.6 Unity
Capable at everything here, with a large asset store (iso tactical kits). − Licensing/business uncertainty, C#, heavy editor, floating-origin work still needed. No advantage that outweighs leaving the JS ecosystem. **Not recommended.**

### 2.7 Bevy (Rust)
ECS-native, fast, f64 possible. − Pre-1.0 with breaking releases, immature UI and editor. − It means a new language. **Not recommended** as the main engine. Rust→WASM remains an option for hot numeric kernels.

### Scorecard (1 = poor, 5 = excellent)

| | A Nav map | B Ship mgmt | C Iso tactical | D Combat | Data-heavy UI | Your experience / reuse | Web + desktop | Total |
|---|---|---|---|---|---|---|---|---|
| **TS + Three.js + React** | 5 | 4 | 4 | 5 | 5 | 5 | 5 | **33** |
| TS + Babylon.js + React | 5 | 4 | 4 | 5 | 5 | 4 | 5 | 32 |
| TS + Pixi + Three | 5 | 5 | 3 | 4 | 5 | 4 | 5 | 31 |
| Godot 4 (GDScript) | 3 | 5 | 5 | 4 | 3 | 2 | 4 | 26 |
| Unity | 3 | 4 | 5 | 4 | 3 | 1 | 3 | 23 |
| Bevy | 4 | 3 | 3 | 4 | 2 | 1 | 3 | 20 |

## 3. Recommendation

**One TypeScript codebase, one renderer (Three.js), all modes as 3D scenes with different cameras, React for UI.**

* **A Nav map:** perspective camera, floating origin, log depth.
* **B Ship:** orthographic **top-down** camera on the ship model. Deck tiles, rooms and crew as low-poly or sprite quads ("2D look" through a flat camera, with optional cutaway or lighting effects for free).
* **C Habitat:** orthographic **isometric** camera (rotatable by 90°) on the **same tile/prop system** as the ship. A ship is a "small habitat with an engine", so one interior engine serves both the ship-boarding and habitat maps. Maps are flat local patches with levels; the whole habitat appears as a 2D plan for choosing where to go.
* **D Combat:** a 2D **sensor plot** (ship-centred, range rings, bearing lines, uncertainty ellipses, light-lag "ghosts"), rendered in Three with an ortho camera or SVG, plus an optional 3D "visual" view. Damage control switches to mode B's ship view with the same sim running.

Art direction this enables: stylised low-poly 3D or "pixel-art textured quads" with a crisp ortho camera. If you later want hand-drawn 2D pixel art, PixiJS can be added just for mode B without touching the sim. The renderer is a thin layer by design.

## 4. Library shortlist

| Concern | Choice | Notes |
|---|---|---|
| Language/build | TypeScript strict, Vite, pnpm/npm workspaces | Packages: `sim-core`, `game`, `ui`, `tools` |
| Tests | Vitest (unit + golden), Playwright (e2e/screenshots) | As in `space-game` |
| 3D | Three.js (WebGPU renderer, WebGL2 fallback) | Ortho + perspective cameras, InstancedMesh, custom shaders |
| UI | React + a small state store (Zustand) | HUD and all management screens; the canvas is not React-managed |
| ECS / sim state | **bitecs** or **miniplex** (or plain SoA in `sim-core`) | Crew, ships, projectiles, contacts |
| Grid algorithms | **rot.js** (FOV/shadowcasting, A\*, Dijkstra, scheduler, RNG, noise) + own code for cover/elevation | Roguelike toolkit in TS; fits modes B and C exactly |
| 3D nav (if needed) | recast-navigation-js | Only for free-movement 3D; grid A\* is enough otherwise |
| Rigid-body physics | Rapier (WASM), **optional** | Probably unnecessary: ship and combat motion use our own integrator, and tactical play is grid-based. Add only for debris/boarding/EVA |
| AI | Utility AI + job system (crew), behaviour trees for tactical | Port ideas from `space-game` M6 |
| Content/maps | **Tiled** (supports isometric, JSON export) or **LDtk**; plus a custom in-game ship editor | You already built a polygon editor; the ship editor is a grid version |
| 3D assets | Blender → glTF; KayKit/Quaternius-style CC0 low-poly packs for prototyping | |
| Data validation | zod schemas for content and saves, versioned migrations | |
| Persistence | IndexedDB (idb), export/import JSON | |
| Audio | Web Audio via Howler.js | |
| Desktop | Electron (best Steam support via steamworks.js) or Tauri 2 (smaller; Steam integration less mature) | Decide at release time; web build always works |
| Hot numerics | Workers first; Rust→WASM only if profiling demands | |

## 5. Architecture consequences

```
sim-core (pure TS, deterministic, no DOM, runs in worker)
 ├─ orbits/ ephemeris/ planner/ guidance/          ← Phases 1–3
 ├─ ship/   (grid layout, modules, networks, crew)  ← mode B and D damage model
 ├─ sensors/ (emissions, detection, tracks, light lag)
 ├─ combat/ (firing solutions, projectiles, damage)
 └─ tactical/ (grid, LOS, cover, turns, AI)         ← mode C
game (main thread)
 ├─ render/ navmap | shipview | isoview | sensorplot   (Three.js scenes)
 ├─ ui/ React panels
 └─ modes/ state machine switching scenes over the same sim
```

Rules:
* **The sim owns truth; views are disposable.** Every mode can be tested headless (golden runs), as in `space-game`.
* **One ship data model**, used by the editor, management view, combat damage and boarding maps.
* **One interior grid engine** for ships and habitats (tiles, walls, doors, elevation, curvature mapping, gravity vector per tile).
* **Multi-rate time:** the nav sim runs at warp, local sims (crew, combat, tactical) in fixed steps, and the global clock advances by the local step while a local mode is active.

## 6. De-risking spikes (≈1 day each, before committing)
1. **Nav map spike:** 10k Kepler habitats + orbit lines + floating origin at 10⁶× warp, 60 fps.
2. **Iso spike:** ortho iso camera, 30×30 flat tile map with two levels, click-to-move with A\*, FOV from rot.js, camera rotation, and a habitat plan map to pick the patch.
3. **Top-down ship spike:** 20×10 deck grid, 3 crew walking between rooms, a power network toggling lights, React panel on top.
4. **Sensor plot spike:** two ships, a passive IR contact with a growing uncertainty ellipse, light-delayed track, fire a slug at the predicted position.

If spike 2 feels wrong in Three.js (art or tooling), reconsider PixiJS for B/C or Godot for the whole project. Everything in `sim-core` survives either way.

Sources consulted for engine status: [Godot web export docs](https://docs.godotengine.org/en/stable//tutorials/export/exporting_for_web.html), [Godot C# platform state](https://godotengine.org/article/platform-state-in-csharp-for-godot-4-2/), [Godot proposal #13076](https://github.com/godotengine/godot-proposals/discussions/13076).
