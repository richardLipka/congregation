# Crew backgrounds: lives, knacks, ties, goals and rumours

A proposal extending step 3 (crew and life support, ship-systems-design.md §4). Today a hand is a role,
a craft (0–20), up to two traits, a wage, morale and health. This gives every hand a **past drawn
from the world's own history**, and from that past: knacks (abilities), sympathies and antipathies,
a personal goal that becomes quests, and rumours only they know.

## 1. Principles

- **The past is the chronicle's.** Every line of a life points at something the history engine recorded:
  a war that was fought, a merchant that sails, a bauble that opened, a band that raided. A
  hand's story can be checked in the chronicle. Nothing in it lies after the current day.
- **Generated, then fixed.** A candidate's background is drawn when they are offered, from a seed
  (port, month, slot), so the same port in the same month offers the same people with the same
  pasts. The live worker draws it, because it holds the engine. Once a hand signs on, their
  background is saved with the ship.
- **Little to read, much to use.** The panel shows a life in two to four sentences. The facts behind
  it (event and record ids) drive mechanics, quests and rumours.
- **Plausible, not every hand a hero.** Most hands have a quiet life with one or two notable things.
  One in ten carries something big: a battle, a captivity, a bauble opening, a famous ship.

## 2. Background facts

Drawn in order, each from what the world held at that place and time of the hand's life:

| Fact | Source in the engine | Example |
| --- | --- | --- |
| **Birthplace** | home habitat, its kind, owner at birth (owner history), faith | "born in the spun cylinder Hesar, then of the Velvenzek Creed" |
| **Allegiance** | realm now holding the home; its faith; a faction at home (faction records); a guild hall at home | "a Ration League member", "of the Quiet Lantern" |
| **Kin** | `enlist` already ties some hands to a notable house (parent) | "a younger son of the Marshal of Ostloon" |
| **Ships served on** | living merchants whose home is near; or the realm's navy; or an outlaw band at a base in reach | "four years on the *Wandering Ledger*", "pressed into the Black Sails" |
| **Baubles visited** | expeditions and openings of baubles in reach (bauble records, openings) | "was at Sillireach when it opened in 791" |
| **Fights survived** | battles and sieges of wars that touched home or their ship's lanes; raids by bands (raid log) | "survived the siege of Ulrine in the Second Hollow War" |
| **Factional wars** | factions that rioted, seceded or were crushed at home in their lifetime, and the side taken | "fought for the Home Rule Party at Fariholm; it lost" |
| **Hardship** | plague strains, blights, famine relief, collisions, abandonments at home | "lived through the Grey Cough; immune since" |
| **Captivity / outlawry** | slavers' captives, pirate crews, exiles | "sold by the Reavers of Eataholm; bought free" |

The rarer roles have their own lines. A bone reader always has a bauble and a reading. An augur has a
cult. A gunner has a navy or a band.

**Life description:** a template per fact, picking the two to four strongest, in time order:

> *Born 762 in Hesar, a spun cylinder of the Velvenzek Creed. Four years a sailhand on the Wandering
> Ledger; was aboard when the Black Sails took her cargo off Kavenine in 788. Fought for the Home
> Rule Party in the riots of 794, and left when it was crushed. Wants to see the Black Sails hanged.*

## 3. Knacks (abilities)

Each fact can grant a **knack**, a small named ability that hooks into a system that already exists.
A hand has zero to three knacks. Proposed set:

| Knack | From | Effect |
| --- | --- | --- |
| **Knows her lines** | served on ship X | identifies ship X (and ships of its house) at sensor range, not only within 50,000 km |
| **Lane-wise** | many voyages near home | +craft for navigation on routes ending in that region |
| **Bauble-sense** | was at an opening | augur and field-reader readings of that bauble are sharper; salvage yield up |
| **Steady under fire** | survived battles or sieges | morale holds in combat; +craft in damage control (step 5) |
| **Old corsair** | served with a band | knows the band's base and signals; pirates of that band may parley |
| **Immune** | survived a strain | cannot catch that strain; can nurse the sick |
| **Yard hand** | guild of yards or a shipyard home | cheaper repairs and refits |
| **Speaks for the faith** | devout member of a faith | better prices and standing in that faith's habitats |
| **House kin** | notable parent | an audience at their realm's court; a ransom target |
| **Hard times** | famine, plague or captivity | eats less, slower morale loss on short rations |

## 4. Sympathies and antipathies

Each hand keeps a short list of **ties**, each a weight from −100 to +100 toward a world thing:
realm, faith, faction, guild, band, person, or ship. The weights come from the facts:

- home realm and faith: + (−, if the home was annexed: the annexing realm)
- the enemy in a war that hurt their home or kin: −
- the side they fought for in a faction war: +; the side that crushed it: −
- a ship they served on: + (its captain: + or −, by how it ended)
- a band that raided them or held them captive: −− (one they sailed with: + or −)
- doctrine clashes, such as a faith that keeps slaves against a former captive: −

Hand-to-hand ties follow from the same lists. Hands with opposite ties (veterans of two sides of
one war, a former captive and an old corsair of the same band) get an antipathy; shared ties (same
home, same old ship, same faith) get a sympathy. The captain is a hand too: their flag and deeds
(reputation deeds already recorded) set each hand's tie to the captain.

**What ties do:**

- **Morale** moves when the captain acts toward a tied thing: trading with, docking at, flying a
  flag, fighting, carrying slaves.
- **Orders** a hand may balk at: firing on their own realm, boarding a ship they served on, landing
  slaves. A balk is a choice for the player (insist, pay, excuse them), not a hard block.
- **Friction** between hands with an antipathy: quarrels that lower morale, and fights at low
  morale. Sympathies steady morale.
- **Loyalty** in a crisis (mutiny, step 5) follows the ties to the captain and to each other.

## 5. Personal goals → quests

Every hand has at most one **goal**, drawn from their strongest facts. A goal has a world target
the game can check:

| Goal | Target | Done when |
| --- | --- | --- |
| **Revenge** | a band, a realm or a person | the band is destroyed or the person dies, with the ship involved |
| **Homecoming** | home habitat | the ship docks there (and pays them off, if they ask) |
| **Free the home** | home habitat held by an annexing realm | its owner changes back |
| **Find kin** | a captive (slaver band) or a sailor on ship X | the ship meets ship X, or buys the captive free |
| **Pilgrimage** | a bauble or a faith's origin | the ship docks there, or is at the bauble when it opens |
| **Fortune** | a sum in quoins | their share (wage plus bonus) reaches it |
| **Rise** | a better role (sailhand → navigator) | promoted, with craft ≥ 12 |
| **Clear a name** | a realm that holds them outlaw | the captain's standing there is Trusted |
| **The cause** | a faction | the faction wins, or the ship carries its people or arms |

A goal becomes a **quest** when the hand asks the captain, usually after some months aboard once the
tie to the captain is good. A quest has a giver, a target, a deadline (sometimes), a condition, a
reward and a cost of failure:

- **Reward:** morale, a rise in their tie to the captain, a knack unlocked (a pilgrim returns with
  Bauble-sense), or a **rumour shared** (§6).
- **Failure or neglect:** morale down; after long neglect they leave at the next port (they desert,
  which crewLost already records in the chronicle).

Quests reuse the intercept tool (meet ship X), the nav computer (go to Y) and later combat (the band).

## 6. Rumours only they know

A hand knows zero to three **rumours**, private facts from their past:

| Rumour | What it reveals | Used by |
| --- | --- | --- |
| a band's base | the outlaw base habitat | map marker; quest target |
| a bauble's season | its next openings, better than an augur | augur readings; salvage |
| a ship's habit | a merchant's usual lanes and hidden cargo | contacts: a track before it is seen; trade |
| a navy's real strength | a realm's true navy (the engine's Intel) | trade, war news |
| a cache | wreck or stores at a rock or bauble | a salvage quest |
| a plot | a faction's or court plotter's intent | standing with the realm, if sold to it |
| an artifact | where a named artifact lies | quest target |

**Sharing:**

- **To a trusted captain:** freely, once their tie to the captain passes a threshold (time aboard, wages
  paid, goal helped). An honourable hand shares sooner.
- **For a price:** asked at any time, at a price set by the rumour's worth and their greed. A greedy hand
  always sells and never gives. A content hand will not sell what endangers kin.
- **As a quest reward.**

Not every rumour is true: it is as old as their last sight of it, and some were planted (the engine's
planted Intel already exists). A rumour shows its age and the hand's word for it ("saw it myself",
"heard in port").

## 7. Where it lives

- **Worker:** a new request, `background(recruit)`, returns the facts from the engine's records:
  event ids, war, band, ship and bauble ids, and days. The page turns them into text, knacks, ties,
  goal and rumours, with a seeded Rng, so a candidate is the same each time they are shown.
- **Ship save:** the hand gains `facts`, `knacks`, `ties`, `goal`, `rumours` (with `shared` flags) and
  `loyalty` (their tie to the captain).
- **UI:** the crew panel row expands into a life card: the life text, knacks, ties (± icons), goal,
  and "Ask what they know" (free, or for a price).
- **Mechanics, in steps:**
  1. Life, knacks, ties and goals shown, with morale effects from ties.
  2. Quests from goals, and rumours shared or sold.
  3. Hand-to-hand friction, and balking at orders (with combat, step 5).

## 8. Decisions

1. **Built now**, before cargo (src/sim/ship/background.ts; ShipsCompany goals, loyalty and rumours in
   crew.ts; the life card in CrewPanel.tsx).
2. **Hand-to-hand friction and balking at orders come with combat** (step 5). For now ties work only
   through morale: the port's realm and faith, and the flag the ship flies.
3. **Some rumours are false**, and the hand does not know it: an old base the band has left, a place
   misheard, a navy figure planted by a rival, a plot that will not come.
4. **A goal neglected past the hand's patience** (about a year; longer to meet one ship or win a
   realm's trust; longer for the patient, shorter for the wrathful) **sours their morale, and they leave
   at the next port**. The chronicle records them as deserted.

## 9. As built

- The past is drawn on the page from the merged history record (the replay view of the live game),
  for a candidate when their life is opened and for a hand once the record is at hand. It is cut at
  the day they were met. "Near home" means orbits within 12 % of the home's size. One event of each
  kind may be theirs (two ships), so a busy region does not crowd every life.
- **Knacks with effects now:** Knows her lines (the ship is named and identified as soon as she is on
  the instruments), Lane-wise (+15 % instrument range near the home lanes), Bauble-sense (+2 to the
  augur's craft), Speaks for the faith (stores 10 % cheaper in its ports), Hard times (stores last
  longer; short rations wear them down slower). Steady under fire and Immune are shown and wait for
  combat and sickness aboard. Old corsair gives them the band's base to tell.
- **Goals:** a hand asks the captain after six weeks to five months aboard, if their morale holds.
  Pilgrimage and cause are met by docking there, shipmate by coming alongside the ship (the intercept
  tool), rise by making them navigator at craft 12, fortune by wages paid. Revenge, freeing the home
  and clearing a name are settled by the world (a band broken, a home returned, the captain Trusted by
  the realm) and have no deadline. A goal met: +morale, +trust, and they tell what they know for
  nothing.
- **Trust in the captain** starts at 25 % (40 % for the first crew), grows while wages are paid and
  morale holds, and falls while wages are owed. At 60 % (50 % for the honourable) a hand tells for
  nothing; the greedy always sell; the content never sell.
- **Rumours that act:** a ship's run makes her a known contact wherever she sails it. The others are
  kept in "What the crew told you"; they feed quests and combat later.
