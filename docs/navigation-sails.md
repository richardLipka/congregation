# Sails, directions and ship design

Notes behind the sail-first drive, its route screening (`src/sim/nav/sailBudget.ts`) and the refit yard
(`src/sim/ship/spec.ts`, `src/ui/RefitPanel.tsx`).

## Which way a sail helps

A sail is pushed along its normal, away from the Sun: F = 2ηP(r)A·cos²α, with P ∝ 1/r². It can push
outward, prograde, retrograde and out of plane, never sunward. So the question for any transfer is how
much of its velocity change points sunward.

Taking the cheapest Lambert transfer between circular orbits for a given flight time and splitting the
velocity change at each end into its sunward part and the rest:

| Flight time | Sunward share | Where it falls |
|---|---|---|
| near Hohmann (1×) | 0–5 % (up to ~10 % with phasing) | — |
| faster (0.6–0.8×) | 30–50 % | heading inward: the departure kick; heading outward: the braking on arrival |
| slower (1.2×) | 10–20 % | the opposite end |

Inward and outward transfers are symmetric in this respect. Neither direction is favoured as such. What
differs is where the sail is strong: its push grows as 1/r², and both directions do much of their work
at the inner end. Flown from a 1 AU port, sail first (starter ship):

| Target | Propellant | Sail share of Δv |
|---|---|---|
| 0.85 AU (inward) | 15 t | 80 % |
| 1.2 AU (outward) | 21 t | 71 % |
| 0.7 AU | 66 t | — |
| 1.5 AU | 80 t | — |

The same trips with the Ion + sail drive need roughly 45–90 t. From 2 AU the sail gives 43–78 % of the
Δv sail first, against 8–27 % with Ion + sail.

**For planning:** sail first, prefer windows near the Hohmann flight time. A fast trip inward costs a
sunward ion kick at departure; a fast trip outward costs ion braking at arrival. Plane changes cost the
same either way and are the expensive part of most real routes.

The screen uses this per porkchop cell. Each end's sunward part goes to the ion drive. The rest goes to
the sail, up to 0.15 × its push at that radius × the time spent on it: 40 % of the flight (at most 90 days)
for departure, half the flight for the rendezvous. The ion drive makes up any shortfall, with a 15 %
margin and an 800 m/s reserve. Against flown routes it is unbiased with ±2× scatter, so "Least
propellant" flies several candidates and keeps the best.

## How sail size changes the push

Characteristic acceleration (1 AU, facing the Sun) is a_c = 2ηP₁A / m, where P₁ = 4.56 µPa. The sail is
part of m: with areal density σ and the rest of the ship m₀,

  a_c(A) = 2ηP₁A / (m₀ + σA)  →  2ηP₁/σ as A → ∞.

At σ = 1 g/m² and η = 0.85 the limit is 7.75 mm/s², the film pushing only itself. For the starter
(m₀ = 480 t with a full tank, A = 120 km²) a_c = 1.54 mm/s². Doubling the sail gives ×1.66, not ×2, and
each further doubling gains less. A lighter film raises the ceiling; a lighter hull or a smaller tank
moves the curve toward it. The refit panel draws this curve for the design being edited.

## Designs

Dry mass = hull + sail (A·σ) + power plant (ion jet power F·vₑ/2η ÷ specific power) + tanks (5 % of
capacity). The starter comes out at 400 t: sail 120 t, power plant 49 t, tanks 10 t, hull 221 t.

| Design | Full mass | Sail a_c | Ion accel. | Ion Δv |
|---|---|---|---|---|
| Starter sunjammer | 600 t | 1.54 mm/s² | 3.33 mm/s² | 13.9 km/s |
| Gossamer clipper | 496 t | 6.22 | 1.61 | 6.9 |
| Bulk hauler | 2101 t | 0.92 | 2.86 | 8.0 |
| Courier | 516 t | 0.60 | 7.75 | 32.5 |

Least-propellant sail-first routes from a 1 AU port: the Gossamer needs 18 t to 0.7 AU (starter 32 t),
5 t to 1.25 AU (starter 15 t) and 58 t to 2.2 AU (starter 154 t). The Courier flies the fastest ion
routes, and the Bulk hauler moves four times the mass on a similar propellant fraction.
