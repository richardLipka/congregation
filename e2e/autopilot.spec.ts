import { expect, test } from "@playwright/test";

type Hook = {
  __congregation: {
    world: { habitats: { id: number; type: string; elements: { a: number; i: number } }[] };
    ship: { dockedAt: number | null; autopilot: object | null; events: { text: string }[] };
    store: { set(p: object): void; get(): { paused: boolean } };
    clock: { t: number };
    society: unknown;
    reputation: { canDock(s: unknown, id: number, t: number): boolean };
  };
  __congregationMap: { focusShip(): void; overview(): void; distance: number; pitch: number };
};

test("navigation computer: plan a transfer, engage the autopilot, arrive and dock", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto("/?seed=13&count=3000");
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
          h.type === "swallower" &&
          Math.abs(h.elements.i) < 0.02 &&
          g.reputation.canDock(g.society, h.id, g.clock.t),
      )
      .sort((a, b) => Math.abs(a.elements.a - 1.3 * AU) - Math.abs(b.elements.a - 1.3 * AU))[0]!;
    g.store.set({ selected: t.id });
    return t.id;
  });
  await page.getByTestId("set-target").click();

  // Open the navigation computer: it pauses time and computes the transfer windows in a worker.
  await page.getByTestId("open-nav").click();
  await expect(page.getByTestId("nav-computer")).toBeVisible();
  await expect(page.getByTestId("routes")).toContainText("rendezvous", { timeout: 20_000 });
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
