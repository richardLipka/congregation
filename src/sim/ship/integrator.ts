/**
 * Dormand–Prince 5(4) adaptive Runge–Kutta integrator (the classic "ode45").
 * Generic over a fixed-length state array; the derivative function must be pure.
 */
export type Derivative = (t: number, y: readonly number[]) => number[];

export interface IntegratorOptions {
  /** Relative tolerance. */
  rtol: number;
  /** Absolute tolerance per component. */
  atol: readonly number[];
  /** Initial step guess (s). */
  h0: number;
  /** Maximum step (s). */
  hMax: number;
  /** Called after every accepted step. */
  onStep?: (t: number, y: readonly number[]) => void;
}

const A = [
  [],
  [1 / 5],
  [3 / 40, 9 / 40],
  [44 / 45, -56 / 15, 32 / 9],
  [19372 / 6561, -25360 / 2187, 64448 / 6561, -212 / 729],
  [9017 / 3168, -355 / 33, 46732 / 5247, 49 / 176, -5103 / 18656],
  [35 / 384, 0, 500 / 1113, 125 / 192, -2187 / 6784, 11 / 84],
];
const Cn = [0, 1 / 5, 3 / 10, 4 / 5, 8 / 9, 1, 1];
const B5 = [35 / 384, 0, 500 / 1113, 125 / 192, -2187 / 6784, 11 / 84, 0];
const B4 = [5179 / 57600, 0, 7571 / 16695, 393 / 640, -92097 / 339200, 187 / 2100, 1 / 40];

export interface IntegrationResult {
  y: number[];
  steps: number;
  /** Last accepted step size, useful as the next h0. */
  h: number;
}

export function integrate(
  f: Derivative,
  t0: number,
  y0: readonly number[],
  t1: number,
  opts: IntegratorOptions,
): IntegrationResult {
  const n = y0.length;
  let t = t0;
  let y = [...y0];
  let h = Math.min(opts.h0, opts.hMax, t1 - t0);
  let steps = 0;
  if (t1 <= t0) return { y, steps, h: opts.h0 };

  const k: number[][] = new Array(7);
  while (t < t1) {
    if (t + h > t1) h = t1 - t;
    // Stages.
    k[0] = f(t, y);
    for (let s = 1; s < 7; s++) {
      const ys = new Array<number>(n);
      for (let i = 0; i < n; i++) {
        let acc = y[i]!;
        for (let j = 0; j < s; j++) acc += h * A[s]![j]! * k[j]![i]!;
        ys[i] = acc;
      }
      k[s] = f(t + Cn[s]! * h, ys);
    }
    const y5 = new Array<number>(n);
    let err = 0;
    for (let i = 0; i < n; i++) {
      let s5 = y[i]!;
      let s4 = y[i]!;
      for (let s = 0; s < 7; s++) {
        s5 += h * B5[s]! * k[s]![i]!;
        s4 += h * B4[s]! * k[s]![i]!;
      }
      y5[i] = s5;
      const sc = opts.atol[i]! + opts.rtol * Math.max(Math.abs(y[i]!), Math.abs(s5));
      err = Math.max(err, Math.abs(s5 - s4) / sc);
    }
    if (err <= 1 || h < 1e-6) {
      t += h;
      y = y5;
      steps++;
      opts.onStep?.(t, y);
    }
    const factor = err === 0 ? 5 : Math.min(5, Math.max(0.2, 0.9 * Math.pow(err, -0.2)));
    h = Math.min(h * factor, opts.hMax);
    if (steps > 2_000_000) throw new Error("integrate: step limit exceeded");
  }
  return { y, steps, h };
}
