# Congregation — world and physics spec

Working title. A 3D space-trading/salvage game inspired by the *feel* of Alastair Reynolds' *Revenger*
(age-of-sail crews, sunjammers, a swarm of small worlds around an old star). We borrow the mood and
the physical premises, not names, characters or plot.

All numbers below come from [`tools/physics-numbers.mjs`](../tools/physics-numbers.mjs) (`node tools/physics-numbers.mjs`).

---

## 1. What we take from the setting

| Revenger element | What it is in the book | Game translation |
|---|---|---|
| The Congregation | Thousands of small worlds (reviews quote ~20,000 habitats plus millions of minor objects) orbiting the fading Old Sun, built from the broken planets of earlier civilisations ("Occupations"). | Procedurally generated system of 2,000–20,000 habitats on Keplerian orbits. Previous "Occupations" give layers of history, ruins and tech levels. |
| Spun worlds | Gravity from rotation. | **Rotating cylinders** and **spun hollow rocks**. |
| Swallower worlds | Gravity from a tiny black hole ("swallower") at the core; Mazarile, where the story starts, is one. | **Black-hole spheres** (sizing in §3.3). |
| Sunjammers | Ships use ion engines near worlds and huge light-sails for long passages. | Two propulsion modes with very different physics: ion (fuel, power, any direction) and sail (free, only away from the Sun, weaker far out). |
| Baubles | Alien worlds wrapped in force fields that drop for short, mostly predictable windows; crews race to loot them. | Timed exploration targets. Opening windows plus orbital phasing makes route planning matter. |
| Quoins | Universal currency of alien origin. | Currency. |
| Bone reading | Communication through alien skulls, by specially suited crew. | **Instant comms** as a rare crew skill, in contrast to normal radio limited by light speed (up to 1 h delay). This gives information asymmetry for gameplay: news, prices and bounties travel at *c* unless you have a bone reader. |
| Ghost-tech, alien species, banks | Exotic materials, alien bankers. | Late-game ship parts (ultralight sails, stealth hulls), factions. |

**Design pillars**
1. The map is honest: every habitat is where Newton says it is; you can't cheat the phasing.
2. Travel is a decision: time against fuel against risk. The sail is free but slow and constrained; ion is flexible but costs reaction mass and power.
3. Information has a speed: light delay is a mechanic, not decoration.

---

## 2. System scale

* **Constraint:** the farthest two habitats are at most 1 light hour apart.
  1 light hour = 1.079·10¹² m = **7.21 AU**. Two bodies on opposite sides of the Sun therefore need orbits within **r ≤ 3.6 AU**.
* **Proposed band:** main disc at 0.4–3.5 AU, low eccentricity (e < 0.05), low inclination (i < 3°).
  "Exotics": inclined up to 30°+, eccentric, retrograde, all still with apoapsis ≤ 3.6 AU.
* Assume the Old Sun has 1 M☉. A fading or older star could use other mass and luminosity; both are parameters.

| a [AU] | period | orbital v | sunlight | sail pressure (ideal) | solar gravity |
|---|---|---|---|---|---|
| 0.3 | 0.16 yr | 54 km/s | 15.1 kW/m² | 1.0·10⁻⁴ N/m² | 6.6·10⁻² m/s² |
| 0.5 | 0.35 yr | 42 km/s | 5.4 kW/m² | 3.6·10⁻⁵ | 2.4·10⁻² |
| 1.0 | 1.00 yr | 30 km/s | 1.36 kW/m² | 9.1·10⁻⁶ | 5.9·10⁻³ |
| 2.0 | 2.83 yr | 21 km/s | 340 W/m² | 2.3·10⁻⁶ | 1.5·10⁻³ |
| 3.6 | 6.83 yr | 16 km/s | 105 W/m² | 7.0·10⁻⁷ | 4.6·10⁻⁴ |

### 2.1 Do habitats disturb each other? No, so we can put them "on rails"

* The heaviest habitat (a 20 km black-hole sphere) is about 6·10¹⁹ kg. At 10⁶ km it pulls with about 4·10⁻⁹ m/s², roughly **10⁻⁶ of the Sun's pull**. Its Hill sphere is about 3·10⁴ km.
* A 1 km swallower world (1.5·10¹⁷ kg) has a Hill sphere of about 4,400 km.
* So for the whole-system map, **each habitat is an exact two-body Keplerian orbit**, which is still a Newtonian solution. There is no N-body integration of thousands of objects and no numerical drift. Positions at *any* time *t* come from a closed form plus one Kepler-equation solve. Time warp is unlimited.
* **Generation rule (implemented): nested lanes.** Habitats live on *lanes*, orbits shared by 1–12 habitats spread evenly in phase (same orbit and different phase means they never meet). Lanes are packed radially so that `periapsis(next) − apoapsis(previous) ≥ 50,000 km`. Because the distance between two points is at least the difference of their distances from the Sun, this guarantees the clearance **whatever the inclinations**, so exotic inclined and retrograde lanes are just as safe. With 5,000 habitats there are about 1,500 lanes. The test suite checks the clearance by brute force over 10 years.
* Ships **are** integrated numerically (they thrust). Near a habitat, a ship feels its gravity (black-hole worlds matter here: 1 g at the surface falls to 0.83 g at 100 m altitude for R = 1 km).

---

## 3. Habitat physics

### 3.1 Rotating cylinders
Spin gravity: a = ω²r. Comfort limit about 2 rpm (Coriolis); material limit is hoop stress σ ≈ ρv² at rim speed v = ωr.

| r | period | rpm | rim speed | self hoop stress (steel) |
|---|---|---|---|---|
| 250 m | 32 s | 1.9 | 50 m/s | 19 MPa |
| 1 km | 63 s | 0.95 | 99 m/s | 77 MPa |
| 4 km (O'Neill) | 127 s | 0.47 | 198 m/s | 310 MPa |
| 10 km | 201 s | 0.30 | 313 m/s | 775 MPa, beyond steel, needs advanced/"Occupation" materials |

Gameplay details: Coriolis on jumps and thrown objects in interiors, zero-g along the axis (docking hub), and spin-matching on docking.

### 3.2 Spun hollow rocks
Rock has little tensile strength (~1–10 MPa), so v_rim ≲ 20–60 m/s. A bare 1 km rock spun to 1 g would fly apart.
**Choice:** rocks spin for **0.1–0.4 g**, or are cable-wrapped or lined (higher g, a sign of wealth/tech). Gravity is lower on inner levels (a ∝ r), which gives natural "districts" by g.

### 3.3 Black-hole ("swallower") spheres: sizing
Surface gravity g = GM/R² ⇒ **M = gR²/G**. The shell's own mass is negligible (a 100 m rock shell on R = 1 km is about 3·10¹² kg, 5 orders less).
Schwarzschild radius r_s = 2GM/c². Hawking temperature T = ħc³/(8πGMk), power P ∝ 1/M², lifetime ∝ M³.

| R | g | **BH mass** | r_s | Hawking T / power | escape v | g at +100 m | rock-shell stress ρgR/2 |
|---|---|---|---|---|---|---|---|
| 250 m | 1.0 | 9.2·10¹⁵ kg | 1.4·10⁻¹¹ m | 1.3·10⁷ K / 4 W | 70 m/s | 0.51 g | 3 MPa |
| 500 m | 1.0 | 3.7·10¹⁶ kg | 5.5·10⁻¹¹ m | 3.3·10⁶ K / 0.26 W | 99 m/s | 0.69 g | 6 MPa |
| 1 km | 0.5 | 7.3·10¹⁶ kg | 1.1·10⁻¹⁰ m | 1.7·10⁶ K / 0.07 W | 99 m/s | 0.41 g | 6 MPa |
| **1 km** | **1.0** | **1.5·10¹⁷ kg** (≈14× Phobos) | **2.2·10⁻¹⁰ m** (atom size) | 8·10⁵ K / 0.02 W | 140 m/s | 0.83 g | 12 MPa |
| 5 km | 1.0 | 3.7·10¹⁸ kg | 5.5·10⁻⁹ m | 3·10⁴ K / 26 µW | 313 m/s | 0.96 g | 61 MPa |
| 10 km | 1.0 | 1.5·10¹⁹ kg | 2.2·10⁻⁸ m | 8·10³ K / 2 µW | 443 m/s | 0.98 g | 123 MPa |
| 20 km | 1.0 | 5.9·10¹⁹ kg | 8.7·10⁻⁸ m | 2·10³ K | 626 m/s | 0.99 g | 245 MPa |
| 50 km | 1.0 | 3.7·10²⁰ kg (~0.4 Ceres) | 5.5·10⁻⁷ m | 330 K | 990 m/s | ≈1 g | 613 MPa (exotic) |

Conclusions and gameplay hooks:
* **Practical swallower worlds: R = 0.5–20 km, M = 10¹⁶–6·10¹⁹ kg.** This is the mass of a mid-size asteroid squeezed into something smaller than an atom. Hawking evaporation is negligible (lifetimes ≫ 10²³ yr), so the hole is stable.
* **Steep gravity gradient on small worlds:** at R = 1 km a 100 m tower top has 0.83 g; on R = 250 m it has half. Small worlds feel "tight". Tidal difference over a 2 m body is 0.04 m/s² at R = 1 km, which is noticeable but harmless.
* **The atmosphere is not self-retained:** escape velocity is 70–600 m/s, below molecular speeds (~500 m/s). So each sphere needs a **pressure canopy** (1 atm at R ≈ 1.1 km needs only ~0.1 m of steel-equivalent) or field tech. Canopy breach is a great disaster/combat scenario.
* **The core is not self-centring:** by the shell theorem the shell exerts no net force on the hole, so the equilibrium is neutral and needs active station-keeping (e.g. a charged hole in an electromagnetic trap). This gives a "core keepers" guild and a doomsday scenario when containment fails.
* **Shell load:** compressive stress ρgR/2 is independent of thickness; rock is fine up to ~10 km, beyond that it needs engineered materials (and buckling must be handled).
* **Ship approach:** a black-hole world is a real gravity well. Low orbit around a 1 km/1 g world has v ≈ 99 m/s and a period of about 63 s.

### 3.4 Habitat data model (per habitat)
`id, name, type {cylinder|rock|swallower|bauble|exotic}, orbital elements {a,e,i,Ω,ω,M0,epoch}, mass, radius, spin {axis, ω}, surface g, population, faction, tech level, Occupation of origin, services, bauble window schedule`.

---

## 4. Ship physics

State: heliocentric position and velocity (float64, metres, seconds), mass (dry + propellant + cargo), attitude, and sail orientation. The equation of motion:

```
r¨ = −μ☉ r/|r|³  +  a_sail  +  a_ion  +  Σ_near habitats (−μ_h (r−r_h)/|r−r_h|³)
```

### 4.1 Ion engine
* Exhaust velocity v_e = I_sp·g₀; mass flow ṁ = F/v_e; jet power P = F·v_e/(2η).
* Δv budget from the Tsiolkovsky equation: Δv = v_e·ln(m₀/m_f).

| Thrust | I_sp | Electric power | Propellant/day |
|---|---|---|---|
| 1 N (today's tech) | 3000 s | 23 kW | 2.9 kg |
| 100 N | 3000 s | 2.1 MW | 294 kg |
| 5 kN (gives 0.01 m/s² on a 500 t ship) | 3000 s | 105 MW | 14.7 t |
| 5 kN | 10000 s | 350 MW | 4.4 t |

The trade-off is that higher I_sp saves propellant but needs more power at the same thrust. Reactor power, propellant and radiators become ship-management systems.

### 4.2 Solar sail
Force on a flat sail with normal **n̂**, sun direction **ŝ** and cone angle α (cos α = n̂·ŝ):
```
P(r) = L / (4π r² c)                      (4.56·10⁻⁶ N/m² at 1 AU for L☉)
ideal:      F = 2 P A cos²α · n̂
optical:    F = P A cos α · [ (1+ρs)·cos α + Bf·ρd ] · n̂  +  P A cos α · (1−ρs) · (ŝ_t)   (ŝ_t = in-plane sun component)
```
Start with the ideal model and switch to the **optical model** (specular ρs, diffuse ρd, absorption) once ship balance matters.
* Thrust is always in the half-space **away from the Sun**, and falls off as 1/r².
* Spiral outward by tilting the sail with the velocity vector, inward by tilting against it. The locally optimal cone angle for maximum tangential thrust is α ≈ 35.3° (tan α = 1/√2).
* The key ship parameter is the **characteristic acceleration a_c** (at 1 AU, facing the Sun).

| a_c | 1 AU straight-line trip (accelerate/flip) | peak speed | needed total areal density (ship + sail) |
|---|---|---|---|
| 0.1 mm/s² | 895 days | 3.9 km/s | 91 g/m² (realistic today) |
| 1 mm/s² | 283 days | 12 km/s | 9 g/m² |
| 5 mm/s² | 127 days | 27 km/s | 1.8 g/m² |
| 10 mm/s² | 90 days | 39 km/s | 0.9 g/m² (needs "ghost-tech" sail material) |

**Gameplay tuning:** Revenger-style voyages of weeks to months need a_c around 3–10 mm/s², which is physically aggressive and justified by Occupation-era materials. Starter ships about 1 mm/s², upgrades to 10.
Real orbits are not straight lines: a Hohmann transfer from 1 AU to 3 AU costs 11.7 km/s and takes 517 days. The game should run at a warp of 10⁵–10⁶×.

### 4.3 Navigation maths (what the nav computer does)
1. **Habitat ephemeris:** Kepler's equation M = E − e·sin E (Newton iteration, 3–5 steps), then a rotation by (Ω, i, ω). Cost is about 0.1 µs per body. 10k bodies come to about 1 ms per frame in JS.
2. **Coasting ship:** universal-variable Kepler propagation (exact, any conic).
3. **Thrusting ship:** adaptive RK (Dormand–Prince 5(4), later RKF7(8)) with event detection (SOI entry, burn end, sail retract, eclipse behind habitats).
4. **Quick intercept estimate:** a **Lambert solver** (Izzo 2015) over a grid of departure date × flight time gives a **porkchop plot** of Δv. A 100×100 grid is about 10k solves, ~20–50 ms in a worker.
5. **Low-thrust estimate:** convert impulsive Δv to low-thrust time/propellant (Edelbaum approximation for near-circular transfers, burn-time = Δv/a). For sails, an a_c-based time estimate with the 1/r² factor.
6. **Low-thrust trajectory:** *Sims–Flanagan* (segments with small impulses + Lambert-like matching) or shape-based (exponential sinusoids) as a planner output; the ship then follows it with **closed-loop guidance** (Q-law for ion, locally optimal steering laws for sail, blended). It recomputes every N hours of sim time, which also handles errors.
7. **Rendezvous terminal phase:** Clohessy–Wiltshire / Hill equations in the target's local frame, used for the final 10⁴ km and for local combat.
8. **Readouts:** arrival time, Δv used, propellant, sail-hours, minimum Sun distance (heat), and comm delay to destination and home port.

### 4.4 Light delay
Delay = |r_A − r_B| / c, up to 60 min. Messages, market prices and ship sightings are timestamped events that propagate at c. Optionally the map can show **light-delayed** positions of other *ships* (habitats are predictable, ships are not). This is a strong combat and sensor mechanic for later phases.

---

## 5. Open design questions
* Sun mass/luminosity of the "Old Sun" (fading means lower L, so weaker sails and colder outer worlds).
* Are there remaining large bodies (gas giant remnant) that perturb orbits? Adding 1–3 massive bodies is supported as point masses with their own analytic or integrated orbits.
* Target habitat count: 2k (hand-curated feel) or 20k (book-like). The tech handles both; the content pipeline is the limit.
* How "realistic" ship accelerations are (see the a_c table): pick a tuning target of trip lengths.
