import * as THREE from "three";
import type { HistoryReplay } from "../hist/replay";

const MAX_SHIPS = 4000;

/** Colours of voyage kinds (VOYAGE_KIND): colony ships white, merchant convoys amber, war fleets red, expeditions cyan. */
export const VOYAGE_COLORS: [number, number, number][] = [
  [1, 1, 1],
  [0.96, 0.73, 0.26],
  [1, 0.3, 0.3],
  [0.35, 0.9, 0.95],
];

/** Ships of a recorded history in flight on the replay day, on their transfer conics. */
export class ReplayLayer {
  readonly group = new THREE.Group();
  private readonly points: THREE.Points;
  private readonly pos = new Float32Array(MAX_SHIPS * 3);
  private readonly col = new Float32Array(MAX_SHIPS * 3);
  private readonly active: number[] = [];
  /** Ships drawn in the last update. */
  visible = 0;

  constructor() {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("color", new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    g.setDrawRange(0, 0);
    this.points = new THREE.Points(
      g,
      new THREE.ShaderMaterial({
        uniforms: { uSize: { value: 5 } },
        vertexShader: `uniform float uSize; attribute vec3 color; varying vec3 vColor; void main(){ vColor = color; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_PointSize = uSize; }`,
        fragmentShader: `
          varying vec3 vColor;
          void main(){
            vec2 p = gl_PointCoord * 2.0 - 1.0;
            float d = max(abs(p.x), abs(p.y));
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
    this.group.add(this.points);
  }

  update(replay: HistoryReplay | null, origin: Float64Array, pixelRatio: number, show: boolean): void {
    (this.points.material as THREE.ShaderMaterial).uniforms.uSize!.value = 5 * pixelRatio;
    let n = 0;
    if (replay && show) {
      for (const v of replay.activeVoyages(this.active)) {
        if (n >= MAX_SHIPS) break;
        const r = replay.voyagePosition(v);
        this.pos[n * 3] = r[0] - origin[0]!;
        this.pos[n * 3 + 1] = r[1] - origin[1]!;
        this.pos[n * 3 + 2] = r[2] - origin[2]!;
        const c = VOYAGE_COLORS[replay.voyageKind(v)] ?? VOYAGE_COLORS[0]!;
        this.col[n * 3] = c[0];
        this.col[n * 3 + 1] = c[1];
        this.col[n * 3 + 2] = c[2];
        n++;
      }
    }
    this.visible = n;
    this.points.geometry.setDrawRange(0, n);
    this.points.geometry.getAttribute("position").needsUpdate = true;
    this.points.geometry.getAttribute("color").needsUpdate = true;
  }

  dispose(): void {
    this.points.geometry.dispose();
    (this.points.material as THREE.Material).dispose();
  }
}
