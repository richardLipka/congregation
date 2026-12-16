/// <reference lib="webworker" />
import { SUN_GM } from "../sim/constants";
import { Ephemeris } from "../sim/ephemeris";
import { generateWorld } from "../sim/generator";
import { dayOfYear } from "./calendar";
import { HistoryEngine } from "./engine";
import { keyframeBefore, keyframeName, readKeyframe } from "./keyframe";
import { historyDir } from "./record";
import { gunzip } from "./replay";
import type { LiveRequest, LiveResponse } from "./liveProtocol";
import { habitatDetail, snapshotBuffers, snapshotOf } from "./liveSnapshot";
import { onDock, onTrade } from "./reputation";
import { crewLost, enlist } from "./crewing";

/**
 * The live history engine (history-engine-design.md §13): restored from the keyframe before the year
 * the player starts in, run on to that day, then stepped with the game clock. The page asks for its
 * output when it needs to show the history (up to today, never beyond).
 */
let engine: HistoryEngine | null = null;

const post = (m: LiveResponse, transfer: Transferable[] = []) =>
  (self as DedicatedWorkerGlobalScope).postMessage(m, transfer);

self.onmessage = async (ev: MessageEvent<LiveRequest>) => {
  const m = ev.data;
  try {
    if (m.type === "start") {
      const world = generateWorld({ seed: m.seed, habitatCount: m.count });
      const eph = new Ephemeris(
        world.habitats.map((h) => h.elements),
        SUN_GM,
      );
      const years = m.years;
      const key = keyframeBefore(m.year, years);
      if (key > 0) {
        const res = await fetch(`${m.base}${historyDir(m.seed, m.count)}/${keyframeName(key)}`);
        if (!res.ok) throw new Error(`keyframe of year ${key} missing`);
        engine = readKeyframe(new Uint8Array(await gunzip(await res.arrayBuffer())), world, eph);
      } else engine = new HistoryEngine(world, eph);
      const target = Math.min(dayOfYear(m.year), engine.days);
      const from = engine.day;
      // Catch up to the start, reporting progress about twice a second.
      let last = performance.now();
      while (engine.day < target) {
        engine.step();
        if (performance.now() - last > 500) {
          last = performance.now();
          post({ type: "progress", day: engine.day, from, target });
        }
      }
      const captain = m.home >= 0 ? engine.createCaptain(m.home) : -1;
      post({ type: "ready", day: engine.day, captain });
    } else if (m.type === "advance") {
      if (!engine) return;
      const t0 = performance.now();
      // A slice at a time, so output requests are not starved at high warp.
      while (engine.day < m.day && performance.now() - t0 < 250) engine.step();
      post({ type: "at", day: engine.day });
    } else if (m.type === "output") {
      if (!engine) return;
      const { index, bytes } = engine.output();
      post({ type: "output", index, bytes }, [bytes.buffer]);
    } else if (m.type === "state") {
      if (!engine) return;
      const state = snapshotOf(engine);
      post({ type: "state", state }, snapshotBuffers(state));
    } else if (m.type === "habitat") {
      if (!engine) return;
      const detail = habitatDetail(engine, m.habitat);
      post({ type: "habitat", detail }, [detail.prices.buffer as ArrayBuffer]);
    } else if (m.type === "act") {
      if (!engine) return;
      const a = m.act;
      if (a.kind === "dock") onDock(engine, a.habitat);
      else if (a.kind === "trade") onTrade(engine, a.habitat, a.good, a.units);
      else crewLost(engine, a.person, a.how, a.habitat, a.text);
    } else if (m.type === "enlist") {
      if (!engine) return;
      const e = engine;
      post({ type: "enlisted", hands: m.recruits.map((r) => enlist(e, r)) });
    } else if (m.type === "fields") {
      if (!engine) return;
      post({ type: "fields", day: engine.day, openSince: Int32Array.from(engine.baubles.openSince) });
    }
  } catch (err) {
    post({ type: "error", message: err instanceof Error ? err.message : String(err) });
  }
};
