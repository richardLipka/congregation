# People in port, generated on demand

Built (see §8). Ports need people the captain can meet: harbourmasters, factors, priests, informants,
fences, hands looking for a berth, the crews of other ships. Storing them all for 10,000 habitats would
cost memory and save-file size, and they would drift out of step with the history. This proposal stores
none of them. A port's people are **derived when the ship docks** (or a panel shows the port) from the
data the game already has. A person is **stored only once the captain has dealt with them**.

## 1. What exists already

- **Hands for hire** (`candidates` in crew.ts) are drawn from a seed of world, port and month: the
  same port in the same month offers the same people. Nothing is stored until a hand signs on.
- **Their pasts** (background.ts) are drawn from the history record cut at the day they are met.
  The record holds owners, battles, raids, factions, plagues, bauble openings and faiths.
- **Notable people** (rulers, heirs, councillors, faction leaders) are people of the history engine
  already, and live in its record.
- **A hand who signs on** is enlisted: they become a person of the engine, so the chronicle can name
  them.

The proposal generalises these three patterns.

## 2. Slots, not people

Each port has **slots**: places a person fills. The slots follow from the port's data:

| Slot | When the port has it | Count |
| --- | --- | --- |
| Harbourmaster | settled | 1 |
| Factor of a guild | a guild hall there (guilds) | 1 per hall |
| Broker | a market (any settled port) | 1–3, by log(population) |
| Priest | a faith there (faith log) | 1 (2 if devout) |
| Organiser | a faction's seat (factions) | 1 |
| Fence | an outlaw band's base within reach (raid log) | 1 |
| Reader | a bauble port (augur, field-reader) | 1–2 |
| Officer of the realm | capital, or a besieged or blockaded port | 1–2 |
| Hands for hire | any port | 5–9 (as now) |
| Drinkers and talkers | any port | 2–6, by log(population) |

A slot's occupant is drawn from a seed: **world, port, slot and tenure**.

## 3. Tenure: people change slowly, and with history

- Each slot has its own **tenure** (a harbourmaster about 12 years, a broker 4, a talker 1). The
  tenure number is `floor((day + phase) / length)`, where `phase` comes from the slot's seed, so not
  everyone changes at once.
- **History breaks tenure.** The tenure seed also takes the port's owner and the day that owner took
  it, so a conquest brings new officials. A plague or a raid on the port can end a tenure early: the
  record says when they happened.
- **A notable person of the engine fills their slot** where one exists: the ruler at the capital, a
  faction's leader at its seat. They are read from the record, never generated.

So the same port shows the same people on every visit within a tenure, new ones after, and different
ones after a war: without storing anyone.

## 4. A person from a slot

The same machinery as the crew's: name, traits and age from the seed; their past from
`drawBackground` (with new role tables for officials, priests and talkers). From the past come ties,
a goal (which becomes a quest they offer the captain) and rumours. Talkers and fences carry more
rumours, and more of them false. Port people also know **what ships have brought**: news by ship
(heardNews), ships come and going (the harbour report) and prices elsewhere.

Generating a port takes a few milliseconds (as many as ten or twenty pasts), so it runs on docking or
on opening a port's panel, never for ports out of sight.

## 5. What is stored

Only what the captain did. A small **ledger of acquaintances**, keyed by `port:slot:tenure`:

- the trust between them, rumours told or sold, quests given and their state, money owed;
- whether they were enlisted in the engine (hired, made an enemy, killed, ransomed), as the crew are,
  so the chronicle and the world can act on them.

Everyone else is forgotten and drawn again, identically, next time. A port the captain never dealt
with costs nothing. One dealt with costs a few entries.

## 6. Other ships' crews

The same rules work for a merchant met at sea. Its captain is in the live state already; its mates
and hands are slots seeded by ship and voyage, drawn only when the ship is boarded, hailed or
identified.

## 7. Decisions

1. Built before cargo and trading; brokers and factors will gain trade's dealings with it.
2. Two to six talkers per port by population (log of it), and a round for them, once a visit.
3. Errands now, of kinds that need no cargo: a letter to a port, word to a ship when alongside her.

## 8. As built

- **src/sim/port/people.ts** (pure): `portSlots`, `tenureKey`, `portPeople` (slots, tenure and
  occupants), `errandOffer` and `PortLedger` (acquaintances, rumours told or sold, rounds, errands
  taken, delivered and overdue).
- **src/portLoop.ts**: `portInfo` reads a port from the live state and the record (owner and since
  when, population, faith, guild halls, a faction's seat and its leader, an outlaw band on the port's
  lanes, a bauble, capital and ruler, siege or blockade, plague and raid days); `portFolk` draws the
  people and their pasts (`drawBackground`, roles per slot) for the day, cached for six ports. Fences
  know their band's base (one in five is a cover); talkers and brokers often know a ship's run from
  the port.
- **Trust**: the person's own (dealings with the captain) plus the captain's standing with the port's
  realm (half of it for the harbourmaster and the officer, a quarter for the rest). At 60 % they tell
  for nothing (honourable ones a little sooner; the greedy never). Harbourmasters, officers and
  priests never sell what they know; fences ask 40 % more.
- **Errands**: a word to a shipmate (from their goal), a letter to a shrine, a cause or a lost home, or
  (officials, factors, brokers, priests, organisers) a letter to another port of the realm on lanes
  within a third of this orbit. Pay grows with the difference of the orbits. Delivered on docking or
  on a rendezvous: paid, and trust +0.35. Past its day: trust −0.3 once, still deliverable at half pay.
- **The Port station** (⚓, key A, docked only) lists the people, their lives, wishes, what they know
  and their errands; its badge counts the errands carried (red when one is late).
- **Not stored**: nobody but acquaintances (`game.port.known`) and errands. Saving the game will need
  only those.
