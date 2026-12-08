import type { PropulsionMode } from "../sim/nav/autopilot";
import type { Porkchop, PorkchopRequest, RouteOption } from "../sim/nav/porkchop";

/** Messages between the UI and the navigation worker. */
export type NavRequest =
  | { id: number; type: "plan"; req: PorkchopRequest; mode: PropulsionMode }
  | { id: number; type: "route"; req: PorkchopRequest; departure: number; tof: number; mode: PropulsionMode };

export type NavResponse =
  | { id: number; type: "plan"; porkchop: Porkchop; routes: RouteOption[]; ms: number }
  | { id: number; type: "route"; route: RouteOption; ms: number }
  | { id: number; type: "error"; message: string };
