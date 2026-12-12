import { defineConfig } from "@playwright/test";
const baseURL = process.env.MAVORA_TEST_URL || "http://127.0.0.1:8765";
export default defineConfig({
  testDir: "./tests",
  testMatch: ["browser.spec.mjs", "commerce-browser.spec.mjs", "reactbd-browser.spec.mjs", "discovery-browser.spec.mjs", "cart-interactions-browser.spec.mjs"],
  fullyParallel: false,
  workers: 1,
  use: {
    baseURL,
    browserName: "chromium",
    channel: "msedge",
    headless: true,
    colorScheme: "light",
  },
  webServer: {
    command: "npm run dev",
    // Readiness must not depend on the external catalog API being available.
    url: `${baseURL}/about/`,
    reuseExistingServer: true,
  },
  reporter: "list",
  outputDir: "test-results",
});
