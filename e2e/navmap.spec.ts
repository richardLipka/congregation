import { expect, test } from "@playwright/test";

test("nav map loads, time runs, search selects and focuses a habitat", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/?seed=13&count=2000&year=800");
  // Let the startup history of the Occupation finish so it does not compete with the frame loop.
  await expect(page.getByTestId("history-progress")).toBeHidden({ timeout: 90_000 });

  await expect(page.locator("canvas.navmap-canvas")).toBeVisible();
  const clock = page.getByTestId("clock");
  const t0 = await clock.textContent();
  await expect(clock).not.toHaveText(t0 ?? "", { timeout: 5000 });

  // Pause stops the clock.
  await page.getByTestId("pause").click();
  const paused = await clock.textContent();
  await page.waitForTimeout(500);
  await expect(clock).toHaveText(paused ?? "");

  // Search for the first habitat by name and focus it.
  const name = await page.evaluate(
    () =>
      (window as unknown as { __congregation: { world: { habitats: { name: string }[] } } }).__congregation
        .world.habitats[0]!.name,
  );
  await page.getByTestId("search").fill(name);
  await page.getByRole("button", { name }).first().click();
  await expect(page.getByTestId("habitat-name")).toHaveText(name);

  expect(errors).toEqual([]);
});
