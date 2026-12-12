import { expect, test } from "@playwright/test";

type Hook = {
  __congregation: {
    world: { habitats: { id: number; type: string; elements: { a: number } }[] };
    ship: { setTarget(id: number): void; dockedAt: number | null; propellant: number };
    store: { set(p: object): void };
    clock: { t: number };
  };
  __congregationMap: { focusShip(): void; overview(): void; distance: number; pitch: number };
};

test("plan a sail spiral to a target, see the closest approach, depart and fly", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto("/?seed=13&count=3000&year=800");
  // Let the startup history of the Occupation finish so it does not compete with the frame loop.
  await expect(page.getByTestId("history-progress")).toBeHidden({ timeout: 90_000 });
  await expect(page.getByTestId("ship-status")).toContainText("Docked at");

  // Pick a target ~1.15 AU and pause.
  await page.evaluate(() => {
    const w = window as unknown as Hook;
    const g = w.__congregation;
    g.store.set({ paused: true });
    const AU = 1.495978707e11;
    let best = 0;
    let bd = Infinity;
    for (const h of g.world.habitats) {
      const d = Math.abs(h.elements.a - 1.15 * AU);
      if (d < bd && h.type === "swallower") {
        bd = d;
        best = h.id;
      }
    }
    g.store.set({ selected: best });
  });
  await page.getByTestId("set-target").click();
  await page.getByTestId("add-sail").click();
  await page.getByTestId("add-ion").click();
  await expect(page.getByTestId("approach")).toContainText("Closest approach");

  await page.evaluate(() => {
    const m = (window as unknown as Hook).__congregationMap;
    m.overview();
    m.distance = 4.5e11;
    m.pitch = 1.5;
  });
  await page.waitForTimeout(500);
  await page.screenshot({ path: "test-results/ship-plan.png" });

  // Run time forward: the ship departs and burns propellant.
  await page.evaluate(() =>
    (window as unknown as Hook).__congregation.store.set({ paused: false, warpIndex: 5 }),
  );
  // Wait for the burn rather than a fixed time: game time per frame is capped, so under slow headless
  // rendering the ion segment starts later in wall-clock time.
  const status = () =>
    page.evaluate(() => {
      const g = (window as unknown as Hook).__congregation;
      return { docked: g.ship.dockedAt, propellant: g.ship.propellant };
    });
  await expect.poll(async () => (await status()).docked, { timeout: 15_000 }).toBeNull();
  await expect.poll(async () => (await status()).propellant, { timeout: 20_000 }).toBeLessThan(200_000);
  await page.screenshot({ path: "test-results/ship-flying.png" });
  expect(errors).toEqual([]);
});
