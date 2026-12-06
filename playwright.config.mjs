import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./tests",
  testMatch: "browser.spec.mjs",
  fullyParallel: false,
  workers: 1,
  use: {
    baseURL: "http://127.0.0.1:8765",
    browserName: "chromium",
    channel: "msedge",
    headless: true,
    colorScheme: "light",
  },
  webServer: {
    command: "npm run dev",
    url: "http://127.0.0.1:8765",
    reuseExistingServer: true,
  },
  reporter: "list",
  outputDir: "test-results",
});
