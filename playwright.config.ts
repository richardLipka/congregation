import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "e2e",
  // Pages simulate centuries of history and route searches on two shared CI cores: allow for starvation.
  timeout: 180_000,
  // Each page simulates 600 years of history at startup; more parallel pages starve each other's CPU.
  workers: 2,
  use: { baseURL: "http://localhost:5175" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: { command: "npm run dev", port: 5175, reuseExistingServer: true },
});
