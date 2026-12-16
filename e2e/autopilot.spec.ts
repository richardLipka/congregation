import { expect, test } from "@playwright/test";

type Hook = {
  __congregation: {
    world: { habitats: { id: number; type: string; elements: { a: number; i: number } }[] };
    ship: {
      dockedAt: number | null;
      autopilot: object | null;
      events: { text: string }[];
      dockGuard: ((id: number, t: number) => string | null) | null;
    };
    store: { set(p: object): void; get(): { paused: boolean } };
    clock: { t: number };
  };
  __congregationMap: { focusShip(): void; overview(): void; distance: number; pitch: number };
};

test("navigation computer: plan a transfer, engage the autopilot, arrive and dock", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto("/?seed=13&count=3000&year=800");
  // Let the startup history of the Occupation finish so it does not compete with the frame loop.
  await expect(page.getByTestId("history-progress")).toBeHidden({ timeout: 90_000 });
  await expect(page.getByTestId("ship-status")).toContainText("Docked at");

  // Select an in-plane swallower near 1.3 AU and target it.
  const target = await page.evaluate(() => {
    const g = (window as unknown as Hook).__congregation;
    g.store.set({ paused: true });
    const AU = 1.495978707e11;
    const t = g.world.habitats
      // A port that will let us in (polities at war with our flag refuse docking).
      .filter(
        (h) =>
          h.type === "swallower" && Math.abs(h.elements.i) < 0.02 && !g.ship.dockGuard?.(h.id, g.clock.t),
      )
      .sort((a, b) => Math.abs(a.elements.a - 1.3 * AU) - Math.abs(b.elements.a - 1.3 * AU))[0]!;
    g.store.set({ selected: t.id });
    return t.id;
  });
  await page.getByTestId("set-target").click();

  // Open the navigation computer: it pauses time and computes the transfer windows in a worker.
  await page.getByTestId("open-nav").click();
  await expect(page.getByTestId("nav-computer")).toBeVisible();
  // Ion + sail: a quick flight (sailing first is covered by the voyage test below).
  await page.getByTestId("nav-mode").selectOption("ionSail");
  await expect(page.getByTestId("routes")).toContainText("rendezvous", { timeout: 30_000 });
  expect(await page.evaluate(() => (window as unknown as Hook).__congregation.store.get().paused)).toBe(true);
  await page.getByTestId("porkchop").hover({ position: { x: 120, y: 120 } });
  await page.screenshot({ path: "test-results/nav-computer.png" });

  // Engage the first flyable route and run time at 30 days/s.
  await page.getByTestId("engage").first().click();
  await expect(page.getByTestId("autopilot")).toContainText("AUTOPILOT");
  await page.evaluate(() =>
    (window as unknown as Hook).__congregation.store.set({ paused: false, warpIndex: 5 }),
  );
  await page.waitForTimeout(1500);
  await page.evaluate(() => {
    const m = (window as unknown as Hook).__congregationMap;
    m.overview();
    m.distance = 4.5e11;
    m.pitch = 1.5;
  });
  await page.waitForTimeout(500);
  await page.screenshot({ path: "test-results/autopilot-flying.png" });

  // It arrives, docks at the target and the game pauses.
  await expect
    .poll(() => page.evaluate(() => (window as unknown as Hook).__congregation.ship.autopilot === null), {
      timeout: 60_000,
    })
    .toBe(true);
  const end = await page.evaluate(() => {
    const g = (window as unknown as Hook).__congregation;
    return { docked: g.ship.dockedAt, day: g.clock.t / 86400, events: g.ship.events.map((e) => e.text) };
  });
  expect(end.docked, JSON.stringify(end)).toBe(target);
  await expect(page.getByTestId("ship-log")).toContainText("Arrived and docked");
  await expect
    .poll(() => page.evaluate(() => (window as unknown as Hook).__congregation.store.get().paused))
    .toBe(true);
  expect(errors).toEqual([]);
});

test("reach map and a voyage through refuelling stops", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto("/?year=800");
  await expect(page.getByTestId("ship-status")).toContainText("Docked at");
  await page.evaluate(() => (window as unknown as Hook).__congregation.store.set({ paused: true }));

  // The reach map colours every habitat by the refuelling stops it takes.
  await page.getByTestId("map-reach").click();
  await expect(page.getByTestId("map-legend")).toContainText("1 refuelling stop (", { timeout: 20_000 });

  // A habitat two stops away: its panel names the stops and sails via them.
  await page.evaluate(() => {
    const g = (
      window as unknown as { __congregation: Hook["__congregation"] & { reach: { stops: Int8Array } } }
    ).__congregation;
    const id = g.reach.stops.findIndex((s) => s === 2);
    g.store.set({ selected: id });
  });
  await expect(page.getByTestId("reach-line")).toContainText("Needs 2 refuelling stops");
  await page.getByTestId("voyage").click();
  await expect(page.getByTestId("reach-line")).toContainText("Voyage under way");

  // The navigation computer plans the first leg, sailing first.
  await page.getByTestId("open-nav").click();
  await expect(page.getByTestId("nav-mode")).toHaveValue("sail");
  // The default world's record loads at the same time: allow for a busy runner.
  await expect(page.getByTestId("routes")).toContainText("rendezvous", { timeout: 120_000 });
  await expect(page.getByTestId("routes")).toContainText("Least propellant");
  await page.screenshot({ path: "test-results/reach-voyage.png" });
  expect(errors).toEqual([]);
});

test("refit yard: rebuild the sunjammer with a bigger sail", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto("/?year=800");
  await expect(page.getByTestId("ship-status")).toContainText("Docked at");
  // Headless rendering of 10k habitats is slow; the yard does not need orbits or traffic.
  await page.evaluate(() =>
    (window as unknown as Hook).__congregation.store.set({
      paused: true,
      showOrbits: false,
      showTraffic: false,
    }),
  );

  await page.getByTestId("open-refit").click();
  await expect(page.getByTestId("sail-chart")).toBeVisible();
  await page.getByTestId("refit-preset").selectOption({ label: "Gossamer clipper" });
  await expect(page.getByTestId("refit-compare")).toContainText("6.22 mm/s²");
  // Doubling the sail area raises the push, but by less than double (the sail weighs too).
  await page.getByTestId("refit-sailArea").fill("800");
  const ac = await page.getByTestId("refit-compare").innerText();
  const refitted = Number(/Sail a꜀, full\s+[\d.]+ mm\/s²\s+([\d.]+)/.exec(ac)![1]);
  expect(refitted).toBeGreaterThan(6.22);
  expect(refitted).toBeLessThan(2 * 6.22);
  // Fittings: guns beyond the radiators are held by heat, and a gunner without a berth blocks the refit.
  await page.getByTestId("refit-fittings").locator("summary").click();
  await expect(page.getByTestId("refit-ratings")).toContainText("Crew");
  for (let k = 0; k < 2; k++) await page.getByTestId("fit-more-heavyGun").click();
  await expect(page.getByTestId("refit-ratings")).toContainText("(heat)");
  await expect(page.getByTestId("refit-faults")).toContainText("berths");
  await expect(page.getByTestId("refit-apply")).toBeDisabled();
  for (let k = 0; k < 2; k++) await page.getByTestId("fit-less-heavyGun").click();
  // The doubled sail needs more hands than the clipper has berths: a bunk room more.
  await expect(page.getByTestId("refit-faults")).toContainText("berths");
  await page.getByTestId("fit-more-bunkroom").click();
  await expect(page.getByTestId("refit-faults")).toHaveCount(0);
  await page.getByTestId("refit-apply").click();
  await expect(page.getByTestId("ship-status")).toContainText("Gossamer");
  const last = await page.evaluate(() => {
    const ev = (window as unknown as Hook).__congregation.ship.events;
    return ev[ev.length - 1]!.text;
  });
  expect(last).toContain("Refitted as the Gossamer");
  expect(errors).toEqual([]);
});

test("deck plan: rooms on a grid, cut off and rejoined, a second deck", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto("/?year=800");
  await expect(page.getByTestId("ship-status")).toContainText("Docked at");
  await page.evaluate(() =>
    (window as unknown as Hook).__congregation.store.set({
      paused: true,
      showOrbits: false,
      showTraffic: false,
    }),
  );

  // The read-only plan of the ship as it is.
  await page.getByTestId("open-ship-plan").click();
  await expect(page.getByTestId("deck-room")).toHaveCount(17);
  await expect(page.getByTestId("deck-tool-corridor")).toHaveCount(0);
  await page.getByTestId("deck-close").click();

  await page.getByTestId("open-refit").click();
  await page.getByTestId("open-deck-plan").click();
  await expect(page.getByTestId("deck-room")).toHaveCount(17);
  await expect(page.getByTestId("deck-protection")).toContainText("no vital room on the hull");
  // Drag the aftmost room into open space: it is cut off from the bridge and the refit is refused.
  const svg = page.getByTestId("deck-svg");
  const box = (await svg.boundingBox())!;
  const tile = box.width / 48;
  const rooms = await page
    .locator('[data-testid="deck-room"] rect')
    .evaluateAll((rs) => rs.map((r) => [Number(r.getAttribute("x")) / 18, Number(r.getAttribute("y")) / 18]));
  const [ax, ay] = rooms.reduce((a, b) => (b[0]! > a[0]! ? b : a));
  await page.mouse.move(box.x + (ax! + 0.5) * tile, box.y + (ay! + 0.5) * tile);
  await page.mouse.down();
  await page.mouse.move(box.x + 40.5 * tile, box.y + 18.5 * tile, { steps: 5 });
  await page.mouse.up();
  await expect(page.getByTestId("deck-faults")).toContainText("cut off");
  await expect(page.getByTestId("refit-faults")).toContainText("cut off from the bridge");
  await expect(page.getByTestId("refit-apply")).toBeDisabled();
  await page.getByTestId("deck-auto").click();
  await expect(page.getByTestId("deck-faults")).toHaveCount(0);

  // More holds than one deck takes: a second deck opens, joined by a shaft.
  await page.getByTestId("refit-fittings").locator("summary").click();
  for (let k = 0; k < 16; k++) await page.getByTestId("fit-more-hold").click();
  await expect(page.getByTestId("deck-tab-1")).toBeVisible();
  await page.getByTestId("deck-tab-1").click();
  await expect(page.getByTestId("deck-shaft")).toHaveCount(1);
  await expect(page.getByTestId("deck-faults")).toHaveCount(0);
  await page.getByTestId("refit-apply").click();
  await page.getByTestId("open-ship-plan").click();
  await expect(page.getByTestId("deck-tab-1")).toBeVisible();
  expect(errors).toEqual([]);
});
