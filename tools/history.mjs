// Runs the history engine (docs/history-engine-design.md) offline and writes the recorded history to
// public/history/w{seed}-{count}/ (index.json + history.bin.gz), which the game's replay mode loads.
//
//   npm run history                                # default world: seed 13, 10 000 habitats, 800 years
//   npm run history -- --seed 7 --count 3000 --years 200
//   npm run history -- --strict 1                  # fail (exit 1) on an unhealthy history or over budget
//
// CI runs it (strict) whenever the engine changes and caches the output; it is not kept in git.
//
// The engine is TypeScript; Vite's SSR loader runs it under Node without a build step.
import { mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";

const fmtN = (n) =>
  n >= 1e6 ? `${(n / 1e6).toFixed(1)} M` : n >= 1e3 ? `${(n / 1e3).toFixed(0)} k` : `${n}`;
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const opt = { seed: 13, count: 10000, years: undefined, every: 25, strict: 0 };
// Deploy budget (history-engine-design.md §1): GitHub Pages takes 1 GB a site and 100 MB a file.
const BUDGET = { total: 500e6, file: 100e6 };
const argv = process.argv.slice(2);
for (let k = 0; k < argv.length; k += 2) {
  const key = argv[k].replace(/^--/, "");
  if (!(key in opt)) throw new Error(`unknown option ${argv[k]}`);
  opt[key] = Number(argv[k + 1]);
}

const server = await createServer({
  root,
  configFile: false,
  logLevel: "error",
  appType: "custom",
  server: { middlewareMode: true, hmr: false },
});
try {
  const { generateWorld } = await server.ssrLoadModule("/src/sim/generator.ts");
  const { Ephemeris } = await server.ssrLoadModule("/src/sim/ephemeris.ts");
  const { SUN_GM } = await server.ssrLoadModule("/src/sim/constants.ts");
  const { HistoryEngine } = await server.ssrLoadModule("/src/hist/engine.ts");
  const { historyDir, unpackArrays } = await server.ssrLoadModule("/src/hist/record.ts");
  const { healthChecks, healthReport } = await server.ssrLoadModule("/src/hist/report.ts");
  const { keyframeName, keyframeYears, writeKeyframe } = await server.ssrLoadModule("/src/hist/keyframe.ts");

  const world = generateWorld({ seed: opt.seed, habitatCount: opt.count });
  const eph = new Ephemeris(
    world.habitats.map((h) => h.elements),
    SUN_GM,
  );
  const engine = new HistoryEngine(world, eph, opt.years ? { years: opt.years } : {});
  const t0 = Date.now();
  const dir = resolve(root, "public", historyDir(opt.seed, opt.count));
  mkdirSync(dir, { recursive: true });
  // Old keyframes belong to the old history.
  for (const f of readdirSync(dir)) if (/^key-\d+\.bin\.gz$/.test(f)) rmSync(resolve(dir, f));
  const keys = new Set(keyframeYears(engine.config.years));
  let keyBytes = 0;
  engine.run(engine.days, (year) => {
    if (keys.has(year)) {
      const gz = gzipSync(writeKeyframe(engine), { level: 6 });
      writeFileSync(resolve(dir, keyframeName(year)), gz);
      keyBytes += gz.length;
    }
    if (year % opt.every === 0) {
      const s = engine.stats[engine.stats.length - 1];
      const sec = (Date.now() - t0) / 1000;
      console.log(
        `year ${String(year).padStart(3)} · ${s.settled} held (${s.everSettled} ever) · ${s.polities} polities · ` +
          `pop ${(s.population / 1e6).toFixed(1)} M · trade ${s.trade.toExponential(1)} · ${s.convoys} convoys · ` +
          `${s.abandoned} abandoned · ${s.people} people · ${s.successions} succ · ${s.coups} coups · ` +
          `${s.wars} wars · ${s.battles} battles · ${s.conquests} taken · ` +
          `${s.hauls} hauls · ${s.sick} sick · ${s.mapped} mapped · ${fmtN(s.plagueDeaths)} plague dead · ` +
          `${engine.faiths.list.length} faiths · ${engine.guilds.living().length} guilds · ` +
          `${engine.outlaws.living().length} bands · ${engine.scholars.academies.filter((a) => a.ended < 0).length} academies · ` +
          `${engine.scholars.ais.filter((a) => a.state === 1).length} minds awake · ` +
          `${s.inFlight} ships in flight · ${(engine.day / Math.max(sec, 1e-3)).toFixed(0)} days/s · ` +
          `plans ${engine.counters.plans} (${(engine.counters.planMs / 1000).toFixed(0)} s)`,
      );
    }
  });
  const { index, bytes } = engine.output();
  const json = JSON.stringify(index);
  writeFileSync(resolve(dir, "index.json"), json);
  const gz = gzipSync(bytes, { level: 9 });
  writeFileSync(resolve(dir, "history.bin.gz"), gz);
  rmSync(resolve(dir, "history.bin"), { force: true });
  const arrays = unpackArrays(index.sections, bytes.slice().buffer);
  console.log(healthReport(index, arrays));
  const unhealthy = healthChecks(index, arrays).filter((c) => c.value < c.band[0] || c.value > c.band[1]);
  console.log("colony attempts", JSON.stringify(engine.counters));
  console.log(
    `→ ${dir}: index ${(json.length / 1e6).toFixed(2)} MB, history.bin ${(bytes.length / 1e6).toFixed(2)} MB ` +
      `(${(gz.length / 1e6).toFixed(2)} MB gzipped), ` +
      `keyframes ${(keyBytes / 1e6).toFixed(2)} MB gzipped, ${index.run.seconds.toFixed(0)} s`,
  );
  // The deploy budget: what the site serves from this history.
  const files = readdirSync(dir).map((f) => ({ f, size: statSync(resolve(dir, f)).size }));
  const total = files.reduce((a, x) => a + x.size, 0);
  const big = files.filter((x) => x.size > BUDGET.file);
  console.log(
    `deployed: ${(total / 1e6).toFixed(0)} MB in ${files.length} files (budget ${BUDGET.total / 1e6} MB, ` +
      `${BUDGET.file / 1e6} MB a file); largest ${files.sort((a, b) => b.size - a.size)[0].f}`,
  );
  if (opt.strict && (unhealthy.length || total > BUDGET.total || big.length)) {
    console.error(
      `history not accepted: ${unhealthy.length} unhealthy checks${unhealthy.length ? ` (${unhealthy.map((c) => c.name).join(", ")})` : ""}` +
        `${total > BUDGET.total ? ", over the deploy budget" : ""}${big.length ? `, files over ${BUDGET.file / 1e6} MB` : ""}`,
    );
    process.exitCode = 1;
  }
} finally {
  await server.close();
}
