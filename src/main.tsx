import { createRoot } from "react-dom/client";
import { App } from "./ui/App";
import { createGame, type GameStart } from "./game";
import { StartScreen } from "./ui/StartScreen";
import type { Ephemeris } from "./sim/ephemeris";
import type { World } from "./sim/generator";
import "./ui/styles.css";

const params = new URLSearchParams(window.location.search);
const config = {
  seed: Number(params.get("seed") ?? 13),
  habitatCount: Math.min(Math.max(Number(params.get("count") ?? 10000), 10), 50_000),
};
const root = createRoot(document.getElementById("app")!);
const play = (start?: GameStart, made?: { world: World; eph: Ephemeris }) =>
  root.render(<App game={createGame(config, start, made)} />);

// ?year=Y (and optionally &home=H) begins at once; otherwise the start screen asks.
if (params.has("year"))
  play({ year: Number(params.get("year")), home: params.has("home") ? Number(params.get("home")) : -1 });
else root.render(<StartScreen seed={config.seed} count={config.habitatCount} onStart={play} />);
