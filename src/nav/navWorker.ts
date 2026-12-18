/// <reference lib="webworker" />
import { SUN_GM } from "../sim/constants";
import { simulateAutopilot } from "../sim/nav/autopilot";
import { bodyState } from "../sim/nav/bodies";
import { solveLambert } from "../sim/nav/lambert";
import { computePorkchop, departureState, suggestRoutes } from "../sim/nav/porkchop";
import { computeReach } from "../sim/nav/reach";
import { cross, norm, sub, unit } from "../sim/ship/vec";
import type { NavRequest, NavResponse } from "./protocol";

/** Navigation computer worker: porkchop grids and closed-loop autopilot simulations off the UI thread. */
self.onmessage = (e: MessageEvent<NavRequest>) => {
  const msg = e.data;
  const t0 = performance.now();
  try {
    if (msg.type === "reach") {
      const reach = computeReach(msg.req);
      post({ id: msg.id, type: "reach", reach, ms: performance.now() - t0 });
    } else if (msg.type === "plan") {
      const porkchop = computePorkchop(msg.req);
      const routes = suggestRoutes(porkchop, msg.mode);
      post({ id: msg.id, type: "plan", porkchop, routes, ms: performance.now() - t0 });
    } else {
      const start = departureState(msg.req, msg.departure);
      const tgt = bodyState(msg.req.target, msg.departure + msg.tof);
      const lam = solveLambert(start.r, tgt.r, msg.tof, SUN_GM, unit(cross(start.r, start.v)));
      const brake = msg.req.goal === "flyby" ? 0 : 1;
      const impulsiveDv = lam ? norm(sub(lam.v1, start.v)) + brake * norm(sub(tgt.v, lam.v2)) : NaN;
      const result = simulateAutopilot({
        spec: msg.req.spec,
        start,
        target: msg.req.target,
        arrival: msg.departure + msg.tof,
        mode: msg.mode,
        goal: msg.req.goal,
      });
      post({
        id: msg.id,
        type: "route",
        route: {
          label: "Selected",
          departure: msg.departure,
          tof: msg.tof,
          impulsiveDv,
          mode: msg.mode,
          result,
        },
        ms: performance.now() - t0,
      });
    }
  } catch (err) {
    post({ id: msg.id, type: "error", message: err instanceof Error ? err.message : String(err) });
  }
};

function post(r: NavResponse) {
  (self as unknown as Worker).postMessage(r);
}
