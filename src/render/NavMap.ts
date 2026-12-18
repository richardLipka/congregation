import * as THREE from "three";
import { AU, LIGHT_HOUR, SUN_RADIUS } from "../sim/constants";
import { sampleOrbit, type Ephemeris } from "../sim/ephemeris";
import { HABITAT_TYPES } from "../sim/habitat";
import type { World } from "../sim/generator";
import { WARP_LEVELS, type Clock, type Store, type UiState } from "../ui/store";
import { LANE_COLOR, TYPE_COLOR } from "./colors";
import { ShipLayer } from "./ShipLayer";
import type { ShipController } from "../sim/ship/controller";
import type { LiveHistory } from "../hist/live";
import { welcomeIn } from "../hist/liveState";
import { dayOfT, dayOfYear, tOfDay } from "../hist/calendar";

/** Where the map finds the live world, the reach estimate and the replay. */
export type SocietySource = () => {
  /** The history engine running live (its state colours the map and fills the traffic). */
  live: LiveHistory | null;
  reach?: Reach | null;
  /** Recorded history being replayed (shown while ui.replayOpen). */
  replay?: HistoryReplay | null;
  /** Merchants the captain knows of: the only ones the traffic shows. */
  known?: ReadonlySet<number> | null;
};
import { mapColoring, replayMapColoring } from "./societyColors";
import type { Reach } from "../sim/nav/reach";
import { TrafficLayer } from "./TrafficLayer";
import { ReplayLayer } from "./ReplayLayer";
import type { HistoryReplay } from "../hist/replay";

const ORBIT_SEGMENTS = 128;
const FOCUS_SEGMENTS = 720;
const MIN_DISTANCE = 2e5;
const MAX_DISTANCE = 3e13;
const PICK_RADIUS_PX = 10;
const MAX_LABELS = 40;

/**
 * 3D navigation map.
 *
 * Precision: the simulation is float64 in metres; the GPU is float32. Everything is rendered relative
 * to a floating origin (the camera target), computed in float64 on the CPU, so objects near the point
 * of interest are exact at any zoom. Whole-system orbit lines are float32 relative to the sun and are
 * faded out at close zoom, where the focused lane is redrawn precisely instead.
 */
export class NavMap {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(45, 1, 1, 1e14);
  private readonly labelLayer: HTMLDivElement;
  private readonly labels: HTMLDivElement[] = [];

  /** Floating origin = camera target, world coordinates (float64). */
  private readonly target = new Float64Array([0, 0, 0]);
  private distance = 9 * AU;
  private yaw = -Math.PI / 2;
  private pitch = 0.75;

  private readonly pos64: Float64Array;
  private readonly markerPos: Float32Array;
  private readonly screen: Float32Array;
  private readonly onScreen: Uint8Array;
  private readonly typeIndex: Uint8Array;

  private readonly markers: THREE.Points;
  private readonly markerMaterial: THREE.ShaderMaterial;
  private readonly orbits: THREE.LineSegments;
  private readonly orbitMaterial: THREE.ShaderMaterial;
  private readonly referenceRings: THREE.Group;
  private readonly sun: THREE.Group;
  private readonly focusLine: THREE.Line;
  private readonly focusLinePos: Float32Array;
  private readonly focusSample = new Float64Array(FOCUS_SEGMENTS * 3);
  private focusLaneId = -1;
  private readonly rings: THREE.Points;
  private readonly ringPos = new Float32Array(9);
  private readonly ringColor = new Float32Array(9);
  private readonly ringSize = new Float32Array(3);
  private readonly ruler: THREE.Line;
  private readonly rulerPos = new Float32Array(6);

  private fly: { from: Float64Array; startTime: number; fromDistance: number; toDistance: number } | null =
    null;
  private raf = 0;
  private lastFrame = 0;
  private fpsAccum = { frames: 0, time: 0 };
  private drag: { button: number; x: number; y: number; moved: boolean } | null = null;
  private readonly disposers: (() => void)[] = [];
  private readonly shipLayer: ShipLayer | null;
  private frameCount = 0;
  private readonly traffic: TrafficLayer | null;
  private readonly replayLayer = new ReplayLayer();
  private markerColors: Float32Array | null = null;
  private colorKey = "";

  constructor(
    private readonly container: HTMLElement,
    private readonly world: World,
    private readonly eph: Ephemeris,
    private readonly store: Store<UiState>,
    private readonly clock: Clock,
    private readonly ship: ShipController | null = null,
    private readonly source: SocietySource | null = null,
  ) {
    const n = eph.count;
    this.pos64 = new Float64Array(n * 3);
    this.markerPos = new Float32Array(n * 3);
    this.screen = new Float32Array(n * 2);
    this.onScreen = new Uint8Array(n);
    this.typeIndex = new Uint8Array(world.habitats.map((h) => HABITAT_TYPES.indexOf(h.type)));

    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setClearColor(0x03050a);
    container.appendChild(this.renderer.domElement);
    this.renderer.domElement.className = "navmap-canvas";

    this.labelLayer = document.createElement("div");
    this.labelLayer.className = "label-layer";
    container.appendChild(this.labelLayer);

    this.camera.up.set(0, 0, 1);

    this.sun = this.createSun();
    this.referenceRings = this.createReferenceRings();
    ({ lines: this.orbits, material: this.orbitMaterial } = this.createOrbitLines());
    ({ points: this.markers, material: this.markerMaterial } = this.createMarkers());

    this.focusLinePos = new Float32Array((FOCUS_SEGMENTS + 1) * 3);
    const focusGeom = new THREE.BufferGeometry();
    focusGeom.setAttribute(
      "position",
      new THREE.BufferAttribute(this.focusLinePos, 3).setUsage(THREE.DynamicDrawUsage),
    );
    this.focusLine = new THREE.Line(
      focusGeom,
      new THREE.LineBasicMaterial({ color: 0x9fd0ff, transparent: true, opacity: 0.85, depthTest: false }),
    );
    this.focusLine.frustumCulled = false;
    this.focusLine.renderOrder = 2;

    this.rings = this.createRings();

    const rulerGeom = new THREE.BufferGeometry();
    rulerGeom.setAttribute(
      "position",
      new THREE.BufferAttribute(this.rulerPos, 3).setUsage(THREE.DynamicDrawUsage),
    );
    this.ruler = new THREE.Line(
      rulerGeom,
      new THREE.LineDashedMaterial({ color: 0xffe08a, dashSize: 1, gapSize: 1, depthTest: false }),
    );
    this.ruler.frustumCulled = false;
    this.ruler.renderOrder = 3;

    this.scene.add(
      this.referenceRings,
      this.orbits,
      this.sun,
      this.focusLine,
      this.markers,
      this.ruler,
      this.rings,
    );
    this.shipLayer = ship ? new ShipLayer(ship, eph, this.labelLayer) : null;
    if (this.shipLayer) this.scene.add(this.shipLayer.group);
    this.traffic = source ? new TrafficLayer(eph) : null;
    if (this.traffic) this.scene.add(this.traffic.group);
    this.scene.add(this.replayLayer.group);

    this.bindInput();
    this.resize();
    const ro = new ResizeObserver(() => this.resize());
    ro.observe(container);
    this.disposers.push(() => ro.disconnect());
  }

  start(): void {
    this.lastFrame = performance.now();
    const loop = (now: number) => {
      this.frame(now);
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  dispose(): void {
    cancelAnimationFrame(this.raf);
    this.disposers.forEach((d) => d());
    this.shipLayer?.dispose();
    this.traffic?.dispose();
    this.replayLayer.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
    this.labelLayer.remove();
  }

  /** Smoothly fly the camera to a habitat and follow it. */
  focusOn(id: number): void {
    this.startFly();
    this.store.set({ selected: id, follow: true, followShip: false });
  }

  /** Smoothly fly the camera to the player's ship and follow it. */
  focusShip(): void {
    if (!this.ship) return;
    this.startFly();
    this.store.set({ followShip: true, follow: false });
  }

  private startFly(): void {
    this.fly = {
      from: Float64Array.from(this.target),
      startTime: performance.now(),
      fromDistance: this.distance,
      toDistance: Math.min(this.distance, 3e9),
    };
  }

  /** Fly back to the whole-system overview. */
  overview(): void {
    this.store.set({ follow: false, followShip: false });
    this.fly = null;
    this.target.fill(0);
    this.distance = 9 * AU;
  }

  // ---------------------------------------------------------------- frame

  /** One simulation + render step; public for profiling. */
  frame(now: number): void {
    const dt = Math.min((now - this.lastFrame) / 1000, 0.1);
    this.lastFrame = now;
    const ui = this.store.get();
    const src = this.source?.();
    // Replaying the recorded history: the map shows the replay day; the live game stands still.
    const rp = ui.replayOpen ? (src?.replay ?? null) : null;
    if (rp) rp.advance(dt);
    else if (!ui.paused) {
      // The clock waits for the world: it never runs ahead of the engine's day.
      // While the record loads there is no world yet: hold (unless this world has no record).
      const live = src?.live ?? null;
      const limit = live ? live.clockLimitDay() : ui.liveMissing ? null : dayOfT(this.clock.t);
      const tMax = limit === null ? Infinity : tOfDay(limit);
      const next = this.clock.t + dt * WARP_LEVELS[ui.warpIndex]!;
      this.clock.t = Math.max(this.clock.t, Math.min(next, tMax));
      this.waiting = next > tMax;
    }

    this.fpsAccum.frames++;
    this.fpsAccum.time += dt;
    if (this.fpsAccum.time > 0.5) {
      this.store.set({ fps: Math.round(this.fpsAccum.frames / this.fpsAccum.time) });
      this.fpsAccum = { frames: 0, time: 0 };
    }

    this.eph.positionsAt(rp ? rp.t : this.clock.t, this.pos64);
    if (this.ship && !rp) {
      this.ship.advance(this.clock.t);
      if (++this.frameCount % 15 === 0) this.ship.refreshApproach();
    }
    const live = src?.live ?? null;
    live?.refreshState();
    const state = !rp ? (live?.state ?? null) : null;
    this.updateMarkerColors(ui, rp);
    this.updateCameraTarget(ui, now);
    this.updateCamera();

    const [ox, oy, oz] = this.target as unknown as [number, number, number];
    const n = this.eph.count;
    for (let k = 0; k < n; k++) {
      this.markerPos[k * 3] = this.pos64[k * 3]! - ox;
      this.markerPos[k * 3 + 1] = this.pos64[k * 3 + 1]! - oy;
      this.markerPos[k * 3 + 2] = this.pos64[k * 3 + 2]! - oz;
    }
    this.markers.geometry.getAttribute("position").needsUpdate = true;

    this.sun.position.set(-ox, -oy, -oz);
    this.orbits.position.set(-ox, -oy, -oz);
    this.referenceRings.position.set(-ox, -oy, -oz);

    const vis = ui.visibleTypes;
    const visVec = new THREE.Vector4(
      vis.cylinder ? 1 : 0,
      vis.rock ? 1 : 0,
      vis.swallower ? 1 : 0,
      vis.bauble ? 1 : 0,
    );
    this.markerMaterial.uniforms.uVisible!.value = visVec;
    this.orbitMaterial.uniforms.uVisible!.value = visVec;
    // Whole-system lines: fade out at close zoom where float32 error becomes visible.
    const fade = THREE.MathUtils.clamp((Math.log10(this.distance) - 9.3) / 1.2, 0, 1);
    this.orbitMaterial.uniforms.uOpacity!.value = ui.showOrbits ? fade * this.orbitBaseOpacity() : 0;
    (this.referenceRings.children as THREE.Line[]).forEach((l) => {
      (l.material as THREE.LineBasicMaterial).opacity = 0.35 * THREE.MathUtils.clamp(fade * 1.5, 0, 1);
    });

    if (this.traffic) {
      this.traffic.selectedShip = ui.selectedShip ?? this.ship?.contact?.id ?? null;
      this.traffic.known = src?.known ?? null;
    }
    this.traffic?.update(state, this.target, this.clock.t, this.renderer.getPixelRatio(), ui.showTraffic);
    this.replayLayer.update(rp, this.target, this.renderer.getPixelRatio(), ui.showTraffic);
    this.updateFocusLine(ui);
    this.updateRingsAndRuler(ui);
    if (rp) this.shipLayer?.hide();
    else if (this.shipLayer) this.shipLayer.group.visible = true;
    if (!rp)
      this.shipLayer?.update(
        this.target,
        this.clock.t,
        this.renderer.getPixelRatio(),
        this.camera,
        this.container.clientWidth,
        this.container.clientHeight,
      );
    this.projectToScreen();
    this.renderer.render(this.scene, this.camera);
    this.updateLabels(ui);
  }

  private orbitBaseOpacity(): number {
    // Denser worlds get dimmer lines so the disc does not turn into a solid sheet.
    return THREE.MathUtils.clamp(12 / Math.sqrt(this.world.lanes.length), 0.15, 0.6);
  }

  private updateCameraTarget(ui: UiState, now: number): void {
    let focus: [number, number, number] | null = null;
    if (ui.followShip && this.ship) focus = [...this.ship.state.r];
    else if (ui.follow && ui.selected !== null) {
      const k = ui.selected;
      focus = [this.pos64[k * 3]!, this.pos64[k * 3 + 1]!, this.pos64[k * 3 + 2]!];
    }
    if (focus) {
      const [hx, hy, hz] = focus;
      if (this.fly) {
        const u = Math.min((now - this.fly.startTime) / 900, 1);
        const s = u * u * (3 - 2 * u);
        this.target[0] = this.fly.from[0]! + (hx - this.fly.from[0]!) * s;
        this.target[1] = this.fly.from[1]! + (hy - this.fly.from[1]!) * s;
        this.target[2] = this.fly.from[2]! + (hz - this.fly.from[2]!) * s;
        this.distance = Math.exp(
          Math.log(this.fly.fromDistance) +
            (Math.log(this.fly.toDistance) - Math.log(this.fly.fromDistance)) * s,
        );
        if (u >= 1) this.fly = null;
      } else {
        this.target[0] = hx;
        this.target[1] = hy;
        this.target[2] = hz;
      }
    }
  }

  private updateCamera(): void {
    const d = this.distance;
    const cp = Math.cos(this.pitch);
    this.camera.position.set(
      d * cp * Math.cos(this.yaw),
      d * cp * Math.sin(this.yaw),
      d * Math.sin(this.pitch),
    );
    this.camera.lookAt(0, 0, 0);
    this.camera.near = d * 1e-3;
    this.camera.far = d * 10 + 20 * AU;
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld();
  }

  private updateFocusLine(ui: UiState): void {
    const id = ui.selected ?? ui.hovered;
    if (id === null || !ui.showOrbits) {
      this.focusLine.visible = false;
      return;
    }
    const lane = this.world.lanes[this.world.habitats[id]!.laneId]!;
    if (lane.id !== this.focusLaneId) {
      sampleOrbit(lane.elements, FOCUS_SEGMENTS, this.focusSample);
      this.focusLaneId = lane.id;
    }
    const [ox, oy, oz] = this.target as unknown as [number, number, number];
    for (let s = 0; s <= FOCUS_SEGMENTS; s++) {
      const j = (s % FOCUS_SEGMENTS) * 3;
      this.focusLinePos[s * 3] = this.focusSample[j]! - ox;
      this.focusLinePos[s * 3 + 1] = this.focusSample[j + 1]! - oy;
      this.focusLinePos[s * 3 + 2] = this.focusSample[j + 2]! - oz;
    }
    this.focusLine.geometry.getAttribute("position").needsUpdate = true;
    (this.focusLine.material as THREE.LineBasicMaterial).color.set(LANE_COLOR[lane.cls]).offsetHSL(0, 0, 0.2);
    this.focusLine.visible = true;
  }

  private updateRingsAndRuler(ui: UiState): void {
    const slots: [number | null, string, number][] = [
      [ui.selected, "#ffffff", 22],
      [ui.rulerTarget, "#ffe08a", 22],
      [ui.hovered, "#9fd0ff", 16],
    ];
    const c = new THREE.Color();
    slots.forEach(([id, color, size], s) => {
      if (id === null) {
        this.ringSize[s] = 0;
        return;
      }
      this.ringPos[s * 3] = this.markerPos[id * 3]!;
      this.ringPos[s * 3 + 1] = this.markerPos[id * 3 + 1]!;
      this.ringPos[s * 3 + 2] = this.markerPos[id * 3 + 2]!;
      c.set(color);
      this.ringColor.set([c.r, c.g, c.b], s * 3);
      this.ringSize[s] = size * this.renderer.getPixelRatio();
    });
    const g = this.rings.geometry;
    g.getAttribute("position").needsUpdate = true;
    g.getAttribute("color").needsUpdate = true;
    g.getAttribute("size").needsUpdate = true;

    if (ui.selected !== null && ui.rulerTarget !== null) {
      for (let j = 0; j < 3; j++) {
        this.rulerPos[j] = this.markerPos[ui.selected * 3 + j]!;
        this.rulerPos[3 + j] = this.markerPos[ui.rulerTarget * 3 + j]!;
      }
      this.ruler.geometry.getAttribute("position").needsUpdate = true;
      this.ruler.computeLineDistances();
      const mat = this.ruler.material as THREE.LineDashedMaterial;
      mat.dashSize = this.distance * 0.01;
      mat.gapSize = this.distance * 0.008;
      this.ruler.visible = true;
    } else {
      this.ruler.visible = false;
    }
  }

  private projectToScreen(): void {
    const m = new THREE.Matrix4().multiplyMatrices(
      this.camera.projectionMatrix,
      this.camera.matrixWorldInverse,
    );
    const e = m.elements;
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    const vis = this.store.get().visibleTypes;
    const typeVisible = HABITAT_TYPES.map((t) => vis[t]);
    for (let k = 0; k < this.eph.count; k++) {
      const x = this.markerPos[k * 3]!;
      const y = this.markerPos[k * 3 + 1]!;
      const z = this.markerPos[k * 3 + 2]!;
      const cw = e[3]! * x + e[7]! * y + e[11]! * z + e[15]!;
      if (cw <= 0 || !typeVisible[this.typeIndex[k]!]) {
        this.onScreen[k] = 0;
        continue;
      }
      const cx = (e[0]! * x + e[4]! * y + e[8]! * z + e[12]!) / cw;
      const cy = (e[1]! * x + e[5]! * y + e[9]! * z + e[13]!) / cw;
      this.screen[k * 2] = (cx * 0.5 + 0.5) * w;
      this.screen[k * 2 + 1] = (-cy * 0.5 + 0.5) * h;
      this.onScreen[k] = cx > -1.1 && cx < 1.1 && cy > -1.1 && cy < 1.1 ? 1 : 0;
    }
  }

  private pick(px: number, py: number): number | null {
    let best: number | null = null;
    let bestD = PICK_RADIUS_PX * PICK_RADIUS_PX;
    for (let k = 0; k < this.eph.count; k++) {
      if (!this.onScreen[k]) continue;
      const dx = this.screen[k * 2]! - px;
      const dy = this.screen[k * 2 + 1]! - py;
      const d = dx * dx + dy * dy;
      if (d < bestD) {
        bestD = d;
        best = k;
      }
    }
    return best;
  }

  private updateLabels(ui: UiState): void {
    const ids: number[] = [];
    const add = (id: number | null) => {
      if (id !== null && this.onScreen[id] && !ids.includes(id)) ids.push(id);
    };
    add(ui.selected);
    add(ui.rulerTarget);
    add(ui.hovered);
    // When zoomed in, label the habitats nearest to the camera target.
    if (this.distance < 4e10) {
      const near: [number, number][] = [];
      const limit2 = (this.distance * 1.5) ** 2;
      for (let k = 0; k < this.eph.count; k++) {
        if (!this.onScreen[k]) continue;
        const x = this.markerPos[k * 3]!;
        const y = this.markerPos[k * 3 + 1]!;
        const z = this.markerPos[k * 3 + 2]!;
        const d2 = x * x + y * y + z * z;
        if (d2 < limit2) near.push([d2, k]);
      }
      near.sort((a, b) => a[0] - b[0]);
      for (const [, k] of near) {
        if (ids.length >= MAX_LABELS) break;
        add(k);
      }
    }
    while (this.labels.length < ids.length) {
      const el = document.createElement("div");
      el.className = "map-label";
      this.labelLayer.appendChild(el);
      this.labels.push(el);
    }
    this.labels.forEach((el, s) => {
      const id = ids[s];
      if (id === undefined) {
        el.style.display = "none";
        return;
      }
      const hab = this.world.habitats[id]!;
      el.style.display = "block";
      el.textContent = hab.name;
      el.style.color =
        id === ui.selected ? "#ffffff" : id === ui.rulerTarget ? "#ffe08a" : TYPE_COLOR[hab.type];
      el.style.transform = `translate(${this.screen[id * 2]! + 10}px, ${this.screen[id * 2 + 1]! - 8}px)`;
      el.classList.toggle("strong", id === ui.selected || id === ui.rulerTarget || id === ui.hovered);
    });
  }

  // ---------------------------------------------------------------- scene objects

  private createSun(): THREE.Group {
    const group = new THREE.Group();
    const sphere = new THREE.Mesh(
      new THREE.SphereGeometry(SUN_RADIUS, 48, 24),
      new THREE.MeshBasicMaterial({ color: 0xffc46b }),
    );
    const glowGeom = new THREE.BufferGeometry();
    glowGeom.setAttribute("position", new THREE.BufferAttribute(new Float32Array(3), 3));
    const glow = new THREE.Points(
      glowGeom,
      new THREE.ShaderMaterial({
        uniforms: { uSize: { value: 26 * Math.min(window.devicePixelRatio, 2) } },
        vertexShader: `uniform float uSize; void main(){ gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_PointSize = uSize; }`,
        fragmentShader: `void main(){ vec2 p = gl_PointCoord*2.0-1.0; float r = dot(p,p); if(r>1.0) discard; float a = exp(-r*4.0); gl_FragColor = vec4(1.0,0.78,0.45,a); }`,
        transparent: true,
        depthTest: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    glow.frustumCulled = false;
    group.add(sphere, glow);
    return group;
  }

  private createReferenceRings(): THREE.Group {
    const group = new THREE.Group();
    const ring = (radius: number, color: number) => {
      const pts: THREE.Vector3[] = [];
      for (let s = 0; s <= 256; s++) {
        const a = (s / 256) * Math.PI * 2;
        pts.push(new THREE.Vector3(Math.cos(a) * radius, Math.sin(a) * radius, 0));
      }
      const line = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(pts),
        new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.35, depthTest: false }),
      );
      line.frustumCulled = false;
      group.add(line);
    };
    [1, 2, 3].forEach((r) => ring(r * AU, 0x2a3a50));
    ring(LIGHT_HOUR / 2, 0x6a3030); // the 1-light-hour envelope (max apoapsis)
    return group;
  }

  private createOrbitLines(): { lines: THREE.LineSegments; material: THREE.ShaderMaterial } {
    const lanes = this.world.lanes;
    const vertsPerLane = ORBIT_SEGMENTS * 2;
    const positions = new Float32Array(lanes.length * vertsPerLane * 3);
    const colors = new Float32Array(lanes.length * vertsPerLane * 3);
    const types = new Float32Array(lanes.length * vertsPerLane * 4);
    const sample = new Float64Array(ORBIT_SEGMENTS * 3);
    const c = new THREE.Color();
    lanes.forEach((lane, li) => {
      sampleOrbit(lane.elements, ORBIT_SEGMENTS, sample);
      c.set(LANE_COLOR[lane.cls]);
      const present = [0, 0, 0, 0];
      lane.habitats.forEach((id) => (present[HABITAT_TYPES.indexOf(this.world.habitats[id]!.type)] = 1));
      for (let s = 0; s < ORBIT_SEGMENTS; s++) {
        for (let end = 0; end < 2; end++) {
          const src = ((s + end) % ORBIT_SEGMENTS) * 3;
          const v = li * vertsPerLane + s * 2 + end;
          positions[v * 3] = sample[src]!;
          positions[v * 3 + 1] = sample[src + 1]!;
          positions[v * 3 + 2] = sample[src + 2]!;
          colors.set([c.r, c.g, c.b], v * 3);
          types.set(present, v * 4);
        }
      }
    });
    const geom = new THREE.BufferGeometry();
    geom.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geom.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    geom.setAttribute("laneTypes", new THREE.BufferAttribute(types, 4));
    const material = new THREE.ShaderMaterial({
      uniforms: { uOpacity: { value: 0.3 }, uVisible: { value: new THREE.Vector4(1, 1, 1, 1) } },
      vertexShader: `
        attribute vec3 color; attribute vec4 laneTypes;
        uniform vec4 uVisible; varying vec3 vColor; varying float vShow;
        void main(){
          vColor = color; vShow = dot(laneTypes, uVisible) > 0.0 ? 1.0 : 0.0;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: `
        uniform float uOpacity; varying vec3 vColor; varying float vShow;
        void main(){ if (vShow < 0.5 || uOpacity < 0.005) discard; gl_FragColor = vec4(vColor * uOpacity, 1.0); }`,
      // Opaque on purpose: thousands of overlapping lines with blending cost ~4× more fill time on
      // integrated GPUs. Colour is pre-dimmed instead (uOpacity acts as brightness).
      transparent: false,
      depthTest: false,
      depthWrite: false,
    });
    const lines = new THREE.LineSegments(geom, material);
    lines.frustumCulled = false;
    return { lines, material };
  }

  /** Whether the clock is held back waiting for the engine (the top bar says so). */
  waiting = false;

  /** Recolour habitat markers when the map mode, the selection or the society changes. */
  private updateMarkerColors(ui: UiState, rp: HistoryReplay | null): void {
    if (rp) {
      const view = ui.replayView;
      const plague = ui.replayPlague;
      const faith = ui.replayFaith;
      const monthly = view !== null || plague || faith ? Math.floor(rp.day / 30) : "";
      const key = `replay|${rp.version}|${ui.selected}|${view}|${plague}|${faith}|${monthly}`;
      if (key === this.colorKey || !this.markerColors) return;
      this.colorKey = key;
      this.applyColoring(replayMapColoring(rp, ui.selected, view, plague, faith));
      return;
    }
    const src = this.source?.();
    const live = src?.live ?? null;
    const state = live?.state ?? null;
    const view = live?.view ?? null;
    const viewYear = ui.mapMode === "polity" && view ? ui.historyView : null;
    const key = `${ui.mapMode}|${ui.mapMode === "polity" ? ui.selected : ""}|${viewYear}|${live?.stateVersion ?? -1}|${ui.mapMode === "reach" ? ui.reachVersion : ""}`;
    if (key === this.colorKey || !this.markerColors) return;
    this.colorKey = key;
    const coloring = mapColoring(
      state || ui.mapMode === "reach" ? ui.mapMode : "type",
      state,
      this.world.habitats.map((h) => h.type),
      ui.selected,
      {
        viewOwners: viewYear !== null ? view!.ownersOn(dayOfYear(viewYear)) : null,
        names: (p) => live?.polity(p)?.name ?? view?.index.polities[p]?.name ?? "?",
        enemies: (p) => {
          const P = live?.polity(p);
          if (!P || !view) return [];
          const out = new Set<number>();
          for (const w of P.wars) {
            const r = view.index.wars[w];
            if (!r) continue;
            const mine = r.sideA.includes(p);
            for (const x of mine ? r.sideD : r.sideA) out.add(x);
          }
          return [...out];
        },
        reach: src?.reach,
        refused: state ? (i) => !welcomeIn(state, i) : undefined,
      },
    );
    this.applyColoring(coloring);
  }

  private applyColoring(coloring: { colorOf: (habitat: number) => string }): void {
    if (!this.markerColors) return;
    const c = new THREE.Color();
    const cache = new Map<string, THREE.Color>();
    for (let k = 0; k < this.eph.count; k++) {
      const hex = coloring.colorOf(k);
      let col = cache.get(hex);
      if (!col) cache.set(hex, (col = c.clone().set(hex)));
      this.markerColors.set([col.r, col.g, col.b], k * 3);
    }
    this.markers.geometry.getAttribute("color").needsUpdate = true;
  }

  private createMarkers(): { points: THREE.Points; material: THREE.ShaderMaterial } {
    const n = this.eph.count;
    const colors = new Float32Array(n * 3);
    const sizes = new Float32Array(n);
    const types = new Float32Array(n);
    const c = new THREE.Color();
    const pr = Math.min(window.devicePixelRatio, 2);
    this.world.habitats.forEach((h, k) => {
      c.set(TYPE_COLOR[h.type]);
      colors.set([c.r, c.g, c.b], k * 3);
      // 3–7 px depending on physical size.
      sizes[k] = (3 + 1.3 * THREE.MathUtils.clamp(Math.log10(h.physics.radius / 100), 0, 3)) * pr;
      types[k] = HABITAT_TYPES.indexOf(h.type);
    });
    const geom = new THREE.BufferGeometry();
    geom.setAttribute(
      "position",
      new THREE.BufferAttribute(this.markerPos, 3).setUsage(THREE.DynamicDrawUsage),
    );
    geom.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    this.markerColors = colors;
    geom.setAttribute("size", new THREE.BufferAttribute(sizes, 1));
    geom.setAttribute("typeIndex", new THREE.BufferAttribute(types, 1));
    const material = new THREE.ShaderMaterial({
      uniforms: { uVisible: { value: new THREE.Vector4(1, 1, 1, 1) } },
      vertexShader: `
        attribute vec3 color; attribute float size; attribute float typeIndex;
        uniform vec4 uVisible; varying vec3 vColor;
        void main(){
          vColor = color;
          float show = typeIndex < 0.5 ? uVisible.x : typeIndex < 1.5 ? uVisible.y : typeIndex < 2.5 ? uVisible.z : uVisible.w;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = size * show;
        }`,
      fragmentShader: `
        varying vec3 vColor;
        void main(){
          vec2 p = gl_PointCoord * 2.0 - 1.0; float r = dot(p, p);
          if (r > 1.0) discard;
          float a = smoothstep(1.0, 0.55, r);
          gl_FragColor = vec4(vColor * (1.0 + 0.6 * (1.0 - r)), a);
        }`,
      transparent: true,
      depthTest: false,
      depthWrite: false,
    });
    const points = new THREE.Points(geom, material);
    points.frustumCulled = false;
    points.renderOrder = 4;
    return { points, material };
  }

  private createRings(): THREE.Points {
    const geom = new THREE.BufferGeometry();
    geom.setAttribute(
      "position",
      new THREE.BufferAttribute(this.ringPos, 3).setUsage(THREE.DynamicDrawUsage),
    );
    geom.setAttribute("color", new THREE.BufferAttribute(this.ringColor, 3).setUsage(THREE.DynamicDrawUsage));
    geom.setAttribute("size", new THREE.BufferAttribute(this.ringSize, 1).setUsage(THREE.DynamicDrawUsage));
    const points = new THREE.Points(
      geom,
      new THREE.ShaderMaterial({
        vertexShader: `
          attribute vec3 color; attribute float size; varying vec3 vColor;
          void main(){ vColor = color; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_PointSize = size; }`,
        fragmentShader: `
          varying vec3 vColor;
          void main(){ vec2 p = gl_PointCoord*2.0-1.0; float r = length(p);
            float a = smoothstep(0.72, 0.8, r) * smoothstep(1.0, 0.92, r); if (a < 0.01) discard;
            gl_FragColor = vec4(vColor, a); }`,
        transparent: true,
        depthTest: false,
        depthWrite: false,
      }),
    );
    points.frustumCulled = false;
    points.renderOrder = 5;
    return points;
  }

  // ---------------------------------------------------------------- input

  private resize(): void {
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / Math.max(h, 1);
  }

  private bindInput(): void {
    const el = this.renderer.domElement;
    const on = <K extends keyof HTMLElementEventMap>(
      target: HTMLElement | Window,
      type: K,
      fn: (e: HTMLElementEventMap[K]) => void,
      opts?: AddEventListenerOptions,
    ) => {
      target.addEventListener(type, fn as EventListener, opts);
      this.disposers.push(() => target.removeEventListener(type, fn as EventListener));
    };

    on(el, "contextmenu", (e) => e.preventDefault());
    on(el, "pointerdown", (e) => {
      el.setPointerCapture(e.pointerId);
      this.drag = { button: e.button, x: e.clientX, y: e.clientY, moved: false };
    });
    on(el, "pointermove", (e) => {
      const rect = el.getBoundingClientRect();
      if (this.drag) {
        const dx = e.clientX - this.drag.x;
        const dy = e.clientY - this.drag.y;
        if (Math.abs(dx) + Math.abs(dy) > 2) this.drag.moved = true;
        this.drag.x = e.clientX;
        this.drag.y = e.clientY;
        if (this.drag.button === 0) {
          this.yaw -= dx * 0.005;
          this.pitch = THREE.MathUtils.clamp(this.pitch + dy * 0.005, -1.55, 1.55);
        } else if (this.drag.moved) {
          this.pan(dx, dy);
        }
        return;
      }
      const hovered = this.pick(e.clientX - rect.left, e.clientY - rect.top);
      if (hovered !== this.store.get().hovered) this.store.set({ hovered });
    });
    on(el, "pointerup", (e) => {
      const drag = this.drag;
      this.drag = null;
      if (!drag || drag.moved || drag.button !== 0) return;
      const rect = el.getBoundingClientRect();
      const px = e.clientX - rect.left;
      const py = e.clientY - rect.top;
      const id = this.pick(px, py);
      if (e.shiftKey) {
        if (id !== null) this.store.set({ rulerTarget: id });
      } else if (id === null && this.traffic) {
        // No habitat under the cursor: perhaps a merchant ship.
        const vp = new THREE.Matrix4().multiplyMatrices(
          this.camera.projectionMatrix,
          this.camera.matrixWorldInverse,
        );
        const v = this.traffic.pick(vp, el.clientWidth, el.clientHeight, px, py, PICK_RADIUS_PX);
        this.store.set({ selected: null, selectedShip: v?.ship ?? null, follow: false });
      } else {
        this.store.set({
          selected: id,
          selectedShip: null,
          follow: id === null ? false : this.store.get().follow,
        });
      }
    });
    on(el, "dblclick", (e) => {
      const rect = el.getBoundingClientRect();
      const id = this.pick(e.clientX - rect.left, e.clientY - rect.top);
      if (id !== null) this.focusOn(id);
    });
    on(
      el,
      "wheel",
      (e) => {
        e.preventDefault();
        this.distance = THREE.MathUtils.clamp(
          this.distance * Math.exp(e.deltaY * 0.0012),
          MIN_DISTANCE,
          MAX_DISTANCE,
        );
        if (this.fly) this.fly.toDistance = this.distance;
      },
      { passive: false },
    );
    on(el, "pointerleave", () => this.store.set({ hovered: null }));
  }

  /** Pan the target in the ecliptic plane; stops following. */
  private pan(dx: number, dy: number): void {
    this.store.set({ follow: false, followShip: false });
    this.fly = null;
    const scale =
      (this.distance * Math.tan((this.camera.fov * Math.PI) / 360) * 2) / this.container.clientHeight;
    const right = new THREE.Vector3(-Math.sin(this.yaw), Math.cos(this.yaw), 0);
    const forward = new THREE.Vector3(-Math.cos(this.yaw), -Math.sin(this.yaw), 0);
    this.target[0] = this.target[0]! - (right.x * dx - forward.x * dy) * scale;
    this.target[1] = this.target[1]! - (right.y * dx - forward.y * dy) * scale;
  }
}
