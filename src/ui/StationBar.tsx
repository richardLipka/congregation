import type { Game } from "../game";
import { dayOfT } from "../hist/calendar";
import { autoLayout } from "../sim/ship/deck";
import { STARTER_DESIGN } from "../sim/ship/spec";
import { useTicker } from "./App";
import { ContactsPanel } from "./ContactsPanel";
import { CrewPanel } from "./CrewPanel";
import { DeckPlan } from "./DeckPlan";
import { RefitPanel } from "./RefitPanel";
import { PortPanel } from "./PortPanel";
import type { Station, UiState } from "./store";

/** Opens a ship station (closing the navigation computer and any other station), or closes it. */
export function toggleStation(game: Game, s: Station): void {
  const ui = game.store.get();
  if (ui.station === s) game.store.set({ station: null });
  else game.store.set({ station: s, navOpen: false });
}

/** Opens or closes the navigation computer (time pauses while it is open), closing any station. */
export function toggleNav(game: Game): void {
  const open = !game.store.get().navOpen;
  game.store.set(open ? { navOpen: true, paused: true, station: null } : { navOpen: false });
}

/**
 * The ship's stations, always at hand on the left edge: the helm (navigation computer), the flight plan,
 * the sunjammers on the instruments, the crew, the decks and the refit yard. One station is open at a
 * time; each has a key.
 */
export function StationBar({ game, ui, onFollow }: { game: Game; ui: UiState; onFollow: () => void }) {
  useTicker(2);
  const { ship, company } = game;
  const today = Math.floor(dayOfT(game.clock.t));
  const asking = company.hands.filter((h) => h.quest?.state === "open").length;
  const overdue = company.hands.some(
    (h) => h.quest?.state === "open" && h.quest.due >= 0 && today > h.quest.due,
  );
  const docked = ship.dockedAt !== null;
  const btn = (
    key: string,
    icon: string,
    label: string,
    active: boolean,
    onClick: () => void,
    testid: string,
    title: string,
    badge?: string | number,
    badgeClass = "",
    disabled = false,
  ) => (
    <button
      key={testid}
      className={`station${active ? " active" : ""}`}
      onClick={onClick}
      data-testid={testid}
      title={`${title} (${key})`}
      disabled={disabled}
    >
      <span className="icon">{icon}</span>
      <span className="label">{label}</span>
      {badge !== undefined && <span className={`badge ${badgeClass}`}>{badge}</span>}
    </button>
  );
  return (
    <nav className="station-bar panel" aria-label="Ship stations" data-testid="station-bar">
      {btn(
        "N",
        "⊚",
        "Helm",
        ui.navOpen,
        () => toggleNav(game),
        "open-helm",
        "Navigation computer: plan a transfer or an intercept",
        ship.autopilot ? "●" : undefined,
        "on",
      )}
      {btn(
        "P",
        "✎",
        "Plan",
        ui.planOpen,
        () => game.store.set({ planOpen: !ui.planOpen }),
        "open-plan",
        "The flight plan: burns and sail segments, and the autopilot",
      )}
      {btn(
        "S",
        "◎",
        "Ships",
        ui.station === "contacts",
        () => toggleStation(game, "contacts"),
        "open-contacts",
        "Other sunjammers on the instruments or reported in port; choose one to intercept",
        game.contacts.map.size,
      )}
      {btn(
        "C",
        "☺",
        "Crew",
        ui.station === "crew",
        () => toggleStation(game, "crew"),
        "open-crew",
        "The hands, their lives and wishes, morale, the stores and the purse; hiring in port; the augur and the news",
        asking ? `✦${asking}` : company.hands.length,
        overdue ? "bad" : asking ? "warn" : "",
      )}
      {btn(
        "A",
        "⚓",
        "Port",
        ui.station === "port",
        () => toggleStation(game, "port"),
        "open-port",
        docked
          ? "The people of the port: officials, brokers, priests, talkers; what they know, and their errands"
          : "Meet a port's people when docked",
        game.port.errands.filter((e) => e.state !== "done").length || undefined,
        game.port.errands.some((e) => e.state === "late") ? "bad" : "",
        !docked,
      )}
      {btn(
        "D",
        "▦",
        "Decks",
        ui.station === "decks",
        () => toggleStation(game, "decks"),
        "open-ship-plan",
        "The ship's decks, rooms and what is on its hull",
      )}
      {btn(
        "Y",
        "⚙",
        "Refit",
        ui.station === "refit",
        () => toggleStation(game, "refit"),
        "open-refit",
        docked ? "Change the sail, drive, tanks and hull" : "Refit in port",
        undefined,
        "",
        !docked,
      )}
      {btn("G", "⌖", "Follow", ui.followShip, onFollow, "follow-ship", "Follow the ship")}
    </nav>
  );
}

/** The open station's panel. */
export function StationPanel({ game, ui }: { game: Game; ui: UiState }) {
  const { ship } = game;
  const close = () => game.store.set({ station: null });
  if (ui.station === "crew")
    return <CrewPanel game={game} onClose={close} onFocus={(h) => game.store.set({ selected: h })} />;
  if (ui.station === "contacts")
    return <ContactsPanel game={game} onClose={close} onNav={() => toggleNav(game)} />;
  if (ui.station === "refit" && ship.dockedAt !== null)
    return (
      <div className="panel station-panel refit-station" data-testid="refit-station">
        <RefitPanel game={game} onClose={close} />
      </div>
    );
  if (ui.station === "port" && ship.dockedAt !== null) return <PortPanel game={game} onClose={close} />;
  if (ui.station === "decks") {
    const design = ship.spec.design ?? STARTER_DESIGN;
    return (
      <DeckPlan
        title={ship.spec.name}
        fittings={design.fittings ?? {}}
        layout={design.deck ?? autoLayout(design.fittings ?? {})}
        onClose={close}
      />
    );
  }
  return null;
}
