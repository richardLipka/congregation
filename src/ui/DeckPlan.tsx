import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  DECK_H,
  DECK_W,
  MAX_DECKS,
  autoLayout,
  checkLayout,
  doors,
  exterior,
  fits,
  occupancy,
  size,
  tileId,
  type DeckLayout,
  type PlacedRoom,
} from "../sim/ship/deck";
import { FITTING, FITTINGS, FRAME_PER_TILE, type FittingGroup, type Fittings } from "../sim/ship/parts";

const T = 18; // px per tile in the drawing's own units

const VITAL_LABEL = ["Expendable", "Useful", "Important", "Vital"];

/** Enclosed space of one deck: inside the hull but neither room nor hall (frame and service space). */
function voidPath(occ: Map<number, number>, outside: Set<number>, deck: number): string {
  const parts: string[] = [];
  for (let y = 0; y < DECK_H; y++)
    for (let x = 0; x < DECK_W; x++) {
      const t = tileId(deck, x, y);
      if (!occ.has(t) && !outside.has(t)) parts.push(`M${x * T},${y * T}h${T}v${T}h-${T}z`);
    }
  return parts.join("");
}

/** The hull of one deck: every edge between a used tile and open space (or the deck's edge). */
function hullPath(occ: Map<number, number>, outside: Set<number>, deck: number): string {
  const parts: string[] = [];
  const open = (x: number, y: number) =>
    x < 0 || y < 0 || x >= DECK_W || y >= DECK_H || outside.has(tileId(deck, x, y));
  for (const t of occ.keys()) {
    if (Math.floor(t / (DECK_W * DECK_H)) !== deck) continue;
    const x = t % DECK_W;
    const y = Math.floor(t / DECK_W) % DECK_H;
    if (open(x, y - 1)) parts.push(`M${x * T},${y * T}h${T}`);
    if (open(x, y + 1)) parts.push(`M${x * T},${(y + 1) * T}h${T}`);
    if (open(x - 1, y)) parts.push(`M${x * T},${y * T}v${T}`);
    if (open(x + 1, y)) parts.push(`M${(x + 1) * T},${y * T}v${T}`);
  }
  return parts.join("");
}

const GROUP_FILL: Record<FittingGroup, string> = {
  quarters: "#2f5785",
  life: "#2f7356",
  holds: "#6e5730",
  power: "#83452f",
  guns: "#73303f",
  specialists: "#573f85",
};

type Tool = "move" | "corridor" | "shaft";

interface Drag {
  /** Room index being moved, or -1 for a room being placed from the unplaced list. */
  index: number;
  key: string;
  rot: boolean;
  /** Grab offset inside the room (tiles). */
  ox: number;
  oy: number;
  x: number;
  y: number;
  moved: boolean;
}

/**
 * The deck plan, the top-down view of the ship: rooms on a 1 m grid, deck by deck, with their walls,
 * doors, corridors and shafts. In the refit yard it is an editor (drag rooms, paint corridors, add
 * shafts and decks); elsewhere it only shows the ship.
 */
export function DeckPlan({
  fittings,
  layout,
  onChange,
  onClose,
  title,
}: {
  fittings: Fittings;
  layout: DeckLayout;
  /** Absent: read-only. */
  onChange?: (l: DeckLayout) => void;
  onClose: () => void;
  title: string;
}) {
  const edit = !!onChange;
  const [deck, setDeck] = useState(0);
  const [tool, setTool] = useState<Tool>("move");
  const [sel, setSel] = useState<number | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const paint = useRef<"add" | "remove" | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  const occ = useMemo(() => occupancy(layout), [layout]);
  const check = useMemo(() => checkLayout(layout, fittings), [layout, fittings]);
  const ds = useMemo(() => doors(layout, occ), [layout, occ]);
  const cut = new Set(check.cutOff);
  const ex = check.exposure;
  const onHull = new Set(ex.vitalOnHull);
  const outside = useMemo(() => exterior(layout, occ), [layout, occ]);
  const d = Math.min(deck, layout.decks - 1);
  const set = (l: DeckLayout) => onChange?.(l);

  const tileAt = (e: { clientX: number; clientY: number }): [number, number] => {
    const r = svg.current!.getBoundingClientRect();
    const x = Math.floor(((e.clientX - r.left) / r.width) * DECK_W);
    const y = Math.floor(((e.clientY - r.top) / r.height) * DECK_H);
    return [x, y];
  };

  const rotate = (k: number) => {
    const r = layout.rooms[k]!;
    const next = { ...r, rot: !r.rot };
    if (fits(layout, next, k, occ))
      set({ ...layout, rooms: layout.rooms.map((q, j) => (j === k ? next : q)) });
  };
  const stow = (k: number) => {
    set({ ...layout, rooms: layout.rooms.filter((_, j) => j !== k) });
    setSel(null);
  };
  const paintTile = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= DECK_W || y >= DECK_H) return;
    const t = tileId(d, x, y);
    const o = occ.get(t);
    if (paint.current === null) paint.current = o === -1 ? "remove" : "add";
    if (paint.current === "add" && o === undefined) set({ ...layout, corridors: [...layout.corridors, t] });
    if (paint.current === "remove" && o === -1)
      set({ ...layout, corridors: layout.corridors.filter((c) => c !== t) });
  };
  const toggleShaft = (x: number, y: number) => {
    const s = y * DECK_W + x;
    if (layout.shafts.includes(s)) {
      set({ ...layout, shafts: layout.shafts.filter((q) => q !== s) });
      return;
    }
    // A shaft runs through every deck: no room may stand on it on any of them.
    for (let e = 0; e < layout.decks; e++) {
      const o = occ.get(tileId(e, x, y));
      if (o !== undefined && o >= 0) return;
    }
    set({ ...layout, shafts: [...layout.shafts, s] });
  };

  const ghost: PlacedRoom | null = drag
    ? { key: drag.key, deck: d, x: drag.x - drag.ox, y: drag.y - drag.oy, rot: drag.rot }
    : null;
  const ghostFits = ghost ? fits(layout, ghost, drag!.index, occ) : false;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement) return;
      if (e.key === "Escape") {
        if (drag) setDrag(null);
        else onClose();
      } else if (!edit) return;
      else if ((e.key === "r" || e.key === "R") && drag) setDrag({ ...drag, rot: !drag.rot });
      else if ((e.key === "r" || e.key === "R") && sel !== null) rotate(sel);
      else if ((e.key === "Delete" || e.key === "Backspace") && sel !== null) stow(sel);
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  });

  const onDown = (e: React.PointerEvent) => {
    if (!edit) return;
    const [x, y] = tileAt(e);
    if (drag && drag.index === -1) return; // placing: the drop happens on pointer-up
    if (tool === "corridor") {
      paint.current = null;
      paintTile(x, y);
      (e.target as Element).setPointerCapture?.(e.pointerId);
      return;
    }
    if (tool === "shaft") {
      toggleShaft(x, y);
      return;
    }
    const o = occ.get(tileId(d, x, y));
    if (o !== undefined && o >= 0) {
      const r = layout.rooms[o]!;
      setSel(o);
      setDrag({ index: o, key: r.key, rot: r.rot, ox: x - r.x, oy: y - r.y, x, y, moved: false });
      (e.target as Element).setPointerCapture?.(e.pointerId);
    } else setSel(null);
  };
  const onMove = (e: React.PointerEvent) => {
    if (!edit) return;
    const [x, y] = tileAt(e);
    if (tool === "corridor" && paint.current !== null && e.buttons) paintTile(x, y);
    if (drag && (drag.x !== x || drag.y !== y)) setDrag({ ...drag, x, y, moved: true });
  };
  const onUp = () => {
    paint.current = null;
    if (!drag) return;
    if (ghost && ghostFits && (drag.moved || drag.index === -1)) {
      if (drag.index === -1) {
        set({ ...layout, rooms: [...layout.rooms, ghost] });
        setSel(layout.rooms.length);
      } else set({ ...layout, rooms: layout.rooms.map((q, j) => (j === drag.index ? ghost : q)) });
    }
    setDrag(null);
  };

  const unplaced = Object.entries(check.unplaced);
  const mounts = FITTINGS.filter((k) => k.tiles === 0 && (fittings[k.key] ?? 0) > 0);
  const onDeck = layout.rooms.map((r, k) => ({ r, k })).filter(({ r }) => r.deck === d);
  const lastEmpty =
    layout.decks > 1 && !layout.rooms.some((r) => r.deck === layout.decks - 1) && d < layout.decks - 1;
  const selRoom = sel !== null ? layout.rooms[sel] : undefined;

  const room = (r: PlacedRoom, k: number | null, cls: string) => {
    const [w, h] = size(r);
    const k0 = FITTING.get(r.key)!;
    const label = k0.label.replace(/,.*$/, "");
    const fs = Math.min(11, (w * T * 1.6) / Math.max(4, label.length));
    return (
      <g key={k ?? "ghost"} className={cls} data-testid={k !== null ? "deck-room" : "deck-ghost"}>
        <rect
          x={r.x * T}
          y={r.y * T}
          width={w * T}
          height={h * T}
          fill={GROUP_FILL[k0.group]}
          className="room"
        />
        <text x={(r.x + w / 2) * T} y={(r.y + h / 2) * T + fs / 3} fontSize={fs} textAnchor="middle">
          {label}
        </text>
      </g>
    );
  };

  const body = (
    <div className="panel deck-plan" data-testid="deck-plan">
      <div className="plan-header">
        <h3>Deck plan</h3>
        <span className="sub">{title}</span>
        <div className="tabs" role="tablist">
          {Array.from({ length: layout.decks }, (_, k) => (
            <button
              key={k}
              role="tab"
              aria-selected={k === d}
              className={k === d ? "active" : ""}
              onClick={() => setDeck(k)}
              data-testid={`deck-tab-${k}`}
            >
              Deck {k + 1}
            </button>
          ))}
          {edit && layout.decks < MAX_DECKS && (
            <button
              onClick={() => {
                set({ ...layout, decks: layout.decks + 1 });
                setDeck(layout.decks);
              }}
              title="Add a deck (shafts run through it)"
              data-testid="deck-add"
            >
              + Deck
            </button>
          )}
          {edit && lastEmpty && (
            <button
              onClick={() => {
                const last = layout.decks - 1;
                set({
                  ...layout,
                  decks: last,
                  corridors: layout.corridors.filter((t) => Math.floor(t / (DECK_W * DECK_H)) !== last),
                });
              }}
              title="Remove the last deck (it is empty)"
            >
              − Deck
            </button>
          )}
        </div>
        <button className="close" onClick={onClose} data-testid="deck-close">
          ✕
        </button>
      </div>
      {edit && (
        <div className="deck-tools">
          {(["move", "corridor", "shaft"] as const).map((t) => (
            <button
              key={t}
              className={tool === t ? "active" : ""}
              onClick={() => setTool(t)}
              data-testid={`deck-tool-${t}`}
              title={
                t === "move"
                  ? "Drag rooms; R turns, Delete stows the selected room"
                  : t === "corridor"
                    ? "Paint corridor tiles (drag); paint over a corridor to remove it"
                    : "Add or remove a shaft through every deck"
              }
            >
              {t === "move" ? "✥ Rooms" : t === "corridor" ? "▭ Corridors" : "⇅ Shafts"}
            </button>
          ))}
          <button disabled={sel === null} onClick={() => sel !== null && rotate(sel)} title="Turn (R)">
            ⟳ Turn
          </button>
          <button disabled={sel === null} onClick={() => sel !== null && stow(sel)} title="Take off the plan">
            Stow
          </button>
          <button
            onClick={() => {
              set(autoLayout(fittings));
              setSel(null);
            }}
            data-testid="deck-auto"
            title="Lay every room out along spine corridors"
          >
            Auto-arrange
          </button>
        </div>
      )}
      <div className="deck-body">
        <svg
          ref={svg}
          viewBox={`0 0 ${DECK_W * T} ${DECK_H * T}`}
          className={`deck-svg tool-${tool}`}
          data-testid="deck-svg"
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
        >
          <defs>
            <pattern id="deck-grid" width={T} height={T} patternUnits="userSpaceOnUse">
              <path d={`M ${T} 0 L 0 0 0 ${T}`} className="grid" />
            </pattern>
          </defs>
          <rect width={DECK_W * T} height={DECK_H * T} fill="url(#deck-grid)" />
          <path d={voidPath(occ, outside, d)} className="void" />
          {[...occ.entries()]
            .filter(([t, o]) => o < 0 && Math.floor(t / (DECK_W * DECK_H)) === d)
            .map(([t, o]) => {
              const x = t % DECK_W;
              const y = Math.floor(t / DECK_W) % DECK_H;
              return (
                <rect
                  key={t}
                  x={x * T}
                  y={y * T}
                  width={T}
                  height={T}
                  className={o === -2 ? "shaft" : "corridor"}
                  data-testid={o === -2 ? "deck-shaft" : "deck-corridor"}
                />
              );
            })}
          {onDeck.map(({ r, k }) =>
            room(
              r,
              k,
              [
                "deck-room",
                k === sel ? "sel" : "",
                cut.has(k) ? "cut" : "",
                onHull.has(k) ? "exposed" : "",
                drag?.index === k && drag.moved ? "lifted" : "",
              ].join(" "),
            ),
          )}
          {ds
            .filter((q) => q.deck === d)
            .map((q, j) => {
              // A door is a short bright stroke across the wall between the two tiles.
              const vertical = q.nx !== q.x;
              const wx = (Math.max(q.x, q.nx) + (vertical ? 0 : 0.5)) * T;
              const wy = (Math.max(q.y, q.ny) + (vertical ? 0.5 : 0)) * T;
              return vertical ? (
                <line key={j} x1={wx} x2={wx} y1={wy - T * 0.35} y2={wy + T * 0.35} className="door" />
              ) : (
                <line key={j} x1={wx - T * 0.35} x2={wx + T * 0.35} y1={wy} y2={wy} className="door" />
              );
            })}
          <path d={hullPath(occ, outside, d)} className="hull" data-testid="deck-hull" />
          {ghost &&
            (drag!.moved || drag!.index === -1) &&
            room(ghost, null, ghostFits ? "ghost ok" : "ghost bad")}
        </svg>
        <div className="deck-side">
          {edit && unplaced.length > 0 && (
            <div className="deck-unplaced">
              <h4>Not on the plan</h4>
              {unplaced.map(([key, n]) => (
                <button
                  key={key}
                  data-testid={`deck-unplaced-${key}`}
                  className={drag?.index === -1 && drag.key === key ? "active" : ""}
                  onClick={() => {
                    setTool("move");
                    setDrag({ index: -1, key, rot: false, ox: 0, oy: 0, x: -10, y: -10, moved: false });
                  }}
                  title="Pick up, then click on the deck to place (R turns)"
                >
                  {FITTING.get(key)!.label} × {n}
                </button>
              ))}
            </div>
          )}
          {selRoom && (
            <p className="sub" data-testid="deck-selected">
              <b>{FITTING.get(selRoom.key)!.label}</b>: {FITTING.get(selRoom.key)!.note}.{" "}
              {VITAL_LABEL[FITTING.get(selRoom.key)!.vital]}
              {ex.hull[sel!]! > 0 ? `; ${ex.hull[sel!]} m of its wall is hull.` : "; no wall on the hull."}
            </p>
          )}
          <p className="sub" data-testid="deck-summary">
            {layout.rooms.length} rooms on {layout.decks} deck{layout.decks > 1 ? "s" : ""};{" "}
            {check.corridorTiles} m² of corridors and shafts (
            {((check.corridorTiles * FRAME_PER_TILE) / 1000).toFixed(1)} t of frame).
          </p>
          <p className={onHull.size ? "warn" : "sub"} data-testid="deck-protection">
            Protection {Math.round(ex.protection * 100)} %
            {onHull.size > 0
              ? `: on the hull, ${[...onHull].map((k) => FITTING.get(layout.rooms[k]!.key)!.label).join(", ")} (orange)`
              : ": no vital room on the hull"}
            .
          </p>
          {(check.cutOff.length > 0 || unplaced.length > 0) && (
            <p className="warn" data-testid="deck-faults">
              {check.cutOff.length > 0 && `${check.cutOff.length} cut off from the bridge (red). `}
              {unplaced.length > 0 && `${unplaced.reduce((a, [, n]) => a + n, 0)} not on the plan.`}
            </p>
          )}
          {mounts.length > 0 && (
            <div className="deck-mounts">
              <h4>On the hull</h4>
              {mounts.map((k) => (
                <div key={k.key} className="sub">
                  {k.label} × {fittings[k.key]}
                </div>
              ))}
            </div>
          )}
          <div className="deck-legend">
            {(Object.keys(GROUP_FILL) as FittingGroup[]).map((g) => (
              <span key={g}>
                <i style={{ background: GROUP_FILL[g] }} />
                {g === "life" ? "life support" : g}
              </span>
            ))}
            <span>
              <i className="corridor" />
              corridor
            </span>
            <span>
              <i className="shaft" />
              shaft
            </span>
            <span>
              <i className="hull" />
              hull
            </span>
          </div>
          {edit && (
            <p className="sub hint">
              Rooms that touch share a door; a room beside a corridor opens onto it. Every room must be
              reachable from the bridge. Hits come in through the hull: keep the vital rooms inside, behind
              holds, stores and halls. The decks are weightless: shafts are climbed by handholds.
            </p>
          )}
        </div>
      </div>
    </div>
  );
  return createPortal(body, document.querySelector(".app") ?? document.body);
}
