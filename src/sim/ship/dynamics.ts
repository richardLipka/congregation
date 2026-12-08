import { SUN_GM } from "../constants";
import type { Control, IonDirection, SailCommand } from "./plan";
import { exhaustVelocity, solarPressure, type ShipSpec } from "./spec";
import { rtnFrame, unit, type Vec3 } from "./vec";

/** Unit vector of an ion thrust direction for the current state. */
export function ionDirectionVector(dir: IonDirection, r: Vec3, v: Vec3): Vec3 {
  const { R, T, N } = rtnFrame(r, v);
  switch (dir.kind) {
    case "prograde":
      return unit(v);
    case "retrograde": {
      const u = unit(v);
      return [-u[0], -u[1], -u[2]];
    }
    case "radialOut":
      return R;
    case "radialIn":
      return [-R[0], -R[1], -R[2]];
    case "normal":
      return N;
    case "antinormal":
      return [-N[0], -N[1], -N[2]];
    case "rtn": {
      const ce = Math.cos(dir.elevation);
      const ca = Math.cos(dir.azimuth);
      const sa = Math.sin(dir.azimuth);
      const se = Math.sin(dir.elevation);
      return [
        ce * (ca * T[0] + sa * R[0]) + se * N[0],
        ce * (ca * T[1] + sa * R[1]) + se * N[1],
        ce * (ca * T[2] + sa * R[2]) + se * N[2],
      ];
    }
  }
}

/**
 * Ideal flat-sail force (N): F = 2·η·P(r)·A·cos²α · n̂, with the sail normal
 * n̂ = cos α·R̂ + sin α·(cos δ·T̂ + sin δ·N̂). The force always points away from the sun.
 */
export function sailForce(spec: ShipSpec, cmd: SailCommand, r: Vec3, v: Vec3): Vec3 {
  const { R, T, N } = rtnFrame(r, v);
  const cone = Math.min(Math.max(cmd.cone, 0), Math.PI / 2);
  const ca = Math.cos(cone);
  const sa = Math.sin(cone);
  const cd = Math.cos(cmd.clock);
  const sd = Math.sin(cmd.clock);
  const n: Vec3 = [
    ca * R[0] + sa * (cd * T[0] + sd * N[0]),
    ca * R[1] + sa * (cd * T[1] + sd * N[1]),
    ca * R[2] + sa * (cd * T[2] + sd * N[2]),
  ];
  const rn = Math.hypot(r[0], r[1], r[2]);
  const f = 2 * spec.sail.efficiency * solarPressure(rn) * spec.sail.area * ca * ca;
  return [f * n[0], f * n[1], f * n[2]];
}

/**
 * Equations of motion for state y = [x, y, z, vx, vy, vz, m]:
 *   r̈ = −μ☉ r/|r|³ + (F_ion + F_sail)/m,   ṁ = −throttle·F_max/vₑ
 * The control is constant over the call; the caller splits arcs at plan boundaries and at propellant depletion.
 */
export function shipDerivative(spec: ShipSpec, control: Control) {
  const ve = exhaustVelocity(spec.ion);
  return (_t: number, y: readonly number[]): number[] => {
    const r: Vec3 = [y[0]!, y[1]!, y[2]!];
    const v: Vec3 = [y[3]!, y[4]!, y[5]!];
    const m = y[6]!;
    const rn = Math.hypot(r[0], r[1], r[2]);
    const g = -SUN_GM / (rn * rn * rn);
    let ax = g * r[0];
    let ay = g * r[1];
    let az = g * r[2];
    let mdot = 0;
    if (control.ion) {
      const F = spec.ion.thrust * control.ion.throttle;
      const d = ionDirectionVector(control.ion.direction, r, v);
      ax += (F * d[0]) / m;
      ay += (F * d[1]) / m;
      az += (F * d[2]) / m;
      mdot = -F / ve;
    }
    if (control.sail) {
      const f = sailForce(spec, control.sail, r, v);
      ax += f[0] / m;
      ay += f[1] / m;
      az += f[2] / m;
    }
    return [v[0], v[1], v[2], ax, ay, az, mdot];
  };
}
