import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "e2e",
  // Slow CI runners need the margin: a page simulates centuries of history before most tests start.
  timeout: 180_000,
  // Each page simulates centuries of history at startup and searches routes for thousands of habitats in
  // a worker; parallel pages starve each other's CPU (and on CI share two cores), so run one at a time.
  workers: 1,
  // A shared CI runner sometimes stalls long enough to time a test out: try a failed test once more there.
  retries: process.env.CI ? 1 : 0,
  use: { baseURL: "http://localhost:5175" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: { command: "npm run dev", port: 5175, reuseExistingServer: true },
});
