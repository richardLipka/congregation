import * as THREE from "three";
import { SUN_GM } from "../sim/constants";
import type { Ephemeris } from "../sim/ephemeris";
import { propagateKepler } from "../sim/ship/universal";
import type { Vec3 } from "../sim/ship/vec";
import { tOfDay } from "../hist/calendar";
import type { LiveSnapshot } from "../hist/liveState";
import { railArc, voyageArc, type RailArc } from "./railPath";

/** A voyage drawn on the map (game times in s). */
export interface Voyage {
  from: number;
  to: number;
  depart: number;
  arrive: number;
  kind: "trade" | "colony" | "war" | "rail";
  /** Merchant ship id (trade only). */
  ship?: number;
}

/** Shipments the engine keeps (days): a container may be a year on its way. */
const RAIL_KEPT = 365;
/** Time spent each frame finding containers' paths (ms). */
const RAIL_BUDGET = 3;

export const TRAFFIC_COLOR: Record<Voyage["kind"], string> = {
  trade: "#9fb3c8",
  colony: "#ffffff",
  war: "#eb6263",
  rail: "#f0b43c",
};

const MAX_SHIPS = 4000;
/** Trail length as a fraction of the voyage. */
const TRAIL = 0.03;

interface Arc {
  r0: Vec3;
  v0: Vec3 | null;
  r1: Vec3;
}

/**
 * Live traffic of the engine's world: merchant sunjammers, drawn on the ballistic transfer arc of each
 * voyage (the mean path of a sail-driven ship), and railgun food containers, drawn on the path of least
 * launch speed (railPath.ts; found a few a frame). Colony ships, convoys
 * and war fleets are drawn by the ReplayLayer from the live history.
 */
export class TrafficLayer {
  readonly group = new THREE.Group();
  readonly points: THREE.Points;
  private readonly trails: THREE.LineSegments;
  private readonly trailPos = new Float32Array(MAX_SHIPS * 6);
  private readonly trailColor = new Float32Array(MAX_SHIPS * 6);
  private readonly pos = new Float32Array(MAX_SHIPS * 3);
  private readonly color = new Float32Array(MAX_SHIPS * 3);
  private readonly arcs = new Map<string, Arc>();
  private readonly colors = Object.fromEntries(
    Object.entries(TRAFFIC_COLOR).map(([k, c]) => [k, new THREE.Color(c)]),
  ) as Record<Voyage["kind"], THREE.Color>;
  /** Number of ships drawn in the last update (for tests and the HUD). */
  visible = 0;
  /** Fleet id of the highlighted ship. */
  selectedShip: number | null = null;
  private readonly ring: THREE.Points;
  private readonly ringPos = new Float32Array(3);

  /** Voyages drawn in the last update, in draw order (for picking). */
  readonly drawn: Voyage[] = [];

  constructor(private readonly eph: Ephemeris) {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("color", new THREE.BufferAttribute(this.color, 3).setUsage(THREE.DynamicDrawUsage));
    g.setDrawRange(0, 0);
    this.points = new THREE.Points(
      g,
      new THREE.ShaderMaterial({
        uniforms: { uSize: { value: 4 } },
        vertexShader: `
          attribute vec3 color; uniform float uSize; varying vec3 vColor;
          void main(){ vColor = color; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_PointSize = uSize; }`,
        fragmentShader: `
          varying vec3 vColor;
          void main(){
            vec2 p = gl_PointCoord * 2.0 - 1.0;
            float d = max(abs(p.x), abs(p.y));          // small square: reads as a ship, not a habitat
            if (d > 1.0) discard;
            gl_FragColor = vec4(vColor, smoothstep(1.0, 0.7, d));
          }`,
        transparent: true,
        depthTest: false,
        depthWrite: false,
      }),
    );
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;

    // A streak behind each ship along its path shows heading and speed.
    const tg = new THREE.BufferGeometry();
    tg.setAttribute("position", new THREE.BufferAttribute(this.trailPos, 3).setUsage(THREE.DynamicDrawUsage));
    tg.setAttribute("color", new THREE.BufferAttribute(this.trailColor, 3).setUsage(THREE.DynamicDrawUsage));
    tg.setDrawRange(0, 0);
    this.trails = new THREE.LineSegments(
      tg,
      new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.55, depthTest: false }),
    );
    this.trails.frustumCulled = false;
    this.trails.renderOrder = 5;
    // A ring around the selected merchant.
    const rg = new THREE.BufferGeometry();
    rg.setAttribute("position", new THREE.BufferAttribute(this.ringPos, 3).setUsage(THREE.DynamicDrawUsage));
    rg.setDrawRange(0, 0);
    this.ring = new THREE.Points(
      rg,
      new THREE.ShaderMaterial({
        uniforms: { uSize: { value: 18 } },
        vertexShader: `uniform float uSize; void main(){ gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_PointSize = uSize; }`,
        fragmentShader: `void main(){ float d = length(gl_PointCoord * 2.0 - 1.0); if (d > 1.0 || d < 0.75) discard; gl_FragColor = vec4(1.0, 0.85, 0.35, 1.0); }`,
        transparent: true,
        depthTest: false,
        depthWrite: false,
      }),
    );
    this.ring.frustumCulled = false;
    this.ring.renderOrder = 6;
    this.group.add(this.trails, this.points, this.ring);
  }

  /** The drawn merchant voyage nearest a screen point (within radius px), or null. */
  pick(
    viewProj: THREE.Matrix4,
    width: number,
    height: number,
    px: number,
    py: number,
    radius: number,
  ): Voyage | null {
    const e = viewProj.elements;
    let best: Voyage | null = null;
    let bestD = radius * radius;
    for (let k = 0; k < this.visible; k++) {
      const v = this.drawn[k]!;
      if (v.ship === undefined) continue;
      const x = this.pos[k * 3]!;
      const y = this.pos[k * 3 + 1]!;
      const z = this.pos[k * 3 + 2]!;
      const w = e[3]! * x + e[7]! * y + e[11]! * z + e[15]!;
      if (w <= 0) continue;
      const sx = ((e[0]! * x + e[4]! * y + e[8]! * z + e[12]!) / w) * 0.5 * width + 0.5 * width;
      const sy = (-(e[1]! * x + e[5]! * y + e[9]! * z + e[13]!) / w) * 0.5 * height + 0.5 * height;
      const d = (sx - px) ** 2 + (sy - py) ** 2;
      if (d < bestD) {
        bestD = d;
        best = v;
      }
    }
    return best;
  }

  /** Merchants the captain knows of; others are not drawn (null: all). */
  known: ReadonlySet<number> | null = null;

  update(
    state: LiveSnapshot | null,
    origin: Float64Array,
    t: number,
    pixelRatio: number,
    show: boolean,
  ): void {
    const g = this.points.geometry;
    (this.points.material as THREE.ShaderMaterial).uniforms.uSize!.value = 4 * pixelRatio;
    let n = 0;
    this.drawn.length = 0;
    if (show && state) {
      if (state !== this.from) this.rebuild(state);
      this.solveRail(t);
      for (const v of this.voyages) {
        if (n >= MAX_SHIPS) break;
        if (t < v.depart || t >= v.arrive) continue;
        if (v.kind === "trade" && this.known && !this.known.has(v.ship!)) continue;
        const p = this.positionOf(v, t);
        if (!(Number.isFinite(p[0]) && Number.isFinite(p[1]) && Number.isFinite(p[2]))) continue;
        this.pos[n * 3] = p[0] - origin[0]!;
        this.pos[n * 3 + 1] = p[1] - origin[1]!;
        this.pos[n * 3 + 2] = p[2] - origin[2]!;
        const c = this.colors[v.kind];
        this.color.set([c.r, c.g, c.b], n * 3);
        let q = this.positionOf(v, Math.max(v.depart, t - TRAIL * (v.arrive - v.depart)));
        if (!(Number.isFinite(q[0]) && Number.isFinite(q[1]) && Number.isFinite(q[2]))) q = p;
        this.trailPos.set([p[0] - origin[0]!, p[1] - origin[1]!, p[2] - origin[2]!], n * 6);
        this.trailPos.set([q[0] - origin[0]!, q[1] - origin[1]!, q[2] - origin[2]!], n * 6 + 3);
        this.trailColor.set([c.r, c.g, c.b, c.r * 0.15, c.g * 0.15, c.b * 0.15], n * 6);
        this.drawn.push(v);
        n++;
      }
    }
    this.visible = n;
    const sel = this.selectedShip === null ? -1 : this.drawn.findIndex((v) => v.ship === this.selectedShip);
    if (sel >= 0) this.ringPos.set(this.pos.subarray(sel * 3, sel * 3 + 3));
    (this.ring.material as THREE.ShaderMaterial).uniforms.uSize!.value = 18 * pixelRatio;
    this.ring.geometry.setDrawRange(0, sel >= 0 ? 1 : 0);
    this.ring.geometry.getAttribute("position").needsUpdate = true;
    g.setDrawRange(0, n);
    g.getAttribute("position").needsUpdate = true;
    g.getAttribute("color").needsUpdate = true;
    const tg = this.trails.geometry;
    tg.setDrawRange(0, n * 2);
    tg.getAttribute("position").needsUpdate = true;
    tg.getAttribute("color").needsUpdate = true;
  }

  private from: LiveSnapshot | null = null;
  private voyages: Voyage[] = [];

  /** Voyages of a new snapshot: merchants under way and the last weeks' railgun shipments. */
  private rebuild(state: LiveSnapshot): void {
    this.from = state;
    const out: Voyage[] = [];
    for (const s of state.ships)
      if (s.at < 0)
        out.push({
          from: s.from,
          to: s.to,
          depart: tOfDay(s.dep),
          arrive: tOfDay(s.arr),
          kind: "trade",
          ship: s.id,
        });
    // Railgun shipments of the last year, newest first: each with its path once found.
    this.pending.length = 0;
    const r = state.rail;
    for (let k = r.length - 4; k >= 0; k -= 4) {
      if (r[k]! < state.day - RAIL_KEPT) break;
      const v: Voyage = { from: r[k + 1]!, to: r[k + 2]!, depart: tOfDay(r[k]!), arrive: NaN, kind: "rail" };
      const key = railKey(v);
      const arc = this.rail.get(key);
      if (arc === undefined) this.pending.push(v);
      else if (arc) out.push({ ...v, arrive: arc.arrive });
    }
    this.voyages = out;
    if (this.arcs.size > 20000) this.arcs.clear();
    if (this.rail.size > 60000) this.rail.clear();
  }

  /** Railgun paths found so far (null: beyond the railgun's reach, not drawn). */
  private readonly rail = new Map<string, RailArc | null>();
  private readonly pending: Voyage[] = [];

  /** Finds the paths of waiting shipments for a few milliseconds; those still on their way are drawn. */
  private solveRail(t: number): void {
    const stop = performance.now() + RAIL_BUDGET;
    while (this.pending.length && performance.now() < stop) {
      const v = this.pending.shift()!;
      const arc = railArc(this.eph, v.from, v.to, v.depart);
      this.rail.set(railKey(v), arc);
      if (arc && arc.arrive > t) this.voyages.push({ ...v, arrive: arc.arrive });
    }
  }

  private positionOf(v: Voyage, t: number): Vec3 {
    if (v.kind === "rail") {
      const a = this.rail.get(railKey(v));
      if (a) return propagateKepler(a.r0, a.v0, t - v.depart, SUN_GM).r;
    }
    const key = `${v.kind}:${v.from}:${v.to}:${v.depart}`;
    let arc = this.arcs.get(key);
    if (!arc) {
      const a = this.eph.stateAt(v.from, v.depart);
      const b = this.eph.stateAt(v.to, v.arrive);
      const r0: Vec3 = [a.x, a.y, a.z];
      const r1: Vec3 = [b.x, b.y, b.z];
      arc = { r0, v0: voyageArc(this.eph, v.from, v.to, v.depart, v.arrive), r1 };
      this.arcs.set(key, arc);
    }
    if (arc.v0) return propagateKepler(arc.r0, arc.v0, t - v.depart, SUN_GM).r;
    const u = (t - v.depart) / (v.arrive - v.depart);
    return [
      arc.r0[0] + (arc.r1[0] - arc.r0[0]) * u,
      arc.r0[1] + (arc.r1[1] - arc.r0[1]) * u,
      arc.r0[2] + (arc.r1[2] - arc.r0[2]) * u,
    ];
  }

  dispose(): void {
    for (const o of [this.points, this.trails, this.ring]) {
      o.geometry.dispose();
      (o.material as THREE.Material).dispose();
    }
  }
}

function railKey(v: Voyage): string {
  return `${v.from}:${v.to}:${v.depart}`;
}
