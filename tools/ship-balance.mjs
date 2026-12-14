// Prints the ratings of every ready-made design side by side (docs/ship-systems-design.md §11):
// npm run ship-balance
import { createServer } from "vite";

const server = await createServer({ server: { middlewareMode: true }, appType: "custom", logLevel: "error" });
try {
  const { SHIP_PRESETS } = await server.ssrLoadModule("/src/sim/ship/spec.ts");
  const { rate, sailMonth } = await server.ssrLoadModule("/src/sim/ship/ratings.ts");
  const rows = [
    ["dry t", (r) => r.mass.dry / 1e3],
    ["  plating t", (r) => r.mass.hull / 1e3],
    ["  frame t", (r) => r.mass.frame / 1e3],
    ["  fittings t", (r) => r.mass.fittings / 1e3],
    ["full t", (r) => r.full / 1e3],
    ["sail a_c mm/s²", (r) => r.flight.sail * 1e3],
    ["  laden", (r) => r.flight.sailLaden * 1e3],
    ["sail Δv/month km/s", (r) => sailMonth(r.flight.sail) / 1e3],
    ["ion mm/s²", (r) => r.flight.ion * 1e3],
    ["ion Δv km/s", (r) => r.flight.deltaV / 1e3],
    ["crew", (r) => r.crew.total],
    ["berths", (r) => r.crew.berths],
    ["stores days", (r) => r.life.days],
    ["fresh food %", (r) => r.life.fresh * 100],
    ["comfort %", (r) => r.comfort.comfort * 100],
    ["m³ per head", (r) => r.comfort.volume],
    ["cargo m³", (r) => r.cargo.volume],
    ["plant MW", (r) => r.power.plant / 1e6],
    ["shed MW", (r) => r.heat.shed / 1e6],
    ["cruise margin MW", (r) => r.heat.cruiseMargin / 1e6],
    ["combat margin MW", (r) => r.heat.combatMargin / 1e6],
    ["guns", (r) => r.guns.guns],
    ["shots/min", (r) => r.guns.sustained],
    ["  of cadence", (r) => r.guns.cadence],
    ["fire MJ/min", (r) => r.guns.weight / 1e6],
    ["burst s", (r) => r.guns.burst],
    ["fittings kq", (r) => r.cost / 1e3],
  ];
  const rated = SHIP_PRESETS.map((p) => rate(p.design));
  const w = 14;
  const fmt = (v) => (v === Infinity ? "∞" : Math.abs(v) >= 100 ? v.toFixed(0) : v.toFixed(2));
  console.log("".padEnd(20) + SHIP_PRESETS.map((p) => p.label.slice(0, w - 1).padStart(w)).join(""));
  for (const [label, f] of rows)
    console.log(label.padEnd(20) + rated.map((r) => fmt(f(r)).padStart(w)).join(""));
  console.log("limits:".padEnd(20) + rated.map((r) => r.guns.limit.padStart(w)).join(""));
  rated.forEach((r, k) => r.faults.length && console.log(`${SHIP_PRESETS[k].label}: ${r.faults.join("; ")}`));
  const needs = rated.map((r) =>
    Object.entries(r.crew.needed)
      .filter(([, n]) => n > 0)
      .map(([k, n]) => `${k} ${n}`)
      .join(", "),
  );
  needs.forEach((n, k) => console.log(`${SHIP_PRESETS[k].label}: ${n}`));
} finally {
  await server.close();
}
