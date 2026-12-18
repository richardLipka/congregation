import { expect, test } from "@playwright/test";

type Rp = { days: number; day: number; index: { events: { day: number }[]; stats: { year: number }[] } };
type G = { replay: Rp | null; live: { status: string; day: number } | null };
type W = { __congregation: G };

test("start screen: a year and a home; the history ends on the current day", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto("/");
  await expect(page.getByTestId("start-screen")).toBeVisible();
  await expect(page.getByTestId("start-year")).toHaveValue("800", { timeout: 60_000 });
  await page.getByTestId("start-year").fill("452");
  // Homes are the habitats settled in that year; the captain belongs to one of its realms.
  await expect(page.getByTestId("start-homes").locator("li").first()).toBeVisible();
  await page.getByTestId("start-homes").locator("li button").nth(1).click();
  await expect(page.getByTestId("start-captain")).toContainText("of a notable family of the");
  await page.getByTestId("start-begin").click();

  await expect(page.getByTestId("clock")).toContainText("Year 452");
  // The live engine catches up from the keyframe of year 450, then lives on.
  // "ready" comes before the record of the live years, from which the view is made: wait for both.
  await page.waitForFunction(
    () => {
      const g = (window as unknown as W).__congregation;
      return g.live?.status === "ready" && g.replay !== null;
    },
    null,
    { timeout: 180_000 },
  );
  const h = await page.evaluate(() => {
    const rp = (window as unknown as W).__congregation.replay!;
    return {
      days: rp.days,
      lastEvent: Math.max(...rp.index.events.map((e) => e.day)),
      lastStats: rp.index.stats[rp.index.stats.length - 1]!.year,
    };
  });
  // Nothing after today: the timeline, the chronicle and the yearly figures end in year 452.
  expect(Math.floor(h.days / 365.25)).toBe(452);
  expect(h.lastEvent).toBeLessThanOrEqual(h.days);
  expect(h.lastStats).toBeLessThanOrEqual(452);

  // The book: the captain's family, and the years charted.
  await page.getByTestId("open-book").click();
  await expect(page.getByTestId("history-book")).toBeVisible();
  await page.getByTestId("book-captain").click();
  await expect(page.getByTestId("book-person")).toContainText("(you)");
  await expect(page.getByTestId("book-person")).toContainText("Born in year");
  await expect(page.getByTestId("book-reigns")).toBeVisible();
  await page.getByTestId("book-charts").click();
  const chart = page.getByTestId("book-chart");
  const box = (await chart.boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.7, box.y + box.height / 2);
  await expect(page.getByTestId("book-chart-tip")).toContainText(/Year \d+:/);
  await page.mouse.click(box.x + box.width * 0.7, box.y + box.height / 2);
  await expect(page.getByTestId("book-year")).toContainText(/Year \d+/);
  await page.screenshot({ path: "test-results/book.png" });
  expect(errors).toEqual([]);
});
