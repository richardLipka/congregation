import { createRoot } from "react-dom/client";
import { App } from "./ui/App";
import { createGame } from "./game";
import "./ui/styles.css";

const params = new URLSearchParams(window.location.search);
const game = createGame({
  seed: Number(params.get("seed") ?? 13),
  habitatCount: Math.min(Math.max(Number(params.get("count") ?? 10000), 10), 50_000),
});

createRoot(document.getElementById("app")!).render(<App game={game} />);
