import { expect, test } from "@playwright/test";

test("replay of the recorded history: timeline, epochs and ships in flight", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto("/?year=800");
  await expect(page.getByTestId("ship-status")).toContainText("Docked at");

  // The replay shows the live world's record: wait until it has been made.
  await page.waitForFunction(
    () => (window as unknown as { __congregation: { replay: unknown } }).__congregation.replay !== null,
    null,
    { timeout: 180_000 },
  );
  await page.getByTestId("open-replay").click();
  await expect(page.getByTestId("replay-date")).toHaveText("Year 0, day 000", { timeout: 60_000 });
  await expect(page.getByTestId("replay-events")).toContainText("survives the landing");

  // Jump to the first century and play a year at a time.
  await page.getByTestId("replay-epoch").selectOption({ label: "Year 100: a new century" });
  await expect(page.getByTestId("replay-date")).toContainText("Year 100");
  const settled = async () =>
    Number(
      /Settled\s+([\d,]+)/.exec(await page.getByTestId("replay-stats").innerText())![1]!.replace(/,/g, ""),
    );
  const before = await settled();
  expect(before).toBeGreaterThan(5);
  // The realm in focus has a ruler with an age, and past reigns appear as time passes.
  await expect(page.getByTestId("replay-ruler")).toContainText(/, \d+, since year \d+/);
  // The map as the realm in focus knew it, and back to the truth.
  await page.getByTestId("replay-their-view").click();
  await expect(page.getByTestId("replay-view")).toContainText("knew it");
  await page.getByTestId("replay-their-view").click();
  await expect(page.getByTestId("replay-view")).toHaveCount(0);
  await page.getByRole("button", { name: "10 yr/s" }).click();
  await expect.poll(settled, { timeout: 20_000 }).toBeGreaterThan(before);
  await page.getByTestId("replay-play").click();
  await page.screenshot({ path: "test-results/replay.png" });

  // The bauble atlas: the bauble expeditions went to most, late in the history.
  const bauble = await page.evaluate(() => {
    type Rp = { index: { baubles: { habitat: number; expeditions: number }[] }; seek(d: number): void };
    const g = (window as unknown as { __congregation: { replay: Rp; store: { set(p: object): void } } })
      .__congregation;
    const b = [...g.replay.index.baubles].sort((x, y) => y.expeditions - x.expeditions)[0]!;
    g.replay.seek(700 * 365.25);
    g.store.set({ selected: b.habitat });
    return b.habitat;
  });
  expect(bauble).toBeGreaterThanOrEqual(0);
  await expect(page.getByTestId("replay-bauble")).toContainText("bauble");
  await expect(page.getByTestId("replay-bauble-map")).toContainText("% sure");
  // Plague marks stricken habitats on the map.
  await page.getByTestId("replay-plague").click();
  await expect(page.getByTestId("replay-plague")).toHaveClass(/on/);
  await page.getByTestId("replay-plague").click();
  // Faiths colour the map, and a realm names its faith.
  await page.getByTestId("replay-faith").click();
  await expect(page.getByTestId("replay-faith")).toHaveClass(/on/);
  await expect(page.locator(".map-legend")).toContainText(/Other faiths|Unsettled/);
  await page.getByTestId("replay-faith").click();
  await expect(page.getByTestId("replay-realm-faith")).toContainText("Faith:");

  // Closing returns to the live game.
  await page.getByTestId("replay-close").click();
  await expect(page.getByTestId("flight-plan")).toBeVisible();
  expect(errors).toEqual([]);
});
