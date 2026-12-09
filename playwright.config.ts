import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "e2e",
  timeout: 120_000,
  // Each page simulates 600 years of history at startup; more parallel pages starve each other's CPU.
  workers: 2,
  use: { baseURL: "http://localhost:5175" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: { command: "npm run dev", port: 5175, reuseExistingServer: true },
});
