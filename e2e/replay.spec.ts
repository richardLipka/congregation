import { expect, test } from "@playwright/test";

test("replay of the recorded history: timeline, epochs and ships in flight", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto("/");
  await expect(page.getByTestId("ship-status")).toContainText("Docked at");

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

  // Closing returns to the live game.
  await page.getByTestId("replay-close").click();
  await expect(page.getByTestId("flight-plan")).toBeVisible();
  expect(errors).toEqual([]);
});
