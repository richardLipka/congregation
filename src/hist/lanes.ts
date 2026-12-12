import { SUN_GM } from "../sim/constants";
import type { OrbitalElements } from "../sim/kepler";

/**
 * Trade lanes (history-engine-design.md §3, milestone 2): undirected links from every habitat to its
 * cheapest neighbours to reach, with a transfer-window factor that follows the two orbits' phasing.
 * Trade along a lane swells when a Hohmann-like window is open and ebbs between windows, so convoys
 * and food flows follow the synodic periods.
 */
export class Lanes {
  readonly a: Int32Array;
  readonly b: Int32Array;
  /** Estimated Δv of the lane (m/s). */
  readonly dv: Float32Array;
  /** Optimal phase angle (b ahead of a) for a → b and for b → a (rad). */
  private readonly phiAB: Float32Array;
  private readonly phiBA: Float32Array;
  /** Lanes of each habitat (CSR). */
  readonly start: Int32Array;
  readonly list: Int32Array;
  /** Lanes owned by each habitat (where it is `a`): processed at its monthly update. */
  readonly ownStart: Int32Array;
  readonly ownList: Int32Array;
  /** Mean longitude at t = 0 and mean motion of each habitat. */
  private readonly lambda0: Float64Array;
  private readonly motion: Float64Array;

  constructor(elements: readonly OrbitalElements[], pairs: [number, number, number][]) {
    const n = elements.length;
    const m = pairs.length;
    this.a = new Int32Array(m);
    this.b = new Int32Array(m);
    this.dv = new Float32Array(m);
    this.phiAB = new Float32Array(m);
    this.phiBA = new Float32Array(m);
    this.lambda0 = new Float64Array(n);
    this.motion = new Float64Array(n);
    elements.forEach((e, i) => {
      this.lambda0[i] = e.raan + e.argp + e.m0;
      this.motion[i] = Math.sqrt(SUN_GM / e.a ** 3);
    });
    const deg = new Int32Array(n + 1);
    const own = new Int32Array(n + 1);
    pairs.forEach(([a, b, dv], k) => {
      this.a[k] = a;
      this.b[k] = b;
      this.dv[k] = dv;
      const ra = elements[a]!.a;
      const rb = elements[b]!.a;
      // Phase of the target ahead of the departure at launch for a half-ellipse transfer.
      this.phiAB[k] = Math.PI * (1 - ((ra + rb) / (2 * rb)) ** 1.5);
      this.phiBA[k] = Math.PI * (1 - ((ra + rb) / (2 * ra)) ** 1.5);
      deg[a + 1]!++;
      deg[b + 1]!++;
      own[a + 1]!++;
    });
    for (let i = 0; i < n; i++) {
      deg[i + 1] = deg[i + 1]! + deg[i]!;
      own[i + 1] = own[i + 1]! + own[i]!;
    }
    this.start = deg;
    this.ownStart = own;
    this.list = new Int32Array(m * 2);
    this.ownList = new Int32Array(m);
    const fill = deg.slice(0, n);
    const fillOwn = own.slice(0, n);
    pairs.forEach(([a, b], k) => {
      this.list[fill[a]!++] = k;
      this.list[fill[b]!++] = k;
      this.ownList[fillOwn[a]!++] = k;
    });
  }

  get count(): number {
    return this.a.length;
  }

  other(k: number, i: number): number {
    return this.a[k] === i ? this.b[k]! : this.a[k]!;
  }

  /** How open the lane's transfer window is at game time t (s): 0 closed … 1 best, either way. */
  window(k: number, t: number): number {
    const a = this.a[k]!;
    const b = this.b[k]!;
    const phase = this.lambda0[b]! + this.motion[b]! * t - (this.lambda0[a]! + this.motion[a]! * t);
    const f = (target: number, phi: number) => {
      let d = (phi - target) % (2 * Math.PI);
      if (d > Math.PI) d -= 2 * Math.PI;
      if (d < -Math.PI) d += 2 * Math.PI;
      return Math.exp(-(d * d) / (2 * 0.6 * 0.6));
    };
    return Math.max(f(this.phiAB[k]!, phase), f(this.phiBA[k]!, -phase));
  }
}
