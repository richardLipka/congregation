import type { Game } from "./game";
import { tOfDay } from "./hist/calendar";
import type { LiveShip } from "./hist/liveState";
import { AU, DAY } from "./sim/constants";
import { bodyState, voyageBody, type Body } from "./sim/nav/bodies";
import type { ContactTarget } from "./sim/ship/controller";

/**
 * Other sunjammers as the captain knows them (ship-systems-design.md §8): not the world's truth, but
 * contacts. A sail kilometres across shines in sunlight and the ship's instruments see it within a
 * range that grows with the sail, the sunlight on it, an observatory aboard and a navigator to read
 * it; a ship in range is tracked, and the longer it is tracked the better its track. In port the
 * harbour reports the ships that left it lately and those bound for it, by name but with tracks only
 * as good as a departure day. Merchants keep to their transfer arcs, so a track holds until the ship
 * makes port; its error grows with the time since it was last seen.
 *
 * Who a ship is: a sensor sees a sail, not a name. The harbour names its ships; a close pass shows the
 * hull (the identification minigame of the combat step will take its place).
 */

export type ContactSource = "sensor" | "report";

export interface Contact {
  /** Merchant id and departure day (one contact per voyage). */
  key: string;
  id: number;
  polity: number;
  from: number;
  to: number;
  /** Departure and arrival (game time, s). */
  depart: number;
  arrive: number;
  body: Body;
  /** Sail area (m²): the true one, and the size the instruments give. */
  sail: number;
  sailSeen: number;
  /** Best way the ship is known: on the instruments now or before, or only reported. */
  source: ContactSource;
  /** Known by name (reported by a harbour, or seen close), and by sight (hull identified). */
  name: string;
  named: boolean;
  identified: boolean;
  /** First and last time seen (s), and for how long it has been tracked (s). */
  firstSeen: number;
  lastSeen: number;
  tracked: number;
  /** Position error when last seen (m) and the velocity error that makes it grow (m/s). */
  sigma0: number;
  sigmaV: number;
  /** On the instruments now, and its distance (m). */
  inRange: boolean;
  distance: number;
}

/** Sail of a merchant from its hold (t): the starter's 120 km² carries about 600 t. */
export const sailOf = (hold: number): number => 1.2e8 * Math.pow(Math.max(hold, 50) / 600, 0.6);

/** A hull is seen (identified) within this distance (m). */
export const IDENTIFY_RANGE = 5e7;
/** A reported track: a departure day's error in position, and an error in speed (m, m/s). */
const REPORT_SIGMA = 1.5e9;
const REPORT_SIGMA_V = 30;
/** Harbour news: ships that left within this many days, and ships bound here arriving within these. */
const REPORT_LEFT_DAYS = 90;
const REPORT_BOUND_DAYS = 240;
/** A track not refreshed for this long has a gap: tracking starts anew. */
const TRACK_GAP = 2 * DAY;

/** Error of a contact's position at time t (m). */
export const uncertainty = (c: Contact, t: number): number => c.sigma0 + c.sigmaV * Math.abs(t - c.lastSeen);

/** The ship's instrument range for the starter sail in sunlight at 1 AU (m). */
export function sensorRange(game: Game): number {
  const f = game.ship.built.design?.fittings ?? {};
  const observatories = f.observatory ?? 0;
  const navigator = game.company.hands.filter((h) => h.role === "navigator");
  const skill = navigator.length ? Math.max(...navigator.map((h) => h.craft)) : 0;
  // A lane-wise hand knows the sky of their home lanes.
  const r = Math.hypot(game.ship.state.r[0], game.ship.state.r[1], game.ship.state.r[2]);
  const lanes = game.company.hands.some((h) =>
    h.bg?.knacks.some((k) => {
      if (k.id !== "laneWise") return false;
      const a = game.world.habitats[k.ref]?.elements.a ?? 0;
      return Math.abs(r - a) <= 0.15 * a;
    }),
  );
  return AU * (0.5 + 0.5 * observatories) * (navigator.length ? 0.8 + skill / 50 : 0.6) * (lanes ? 1.15 : 1);
}

/** Distance (m) at which a ship of this sail at this distance from the Sun is seen. */
export function seenWithin(range: number, sail: number, sunDistance: number): number {
  const light = Math.min(3, Math.max(0.3, AU / Math.max(sunDistance, 0.05 * AU)));
  return range * Math.sqrt(sail / 1.2e8) * light;
}

/** A contact as a target for the navigation computer and autopilot. */
export function contactTarget(c: Contact): ContactTarget {
  return {
    key: c.key,
    id: c.id,
    name: c.named ? c.name : "unknown sunjammer",
    body: c.body,
    to: c.to,
    arrive: c.arrive,
  };
}

export class Contacts {
  readonly map = new Map<string, Contact>();
  /** Voyage arcs of the ships under way (kept while they sail). */
  private readonly bodies = new Map<string, Body>();
  /** Bumped on every change the UI shows. */
  version = 0;
  private lastT = -Infinity;

  private idsAt = -1;
  private idSet = new Set<number>();
  /** Merchants the captain knows of (the map draws only these). */
  ids(): ReadonlySet<number> {
    if (this.idsAt !== this.version) {
      this.idSet = new Set([...this.map.values()].map((c) => c.id));
      this.idsAt = this.version;
    }
    return this.idSet;
  }

  /** Merchants whose run a hand has told of: known wherever they sail it. */
  readonly heard = new Set<number>();
  hear(ship: number): void {
    this.heard.add(ship);
    this.lastT = -Infinity;
  }

  /** The contact of a merchant, if the captain knows of it. */
  of(id: number): Contact | undefined {
    for (const c of this.map.values()) if (c.id === id) return c;
    return undefined;
  }

  /** Contacts, nearest first. */
  list(): Contact[] {
    return [...this.map.values()].sort((a, b) => a.distance - b.distance);
  }

  /**
   * Look out (call often; it works at most every game hour): ships under way within the instruments'
   * reach are tracked; in port, the harbour's news of ships come and going; finished voyages drop out.
   */
  update(game: Game): void {
    const s = game.live?.state;
    const t = game.clock.t;
    if (!s || Math.abs(t - this.lastT) < 3600) return;
    this.lastT = t;
    const ship = game.ship;
    const me = ship.state.r;
    const range = sensorRange(game);
    const port = ship.dockedAt;
    const H = game.world.habitats;
    const alive = new Set<string>();
    let changed = false;
    // Ships the hands served on: they know her lines as soon as she is seen.
    const lines = new Set<number>();
    for (const h of game.company.hands)
      for (const k of h.bg?.knacks ?? []) if (k.id === "lines") lines.add(k.ref);
    for (const m of s.ships) {
      if (m.at >= 0) continue;
      const depart = tOfDay(m.dep);
      const arrive = tOfDay(m.arr);
      if (t < depart || t >= arrive) continue;
      const key = `${m.id}:${m.dep}`;
      alive.add(key);
      let c = this.map.get(key);
      const sail = c?.sail ?? sailOf(m.hold);
      let body = this.bodies.get(key);
      if (!body) {
        body = voyageBody(H[m.from]!.elements, H[m.to]!.elements, depart, arrive);
        this.bodies.set(key, body);
      }
      const o = bodyState(body, t);
      const d = Math.hypot(o.r[0] - me[0], o.r[1] - me[1], o.r[2] - me[2]);
      const seen = d <= seenWithin(range, sail, Math.hypot(o.r[0], o.r[1], o.r[2]));
      const reported =
        this.heard.has(m.id) ||
        (port !== null &&
          ((m.from === port && t - depart < REPORT_LEFT_DAYS * DAY) ||
            (m.to === port && arrive - t < REPORT_BOUND_DAYS * DAY)));
      if (!c && !seen && !reported) continue;
      if (!c) {
        c = this.create(m, body, sail, t, seen ? "sensor" : "report");
        this.map.set(key, c);
        changed = true;
      }
      c.distance = d;
      if (c.inRange !== seen) changed = true;
      c.inRange = seen;
      if (seen) {
        c.tracked = t - c.lastSeen <= TRACK_GAP ? c.tracked + (t - c.lastSeen) : 0;
        c.lastSeen = t;
        c.source = "sensor";
        // Angular error of the instruments, and the velocity error the track's length leaves.
        c.sigma0 = Math.max(5e4, d * 1e-6);
        c.sigmaV = c.sigma0 / Math.max(c.tracked, 3 * 3600);
        // The longer the track, the better the size estimate.
        const err = 0.35 / Math.sqrt(1 + c.tracked / DAY);
        c.sailSeen = c.sail * (1 + err * Math.sin(m.id * 12.9898));
      }
      if (reported && !c.named) {
        c.named = true;
        changed = true;
      }
      if (seen && lines.has(m.id) && !c.identified) {
        c.identified = true;
        c.named = true;
        c.sailSeen = c.sail;
        changed = true;
      }
      if (d <= IDENTIFY_RANGE && !c.identified) {
        c.identified = true;
        c.named = true;
        c.sailSeen = c.sail;
        changed = true;
      }
    }
    // The engine runs ahead of the clock at high warp, so its snapshot may already show a ship on its
    // next voyage: a contact stays until the clock reaches its arrival.
    for (const k of this.bodies.keys()) if (!alive.has(k) && !this.map.has(k)) this.bodies.delete(k);
    for (const [k, c] of this.map)
      if (t >= c.arrive) {
        this.map.delete(k);
        this.bodies.delete(k);
        changed = true;
      } else if (!alive.has(k)) {
        // Not in the snapshot: it cannot be on the instruments, but its track is known.
        if (c.inRange) changed = true;
        c.inRange = false;
        const o = bodyState(c.body, t);
        c.distance = Math.hypot(o.r[0] - me[0], o.r[1] - me[1], o.r[2] - me[2]);
      }
    // The target's voyage has ended: it is in port, no longer a contact.
    if (ship.contact && !this.map.has(ship.contact.key) && !ship.formation && !ship.autopilot)
      ship.setContact(null);
    if (changed) this.version++;
  }

  private create(m: LiveShip, body: Body, sail: number, t: number, source: ContactSource): Contact {
    return {
      key: `${m.id}:${m.dep}`,
      id: m.id,
      polity: m.polity,
      from: m.from,
      to: m.to,
      depart: tOfDay(m.dep),
      arrive: tOfDay(m.arr),
      body,
      sail,
      sailSeen: sail,
      source,
      name: m.name,
      named: source === "report",
      identified: false,
      firstSeen: t,
      lastSeen: t,
      tracked: 0,
      sigma0: source === "report" ? REPORT_SIGMA : 5e4,
      sigmaV: source === "report" ? REPORT_SIGMA_V : 0,
      inRange: false,
      distance: Infinity,
    };
  }

  /** A pass or a rendezvous shows the hull. Returns the contact if it was not known before. */
  identify(key: string): Contact | null {
    const c = this.map.get(key);
    if (!c || c.identified) return null;
    const fresh = !c.named;
    c.identified = true;
    c.named = true;
    c.sailSeen = c.sail;
    this.version++;
    return fresh ? c : null;
  }
}
