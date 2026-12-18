import { expect, test } from "@playwright/test";

type State = {
  day: number;
  owner: Int32Array;
  pop: Float32Array;
  ships: { id: number; at: number }[];
  polities: { id: number; capital: number; members: number }[];
};
type Hook = {
  __congregation: {
    store: { set(p: object): void };
    live: { status: string; day: number; state: State | null } | null;
    clock: { t: number };
  };
  __congregationMap: { overview(): void; distance: number; pitch: number; traffic: { visible: number } };
};

type ContactHook = {
  __congregation: {
    contacts: { list(): { id: number; inRange: boolean; distance: number; arrive: number }[] };
  };
};
type CrewHook = { __congregation: { company: { hands: { person: number }[] } } };

/** The live world of year 800 (the engine restored from its keyframe): map, habitat society, chronicle. */
test("live world: realms on the map, a habitat's society and market, the chronicle", async ({ page }) => {
  // The default world's record (about 50 MB) loads and its engine restores in a headless browser that
  // draws 10,000 habitats in software: slow on busy runners.
  test.setTimeout(480_000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/?year=800");
  // Headless browsers draw the map in software: without orbit lines and traffic it stays responsive.
  await page.waitForFunction(() => !!(window as unknown as Hook).__congregation);
  await page.evaluate(() =>
    (window as unknown as Hook).__congregation.store.set({ showOrbits: false, showTraffic: false }),
  );
  await page.waitForFunction(() => !!(window as unknown as Hook).__congregation.live?.state, null, {
    timeout: 300_000,
  });
  await expect(page.getByTestId("history-progress")).toBeHidden();

  // Realms on the map, with a legend of the great powers.
  await page.getByTestId("map-polity").click();
  await expect(page.getByTestId("map-legend")).toContainText("Other polities");
  await page.getByTestId("map-standing").click();
  await expect(page.getByTestId("map-legend")).toContainText("Unwelcome");
  await page.getByTestId("map-plague").click();
  await expect(page.getByTestId("map-legend")).toContainText("Recovered");

  // The capital of the largest realm: its realm, ruler, standing, indices, market and fortunes.
  await page.evaluate(() => {
    const g = (window as unknown as Hook).__congregation;
    const p = [...g.live!.state!.polities].sort((a, b) => b.members - a.members)[0]!;
    g.store.set({ selected: p.capital, paused: true });
  });
  await expect(page.getByTestId("polity-name")).not.toBeEmpty();
  await expect(page.getByTestId("head")).not.toBeEmpty();
  await expect(page.getByTestId("standing")).toContainText("trust");
  await expect(page.getByTestId("indices")).toContainText("Prosperity");
  await expect(page.getByTestId("indices")).toContainText("Industry");
  await expect(page.getByTestId("market")).toContainText("Sells cheap");
  await page.getByTestId("market-all").click();
  await expect(page.getByTestId("market")).toContainText("Exotics");
  await expect(page.getByTestId("market")).toContainText("Ship parts");
  await expect(page.getByTestId("fortunes")).toBeVisible();

  // Chronicle: realms, wars, factions, epidemics, merchants, timeline and history, up to today.
  await page.getByTestId("open-chronicle").click();
  await expect(page.getByTestId("polities")).toContainText("Habitats");
  await page.getByTestId("tab-wars").click();
  await expect(page.getByTestId("wars")).toContainText("War");
  await page.getByTestId("tab-factions").click();
  await expect(page.getByTestId("factions")).toContainText("Cause");
  await page.getByTestId("tab-plagues").click();
  await expect(page.getByTestId("plagues")).toContainText("Lethality");
  await page.getByTestId("tab-merchants").click();
  await expect(page.getByTestId("merchants-table")).toContainText("Ledger");
  await page.getByTestId("tab-events").click();
  await expect(page.getByTestId("events").locator("li").first()).toBeVisible();
  await page.getByTestId("tab-timeline").click();
  await expect(page.getByTestId("chart-population")).toBeVisible();
  await page.getByTestId("history-slider").fill("400");
  await expect(page.getByTestId("history-view-year")).toHaveText("400");
  await expect(page.getByTestId("map-legend")).toContainText("As in year 400");
  await page.getByTestId("history-slider").fill("800");
  await expect(page.getByTestId("history-view-year")).toHaveText("now");
  await page.screenshot({ path: "test-results/chronicle.png" });
  await page.keyboard.press("h");

  // The ship's company: named hands who are people of the world, signing on in port, the news.
  await page.evaluate(() => (window as unknown as Hook).__congregation.store.set({ selected: null }));
  await page.getByTestId("open-crew").click();
  await expect(page.getByTestId("crew-panel")).toBeVisible();
  await expect(page.getByTestId("crew-hand")).toHaveCount(8);
  await expect(page.getByTestId("crew-working")).toContainText("sail 100 %");
  await page.waitForFunction(() =>
    (window as unknown as CrewHook).__congregation.company.hands.every((h) => h.person >= 0),
  );
  // The berths are full: pay one off, sign another on.
  await page.getByTestId("crew-tab-hire").click();
  await page.getByTestId("crew-hire-0").click();
  await expect(page.getByTestId("crew-panel")).toContainText("no free berth");
  await page.getByTestId("crew-tab-crew").click();
  await page.getByTestId("crew-hand").first().getByRole("button", { name: "pay off" }).click();
  await expect(page.getByTestId("crew-hand")).toHaveCount(7);
  await page.getByTestId("crew-tab-hire").click();
  await page.getByTestId("crew-hire-0").click();
  await page.getByTestId("crew-tab-crew").click();
  await expect(page.getByTestId("crew-hand")).toHaveCount(8);
  await expect(page.getByTestId("crew-log")).toContainText("signs on");
  // A hand's past, drawn from the chronicle: their life, ties and goal.
  await page.getByTestId("crew-hand").first().getByRole("button").first().click();
  await expect(page.getByTestId("crew-life-text")).toContainText("Born");
  await expect(page.getByTestId("crew-goal")).toContainText("Wants");
  await expect(page.getByTestId("crew-loyalty")).toContainText("Trust in the captain");
  await page.screenshot({ path: "test-results/crew-life.png" });
  await page.waitForFunction(() =>
    (window as unknown as CrewHook).__congregation.company.hands.every((h) => h.person >= 0),
  );
  await page.getByTestId("crew-tab-augur").click();
  await expect(page.getByTestId("crew-augur")).toContainText(/augur/i);
  await page.getByTestId("crew-tab-news").click();
  await expect(page.getByTestId("crew-news").locator("li").first()).toBeVisible();
  await page.screenshot({ path: "test-results/crew.png" });
  await page.getByTestId("crew-close").click();

  // The people of the port, drawn from its record: a life, a round for the talkers, an errand.
  await page.getByTestId("open-port").click();
  await expect(page.getByTestId("port-person").first()).toBeVisible();
  await expect(page.getByTestId("port-panel")).toContainText("Harbourmaster");
  await page.getByTestId("port-person-0").click();
  await expect(page.getByTestId("port-life")).toContainText("Trust in you");
  await page.getByTestId("port-round").click();
  await expect(page.getByTestId("port-msg")).toContainText("round");
  await page.screenshot({ path: "test-results/port.png" });
  await page.getByTestId("port-close").click();

  // Other sunjammers on the instruments: target one and plan a flyby past it.
  await page.getByTestId("open-contacts").click();
  await expect(page.getByTestId("contact-row").first()).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("contacts-table")).toContainText("Unknown sunjammer");
  // A ship near by with a long way still to sail, so that the window for a flyby is wide.
  const pick = await page.evaluate(() => {
    const g = (window as unknown as ContactHook).__congregation;
    const near = g.contacts
      .list()
      .slice(0, 60)
      .filter((c) => c.inRange && c.distance < 0.3 * 1.496e11);
    return near.sort((a, b) => b.arrive - a.arrive)[0]!.id;
  });
  await page.getByTestId(`contact-target-${pick}`).click();
  await expect(page.getByTestId("ship-contact")).toContainText("unknown sunjammer");
  await page.getByTestId("contact-intercept").click();
  await expect(page.getByTestId("nav-contact")).toContainText("unknown sunjammer");
  await page.getByTestId("nav-goal").selectOption("flyby");
  await expect(page.getByTestId("routes")).toContainText("✓ pass", { timeout: 120_000 });
  await page.screenshot({ path: "test-results/intercept.png" });
  await page.getByTestId("engage").first().click();
  await expect(page.getByTestId("autopilot")).toContainText("pass the unknown sunjammer");

  // Merchant sunjammers and railgun food in flight on the map.
  await page.evaluate(() => {
    const w = window as unknown as Hook;
    w.__congregation.store.set({ selected: null, showTraffic: true, mapMode: "polity" });
    w.__congregationMap.overview();
    w.__congregationMap.distance = 2.5e11;
    w.__congregationMap.pitch = 0.5;
  });
  await page.waitForTimeout(2000);
  const drawn = await page.evaluate(() => (window as unknown as Hook).__congregationMap.traffic.visible);
  expect(drawn).toBeGreaterThan(50);
  // Only the merchants the captain knows of (and railgun food) are drawn.
  const unknownDrawn = await page.evaluate(() => {
    const w = window as unknown as Hook & { __congregationMap: { traffic: { drawn: { ship?: number }[] } } };
    const known = (w.__congregation as unknown as { contacts: { ids(): Set<number> } }).contacts.ids();
    return w.__congregationMap.traffic.drawn.filter((v) => v.ship !== undefined && !known.has(v.ship)).length;
  });
  expect(unknownDrawn).toBe(0);
  await page.screenshot({ path: "test-results/political-map.png" });

  // A merchant ship's panel.
  await page.evaluate(() => {
    const g = (window as unknown as Hook).__congregation;
    // A ship the captain knows by name (unnamed sails show only what the instruments give).
    const c = (g as unknown as { contacts: { of(id: number): { named: boolean } | undefined } }).contacts;
    const ship = g.live!.state!.ships.find((s) => s.at < 0 && c.of(s.id)?.named !== false)!;
    g.store.set({ selected: null, selectedShip: ship.id });
  });
  await expect(page.getByTestId("ship-panel")).toContainText("Merchant sunjammer");
  await expect(page.getByTestId("ship-panel")).toContainText("Sailing");
  await expect(page.getByTestId("ship-cargo")).not.toBeEmpty();
  await expect(page.getByTestId("ship-captain")).toContainText("Captain");
  await expect(page.getByTestId("ship-wear")).toContainText("sound");
  expect(errors).toEqual([]);
});

/** The clock waits for the world: at the highest warp it never runs ahead of the engine. */
test("the clock waits for the live engine", async ({ page }) => {
  test.setTimeout(480_000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/?year=800");
  await page.waitForFunction(
    () => (window as unknown as Hook).__congregation.live?.status === "ready",
    null,
    {
      timeout: 300_000,
    },
  );
  // Highest warp for a few seconds.
  await page.keyboard.press("Escape");
  for (let k = 0; k < 12; k++) await page.keyboard.press(".");
  await page.waitForTimeout(4000);
  const r = await page.evaluate(() => {
    const g = (window as unknown as Hook).__congregation;
    return { clockDay: g.clock.t / 86400 + Math.round(800 * 365.25), engineDay: g.live!.day };
  });
  expect(r.clockDay).toBeLessThanOrEqual(r.engineDay + 2.01);
  expect(r.engineDay).toBeGreaterThan(Math.round(800 * 365.25) + 2);
  expect(errors).toEqual([]);
});
