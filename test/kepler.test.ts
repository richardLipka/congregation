import { describe, expect, it } from "vitest";
import { AU, DAY, DEG, SUN_GM } from "../src/sim/constants";
import { orbitalPeriod, solveKepler, stateAt, type OrbitalElements } from "../src/sim/kepler";

const sample: OrbitalElements = { a: 1.7 * AU, e: 0.35, i: 12 * DEG, raan: 1.1, argp: 2.3, m0: 0.4 };

function energy(s: ReturnType<typeof stateAt>): number {
  return 0.5 * (s.vx ** 2 + s.vy ** 2 + s.vz ** 2) - SUN_GM / Math.hypot(s.x, s.y, s.z);
}

function angularMomentum(s: ReturnType<typeof stateAt>): number {
  return Math.hypot(s.y * s.vz - s.z * s.vy, s.z * s.vx - s.x * s.vz, s.x * s.vy - s.y * s.vx);
}

describe("solveKepler", () => {
  it("satisfies M = E − e sin E across eccentricities and anomalies", () => {
    for (const e of [0, 0.01, 0.1, 0.5, 0.9, 0.99]) {
      for (let M = -7; M <= 7; M += 0.37) {
        const E = solveKepler(M, e);
        const wrapped = ((M % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
        expect(Math.abs(E - e * Math.sin(E) - wrapped)).toBeLessThan(1e-12);
      }
    }
  });
});

describe("stateAt", () => {
  it("conserves vis-viva energy and angular momentum", () => {
    const expectedEnergy = -SUN_GM / (2 * sample.a);
    const expectedH = Math.sqrt(SUN_GM * sample.a * (1 - sample.e ** 2));
    for (let t = 0; t < 3e8; t += 1.7e7) {
      const s = stateAt(sample, SUN_GM, t);
      expect(energy(s) / expectedEnergy).toBeCloseTo(1, 12);
      expect(angularMomentum(s) / expectedH).toBeCloseTo(1, 12);
    }
  });

  it("returns to the same position after one period", () => {
    const T = orbitalPeriod(sample.a, SUN_GM);
    const s0 = stateAt(sample, SUN_GM, 1e6);
    const s1 = stateAt(sample, SUN_GM, 1e6 + T);
    expect(Math.hypot(s1.x - s0.x, s1.y - s0.y, s1.z - s0.z)).toBeLessThan(1); // metres
  });

  it("gives a 1 AU circular orbit a period of one sidereal year", () => {
    expect(orbitalPeriod(AU, SUN_GM) / DAY).toBeCloseTo(365.25, 0);
  });

  it("matches direct Newtonian integration (RK4) of the two-body problem", () => {
    // Integrate r'' = −μ r/|r|³ numerically and compare with the analytic solution.
    const s = stateAt(sample, SUN_GM, 0);
    let y = [s.x, s.y, s.z, s.vx, s.vy, s.vz];
    const deriv = (v: number[]): number[] => {
      const r3 = Math.hypot(v[0]!, v[1]!, v[2]!) ** 3;
      return [v[3]!, v[4]!, v[5]!, (-SUN_GM * v[0]!) / r3, (-SUN_GM * v[1]!) / r3, (-SUN_GM * v[2]!) / r3];
    };
    const dt = 3600;
    const steps = Math.round((200 * DAY) / dt);
    for (let k = 0; k < steps; k++) {
      const k1 = deriv(y);
      const k2 = deriv(y.map((v, i) => v + (dt / 2) * k1[i]!));
      const k3 = deriv(y.map((v, i) => v + (dt / 2) * k2[i]!));
      const k4 = deriv(y.map((v, i) => v + dt * k3[i]!));
      y = y.map((v, i) => v + (dt / 6) * (k1[i]! + 2 * k2[i]! + 2 * k3[i]! + k4[i]!));
    }
    const analytic = stateAt(sample, SUN_GM, steps * dt);
    const err = Math.hypot(y[0]! - analytic.x, y[1]! - analytic.y, y[2]! - analytic.z);
    expect(err).toBeLessThan(1000); // < 1 km after 200 days on a 1.7 AU orbit
  });
});
