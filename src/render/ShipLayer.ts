import * as THREE from "three";
import type { Ephemeris } from "../sim/ephemeris";
import { ArcKind } from "../sim/ship/propagate";
import { predictedStateAt, sampleIndex } from "../sim/ship/predict";
import type { ShipController } from "../sim/ship/controller";
import { bodyState } from "../sim/nav/bodies";

export const ARC_COLOR: Record<ArcKind, string> = {
  [ArcKind.Coast]: "#8394ad",
  [ArcKind.Sail]: "#f2c14e",
  [ArcKind.Ion]: "#4fe0ff",
  [ArcKind.IonSail]: "#b4ff7a",
};

const SHIP_COLOR = "#ffffff";
const TARGET_COLOR = "#ff9a3c";

/**
 * Draws the player's ship, its predicted trajectory (coloured by thrust mode), plan boundaries,
 * the target and the predicted closest approach. All positions are floating-origin relative.
 */
export class ShipLayer {
  readonly group = new THREE.Group();
  private readonly path: THREE.Line;
  private pathPos = new Float32Array(0);
  private pathColor = new Float32Array(0);
  private readonly points: THREE.Points;
  private readonly pointPos = new Float32Array(5 * 3);
  private readonly pointColor = new Float32Array(5 * 3);
  private readonly pointSize = new Float32Array(5);
  private readonly pointShape = new Float32Array(5);
  private readonly approachLine: THREE.Line;
  private readonly approachPos = new Float32Array(6);
  private readonly nodes: THREE.Points;
  private nodePos = new Float32Array(0);
  private nodeWorld = new Float64Array(0);
  private readonly label: HTMLDivElement;
  private readonly targetLabel: HTMLDivElement;
  private readonly approachLabel: HTMLDivElement;
  private lastVersion = -1;
  private readonly arcColors = Object.fromEntries(
    Object.entries(ARC_COLOR).map(([k, c]) => [k, new THREE.Color(c)]),
  ) as unknown as Record<number, THREE.Color>;

  constructor(
    private readonly ship: ShipController,
    private readonly eph: Ephemeris,
    labelLayer: HTMLElement,
  ) {
    const pathGeom = new THREE.BufferGeometry();
    this.path = new THREE.Line(
      pathGeom,
      new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.95, depthTest: false }),
    );
    this.path.frustumCulled = false;
    this.path.renderOrder = 6;

    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(this.pointPos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("color", new THREE.BufferAttribute(this.pointColor, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("size", new THREE.BufferAttribute(this.pointSize, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("shape", new THREE.BufferAttribute(this.pointShape, 1).setUsage(THREE.DynamicDrawUsage));
    this.points = new THREE.Points(
      g,
      new THREE.ShaderMaterial({
        vertexShader: `
          attribute vec3 color; attribute float size; attribute float shape;
          varying vec3 vColor; varying float vShape;
          void main(){ vColor = color; vShape = shape;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_PointSize = size; }`,
        fragmentShader: `
          varying vec3 vColor; varying float vShape;
          void main(){
            vec2 p = gl_PointCoord * 2.0 - 1.0;
            float d = abs(p.x) + abs(p.y);           // diamond
            float a;
            if (vShape < 0.5) a = smoothstep(1.0, 0.85, d);                                  // filled diamond
            else if (vShape < 1.5) a = smoothstep(0.65, 0.75, d) * smoothstep(1.0, 0.9, d);  // hollow diamond
            else { float r = length(p); a = smoothstep(0.7, 0.78, r) * smoothstep(1.0, 0.92, r); } // ring
            if (a < 0.02) discard;
            gl_FragColor = vec4(vColor, a);
          }`,
        transparent: true,
        depthTest: false,
        depthWrite: false,
      }),
    );
    this.points.frustumCulled = false;
    this.points.renderOrder = 8;

    this.approachLine = new THREE.Line(
      new THREE.BufferGeometry().setAttribute(
        "position",
        new THREE.BufferAttribute(this.approachPos, 3).setUsage(THREE.DynamicDrawUsage),
      ),
      new THREE.LineBasicMaterial({ color: TARGET_COLOR, transparent: true, opacity: 0.8, depthTest: false }),
    );
    this.approachLine.frustumCulled = false;
    this.approachLine.renderOrder = 7;

    this.nodes = new THREE.Points(
      new THREE.BufferGeometry(),
      new THREE.PointsMaterial({ color: 0xffffff, size: 5, sizeAttenuation: false, depthTest: false }),
    );
    this.nodes.frustumCulled = false;
    this.nodes.renderOrder = 7;

    this.group.add(this.path, this.nodes, this.approachLine, this.points);

    const mkLabel = (cls: string) => {
      const el = document.createElement("div");
      el.className = `map-label strong ${cls}`;
      labelLayer.appendChild(el);
      return el;
    };
    this.label = mkLabel("ship-label");
    this.targetLabel = mkLabel("target-label");
    this.approachLabel = mkLabel("approach-label");
  }

  /** Current ship position in world coordinates (for camera follow). */
  shipWorldPosition(): [number, number, number] {
    return [...this.ship.state.r];
  }

  update(
    origin: Float64Array,
    t: number,
    pixelRatio: number,
    camera: THREE.Camera,
    w: number,
    h: number,
  ): void {
    const ship = this.ship;
    const [ox, oy, oz] = [origin[0]!, origin[1]!, origin[2]!];
    if (ship.version !== this.lastVersion) this.rebuildNodes();

    // Trajectory from now on.
    const p = ship.prediction;
    if (p && p.t.length > 1) {
      const startIdx = t <= p.t[0]! ? 0 : sampleIndex(p, t) + 1;
      const count = p.t.length - startIdx + 1;
      if (this.pathPos.length < count * 3) {
        this.pathPos = new Float32Array(count * 3 * 2);
        this.pathColor = new Float32Array(count * 3 * 2);
        this.path.geometry.setAttribute(
          "position",
          new THREE.BufferAttribute(this.pathPos, 3).setUsage(THREE.DynamicDrawUsage),
        );
        this.path.geometry.setAttribute(
          "color",
          new THREE.BufferAttribute(this.pathColor, 3).setUsage(THREE.DynamicDrawUsage),
        );
      }
      // First vertex: the live ship (or the departure point while docked).
      const first = t <= p.t[0]! ? [p.pos[0]!, p.pos[1]!, p.pos[2]!] : ship.state.r;
      this.pathPos[0] = first[0]! - ox;
      this.pathPos[1] = first[1]! - oy;
      this.pathPos[2] = first[2]! - oz;
      const c0 = this.arcColors[p.kind[Math.max(startIdx - 1, 0)]!]!;
      this.pathColor.set([c0.r, c0.g, c0.b], 0);
      for (let i = startIdx, v = 1; i < p.t.length; i++, v++) {
        this.pathPos[v * 3] = p.pos[i * 3]! - ox;
        this.pathPos[v * 3 + 1] = p.pos[i * 3 + 1]! - oy;
        this.pathPos[v * 3 + 2] = p.pos[i * 3 + 2]! - oz;
        const c = this.arcColors[p.kind[i]!]!;
        this.pathColor[v * 3] = c.r;
        this.pathColor[v * 3 + 1] = c.g;
        this.pathColor[v * 3 + 2] = c.b;
      }
      this.path.geometry.setDrawRange(0, count);
      this.path.geometry.getAttribute("position").needsUpdate = true;
      this.path.geometry.getAttribute("color").needsUpdate = true;
      this.path.visible = true;
    } else {
      this.path.visible = false;
    }

    // Plan boundary nodes.
    for (let i = 0; i < this.nodeWorld.length; i += 3) {
      this.nodePos[i] = this.nodeWorld[i]! - ox;
      this.nodePos[i + 1] = this.nodeWorld[i + 1]! - oy;
      this.nodePos[i + 2] = this.nodeWorld[i + 2]! - oz;
    }
    if (this.nodePos.length) this.nodes.geometry.getAttribute("position").needsUpdate = true;

    // Markers: 0 ship, 1 target now, 2 ship at approach, 3 target at approach.
    const set = (slot: number, pos: readonly number[] | null, color: string, size: number, shape: number) => {
      if (!pos) {
        this.pointSize[slot] = 0;
        return;
      }
      this.pointPos[slot * 3] = pos[0]! - ox;
      this.pointPos[slot * 3 + 1] = pos[1]! - oy;
      this.pointPos[slot * 3 + 2] = pos[2]! - oz;
      const c = new THREE.Color(color);
      this.pointColor.set([c.r, c.g, c.b], slot * 3);
      this.pointSize[slot] = size * pixelRatio;
      this.pointShape[slot] = shape;
    };
    set(0, ship.state.r, SHIP_COLOR, 14, 0);
    let targetNow: number[] | null = null;
    if (ship.target !== null) {
      const s = this.eph.stateAt(ship.target, t);
      targetNow = [s.x, s.y, s.z];
    } else if (ship.contact) targetNow = bodyState(ship.contact.body, t).r;
    set(1, targetNow, TARGET_COLOR, 24, 2);
    const ap = ship.approach && ship.approach.t >= t ? ship.approach : null;
    set(2, ap ? ap.shipPos : null, SHIP_COLOR, 14, 1);
    set(3, ap ? ap.targetPos : null, TARGET_COLOR, 18, 2);
    set(4, null, SHIP_COLOR, 0, 0);
    const pg = this.points.geometry;
    pg.getAttribute("position").needsUpdate = true;
    pg.getAttribute("color").needsUpdate = true;
    pg.getAttribute("size").needsUpdate = true;
    pg.getAttribute("shape").needsUpdate = true;

    if (ap) {
      this.approachPos.set([ap.shipPos[0] - ox, ap.shipPos[1] - oy, ap.shipPos[2] - oz], 0);
      this.approachPos.set([ap.targetPos[0] - ox, ap.targetPos[1] - oy, ap.targetPos[2] - oz], 3);
      this.approachLine.geometry.getAttribute("position").needsUpdate = true;
      this.approachLine.visible = true;
    } else {
      this.approachLine.visible = false;
    }

    // Labels.
    const place = (el: HTMLDivElement, pos: readonly number[] | null, text: string) => {
      if (!pos) {
        el.style.display = "none";
        return;
      }
      const v = new THREE.Vector3(pos[0]! - ox, pos[1]! - oy, pos[2]! - oz).project(camera);
      if (v.z > 1 || v.x < -1.1 || v.x > 1.1 || v.y < -1.1 || v.y > 1.1) {
        el.style.display = "none";
        return;
      }
      el.style.display = "block";
      el.textContent = text;
      el.style.transform = `translate(${(v.x * 0.5 + 0.5) * w + 12}px, ${(-v.y * 0.5 + 0.5) * h - 8}px)`;
    };
    place(this.label, ship.state.r, `▲ ${ship.spec.name}`);
    place(this.targetLabel, targetNow, "◎ target");
    place(this.approachLabel, ap ? ap.shipPos : null, "closest approach");
  }

  /** Hide the ship, its plan and its labels (the replay of the history is shown). */
  hide(): void {
    this.group.visible = false;
    for (const el of [this.label, this.targetLabel, this.approachLabel]) el.style.display = "none";
  }

  private rebuildNodes(): void {
    this.lastVersion = this.ship.version;
    const p = this.ship.prediction;
    const times = new Set<number>();
    for (const s of this.ship.plan.segments) {
      times.add(s.start);
      times.add(s.start + s.duration);
    }
    const pts: number[] = [];
    if (p) {
      for (const t of times) {
        if (t < p.t[0]! || t > p.t[p.t.length - 1]!) continue;
        pts.push(...predictedStateAt(p, t).r);
      }
    }
    this.nodeWorld = Float64Array.from(pts);
    this.nodePos = new Float32Array(pts.length);
    this.nodes.geometry.setAttribute(
      "position",
      new THREE.BufferAttribute(this.nodePos, 3).setUsage(THREE.DynamicDrawUsage),
    );
    this.nodes.visible = pts.length > 0;
  }

  dispose(): void {
    this.label.remove();
    this.targetLabel.remove();
    this.approachLabel.remove();
  }
}
