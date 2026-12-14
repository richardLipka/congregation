import type { Game } from "../game";
import { formatSimTime } from "../sim/time";
import { dayOfT } from "../hist/calendar";
import { closeReplay, useTicker } from "./App";
import { WARP_LABELS, type UiState } from "./store";

export function TopBar({ game, ui, onOverview }: { game: Game; ui: UiState; onOverview: () => void }) {
  useTicker(10);
  const { store } = game;
  return (
    <div className="topbar panel">
      <div className="brand">CONGREGATION</div>
      <div className="clock" data-testid="clock">
        {formatSimTime(game.clock.t)}
      </div>
      {!ui.paused && game.live?.status === "ready" && dayOfT(game.clock.t) > game.live.day + 1 && (
        <span className="sub" title="The clock waits for the world to catch up" data-testid="clock-waiting">
          ⧗
        </span>
      )}
      <button
        className={ui.paused ? "active" : ""}
        onClick={() => store.set({ paused: !ui.paused })}
        title="Pause (Space)"
        data-testid="pause"
      >
        {ui.paused ? "▶ Resume" : "❚❚ Pause"}
      </button>
      <div className="warp">
        {WARP_LABELS.map((label, i) => (
          <button
            key={label}
            className={i === ui.warpIndex ? "active" : ""}
            onClick={() => store.set({ warpIndex: i, paused: false })}
          >
            {label}
          </button>
        ))}
      </div>
      <button
        className={ui.chronicleOpen ? "active" : ""}
        onClick={() => store.set({ chronicleOpen: !ui.chronicleOpen })}
        title="Polities, wars and history (H)"
        data-testid="open-chronicle"
        disabled={!game.live?.state}
      >
        ☰ Chronicle
      </button>
      <button
        className={ui.bookOpen ? "active" : ""}
        onClick={() => store.set({ bookOpen: !ui.bookOpen })}
        title="Dynasties and charts of the Occupation, up to today (B)"
        data-testid="open-book"
      >
        📜 Book
      </button>
      <button
        className={ui.replayOpen ? "active" : ""}
        onClick={() => (ui.replayOpen ? closeReplay(game) : store.set({ replayOpen: true, paused: true }))}
        title="Replay the recorded history of the Occupation (R)"
        data-testid="open-replay"
      >
        ⏳ Replay
      </button>
      <button onClick={onOverview} title="Whole system (Home)">
        ◎ Overview
      </button>
      <div className="fps">{ui.fps} fps</div>
    </div>
  );
}
