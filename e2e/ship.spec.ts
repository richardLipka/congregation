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
  await page.goto("/?seed=13&count=3000");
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
  await page.waitForTimeout(2500);
  const status = await page.evaluate(() => {
    const g = (window as unknown as Hook).__congregation;
    return { docked: g.ship.dockedAt, propellant: g.ship.propellant };
  });
  expect(status.docked).toBeNull();
  expect(status.propellant).toBeLessThan(200_000);
  await page.screenshot({ path: "test-results/ship-flying.png" });
  expect(errors).toEqual([]);
});
