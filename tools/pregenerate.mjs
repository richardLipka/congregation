// Pregenerates the history of a world (society after six centuries plus the merchant fleet) and
// writes it to public/worlds/w{seed}-{count}.json, which the game loads at startup.
//
//   npm run pregen                     # the default world (seed 13, 10 000 habitats)
//   npm run pregen -- 7 5000 13 10000  # pairs of seed and habitat count
//
// The simulation code is TypeScript; Vite's SSR loader runs it under Node without a build step.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2).map(Number);
const pairs = [];
for (let k = 0; k + 1 < args.length; k += 2) pairs.push([args[k], args[k + 1]]);
if (pairs.length === 0) pairs.push([13, 10000]);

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
  const { generateHistory, historyPath } = await server.ssrLoadModule("/src/sim/society/history.ts");
  for (const [seed, count] of pairs) {
    const t0 = Date.now();
    const world = generateWorld({ seed, habitatCount: count });
    const eph = new Ephemeris(
      world.habitats.map((h) => h.elements),
      SUN_GM,
    );
    const history = generateHistory(world, eph);
    const file = resolve(root, "public", historyPath(seed, count));
    mkdirSync(dirname(file), { recursive: true });
    const json = JSON.stringify(history);
    writeFileSync(file, json);
    const living = history.society.polities.filter((p) => p.extinct === null).length;
    console.log(
      `seed ${seed}, ${count} habitats: ${living} living polities, ${history.society.wars.length} wars, ` +
        `${history.fleet.ships.length} ships → ${file} (${(json.length / 1e6).toFixed(1)} MB, ` +
        `${((Date.now() - t0) / 1000).toFixed(1)} s)`,
    );
  }
} finally {
  await server.close();
}
