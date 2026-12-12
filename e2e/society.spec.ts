import { expect, test } from "@playwright/test";

type Hook = {
  __congregation: {
    society: {
      year: number;
      n: number;
      isSettled(i: number): boolean;
      traffic: unknown[];
      config: { historyYears: number };
    };
    store: { set(p: object): void; get(): { historySource: string } };
    fleet: { ships: { id: number; voyage: object | null }[] } | null;
  };
  __congregationMap: { overview(): void; distance: number; pitch: number; traffic: { visible: number } };
};

test("history of the Occupation: political map, habitat society and chronicle", async ({ page }) => {
  // The page simulates a 3,000-habitat history itself, which takes several minutes on slow CI runners.
  test.setTimeout(process.env.CI ? 600_000 : 180_000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto("/?seed=13&count=3000&year=800");

  // The history runs in slices with a progress overlay, then disappears.
  await expect(page.getByTestId("history-progress")).toBeHidden({ timeout: 60_000 });
  const year = await page.evaluate(() => (window as unknown as Hook).__congregation.society.year);
  expect(year).toBe(600);

  // Political map with a legend of the great powers.
  await page.getByTestId("map-polity").click();
  await expect(page.getByTestId("map-legend")).toContainText("Other polities");

  // Select the largest settled habitat: the panel shows its polity, indices and market.
  await page.evaluate(() => {
    const g = (window as unknown as Hook).__congregation;
    for (let i = 0; i < g.society.n; i++)
      if (g.society.isSettled(i)) {
        g.store.set({ selected: i, paused: true });
        return;
      }
  });
  await expect(page.getByTestId("polity-name")).not.toBeEmpty();
  await expect(page.getByTestId("indices")).toContainText("Prosperity");
  await expect(page.getByTestId("indices")).toContainText("Cooperation");
  await expect(page.getByTestId("standing")).toContainText("trust");
  await expect(page.getByTestId("market")).toContainText("Sells cheap");
  await page.getByTestId("market-all").click();
  await expect(page.getByTestId("market")).toContainText("Exotics");
  await expect(page.getByTestId("market")).toContainText("Ship parts");
  await expect(page.getByTestId("market")).toContainText("Bones");
  // Its legend: decadal record, and its polity's head of state.
  await expect(page.getByTestId("fortunes")).toBeVisible();
  await expect(page.getByTestId("head")).toContainText("Led by");

  // Chronicle: polities, wars and history.
  await page.getByTestId("open-chronicle").click();
  await expect(page.getByTestId("polities")).toContainText("Habitats");
  await page.getByTestId("tab-wars").click();
  await expect(page.getByTestId("wars")).toContainText("War");
  await page.getByTestId("tab-events").click();
  await expect(page.getByTestId("events").locator("li").first()).toBeVisible();

  // Factions, epidemics and artifacts of the Occupation.
  await page.getByTestId("tab-factions").click();
  await expect(page.getByTestId("factions")).toContainText("Cause");
  await page.getByTestId("tab-plagues").click();
  await expect(page.getByTestId("plagues")).toContainText("Dead");
  await page.getByTestId("tab-artifacts").click();
  await expect(page.getByTestId("artifacts-table")).toContainText("Held by");

  // Notable people and the great famines and flares.
  await page.getByTestId("tab-people").click();
  await expect(page.getByTestId("people-table")).toContainText("of the");
  await page.getByTestId("tab-disasters").click();
  await expect(page.getByTestId("disasters")).toContainText("Dead");
  await page.getByTestId("disasters-flare").click();
  await expect(page.getByTestId("disasters")).toContainText("Flare");

  // Timeline: charts of six centuries, and a slider that shows the political map of the past.
  await page.getByTestId("tab-timeline").click();
  await expect(page.getByTestId("chart-population")).toBeVisible();
  await page.getByTestId("history-slider").fill("400");
  await expect(page.getByTestId("history-view-year")).toHaveText("400");
  await expect(page.getByTestId("map-legend")).toContainText("As in year 400");
  await page.getByTestId("history-slider").fill("600");
  await expect(page.getByTestId("history-view-year")).toHaveText("now");
  await page.screenshot({ path: "test-results/chronicle.png" });

  // Sunjammer traffic is in flight on the map.
  await page.getByTestId("tab-polities").click();
  await page.keyboard.press("h");
  await page.evaluate(() => {
    const w = window as unknown as Hook;
    w.__congregation.store.set({ selected: null, showOrbits: false });
    w.__congregationMap.overview();
    w.__congregationMap.distance = 2.5e11;
    w.__congregationMap.pitch = 0.5;
  });
  await page.waitForTimeout(500);
  const ships = await page.evaluate(() => (window as unknown as Hook).__congregationMap.traffic.visible);
  expect(ships).toBeGreaterThan(10);
  await page.screenshot({ path: "test-results/political-map.png" });

  // A merchant ship's panel.
  await page.evaluate(() => {
    const g = (window as unknown as Hook).__congregation;
    const ship = g.fleet!.ships.find((s) => s.voyage)!;
    g.store.set({ selected: null, selectedShip: ship.id });
  });
  await expect(page.getByTestId("ship-panel")).toContainText("Merchant sunjammer");
  await expect(page.getByTestId("ship-panel")).toContainText("Sailing");
  await expect(page.getByTestId("ship-cargo")).not.toBeEmpty();
  await expect(page.getByTestId("ship-captain")).toContainText("Captain");
  await expect(page.getByTestId("ship-wear")).toContainText("sound");
  expect(errors).toEqual([]);
});

test("the default world loads its stored history and fleet", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto("/?year=800");
  await expect(page.getByTestId("history-progress")).toBeHidden({ timeout: 30_000 });
  const state = await page.evaluate(() => {
    const g = (window as unknown as Hook).__congregation;
    return {
      source: g.store.get().historySource,
      n: g.society.n,
      year: g.society.year,
      ships: g.fleet?.ships.length ?? 0,
      sailing: g.fleet?.ships.filter((s) => s.voyage).length ?? 0,
    };
  });
  expect(state).toMatchObject({ source: "stored", n: 10000, year: 600, ships: 1500 });
  expect(state.sailing).toBeGreaterThan(500);
  await page.getByTestId("map-standing").click();
  await expect(page.getByTestId("map-legend")).toContainText("Unwelcome");
  await page.getByTestId("map-plague").click();
  await expect(page.getByTestId("map-legend")).toContainText("Recovered");
  await page.getByTestId("map-standing").click();
  await page.waitForTimeout(500);
  const drawn = await page.evaluate(() => (window as unknown as Hook).__congregationMap.traffic.visible);
  expect(drawn).toBeGreaterThan(500);
  expect(errors).toEqual([]);
});
