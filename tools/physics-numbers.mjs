const G = 6.674e-11,
  c = 2.998e8,
  hb = 1.0546e-34,
  kB = 1.381e-23,
  g0 = 9.80665,
  AU = 1.495978707e11,
  GMs = 1.32712440018e20;
const f = (x, d = 3) => x.toExponential(d);
console.log("== Black hole spheres ==");
for (const R of [250, 500, 1000, 2000, 5000, 10000, 20000, 50000])
  for (const gg of [0.5, 1]) {
    const g = gg * g0,
      M = (g * R * R) / G,
      rs = (2 * G * M) / c ** 2,
      T = (hb * c ** 3) / (8 * Math.PI * G * M * kB),
      P = (hb * c ** 6) / (15360 * Math.PI * G * G * M * M);
    const life = (5120 * Math.PI * G * G * M ** 3) / (hb * c ** 4) / 3.156e7,
      vesc = Math.sqrt(2 * g * R),
      vorb = Math.sqrt(g * R),
      tid = ((2 * g) / R) * 2;
    const g100 = (g * (R / (R + 100)) ** 2) / g0,
      sigma = (2500 * g * R) / 2 / 1e6;
    console.log(
      `R=${R}m g=${gg} M=${f(M)}kg rs=${f(rs)}m T=${f(T, 2)}K P=${f(P, 2)}W life=${f(life, 1)}yr vesc=${vesc.toFixed(0)} vorb=${vorb.toFixed(0)} tidal2m=${tid.toFixed(4)} g@100m=${g100.toFixed(3)} shellStress(rock)=${sigma.toFixed(1)}MPa`,
    );
  }
console.log("== Cylinders ==");
for (const r of [100, 250, 500, 1000, 2000, 4000, 10000]) {
  const w = Math.sqrt(g0 / r);
  console.log(
    `r=${r} period=${((2 * Math.PI) / w).toFixed(1)}s rpm=${((w * 60) / 2 / Math.PI).toFixed(2)} rim=${(w * r).toFixed(0)}m/s hoopSelf(steel)=${((7900 * (w * r) ** 2) / 1e6).toFixed(0)}MPa`,
  );
}
console.log("== Orbits ==");
for (const a of [0.3, 0.5, 1, 2, 3, 3.6]) {
  const T = Math.sqrt(a ** 3),
    v = Math.sqrt(GMs / (a * AU));
  const S = 1361 / a / a;
  console.log(
    `a=${a}AU T=${T.toFixed(2)}yr v=${(v / 1e3).toFixed(1)}km/s flux=${S.toFixed(0)}W/m2 sailP=${f((2 * S) / c, 2)}N/m2 gSun=${f(GMs / (a * AU) ** 2, 2)}`,
  );
}
console.log("1 light hour =", f(c * 3600), "m =", ((c * 3600) / AU).toFixed(3), "AU");
// Hohmann 1->3 AU
const r1 = AU,
  r2 = 3 * AU,
  v1 = Math.sqrt(GMs / r1),
  v2 = Math.sqrt(GMs / r2),
  at = (r1 + r2) / 2;
const vp = Math.sqrt(GMs * (2 / r1 - 1 / at)),
  va = Math.sqrt(GMs * (2 / r2 - 1 / at));
console.log(
  "Hohmann 1->3AU dv",
  ((vp - v1 + v2 - va) / 1e3).toFixed(2),
  "km/s t=",
  ((Math.PI * Math.sqrt(at ** 3 / GMs)) / 86400).toFixed(0),
  "d",
);
for (const a of [1e-4, 1e-3, 5e-3, 1e-2])
  console.log(
    `brachistochrone 1AU @${a}: ${((2 * Math.sqrt(AU / a)) / 86400).toFixed(0)} d vmax ${(Math.sqrt(AU * a) / 1e3).toFixed(1)} km/s; sail total areal density needed ${(((2 * 4.56e-6) / a) * 1e3).toFixed(2)} g/m2`,
  );
for (const [F, isp, eta] of [
  [1, 3000, 0.65],
  [100, 3000, 0.7],
  [5000, 3000, 0.7],
  [5000, 10000, 0.7],
]) {
  const ve = isp * g0;
  console.log(
    `ion F=${F}N Isp=${isp}: P=${((F * ve) / 2 / eta / 1e6).toFixed(3)}MW mdot=${((F / ve) * 86400).toFixed(2)}kg/day`,
  );
}
// mutual perturbation
console.log("pert accel 1e20kg @1e9m:", f((G * 1e20) / 1e18), "vs sun@1AU", f(GMs / AU / AU));
// Hill radius of 1.5e17 kg at 1AU
console.log(
  "Hill 1.5e17kg@1AU",
  f(AU * Math.cbrt(1.5e17 / (3 * 1.989e30))),
  "m ; 1e20:",
  f(AU * Math.cbrt(1e20 / (3 * 1.989e30))),
);
