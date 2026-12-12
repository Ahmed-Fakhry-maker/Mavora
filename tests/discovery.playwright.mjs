import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: ".",
  testMatch: "discovery-browser.spec.mjs",
  workers: 1,
  use: {
    browserName: "chromium",
    channel: "msedge",
    headless: true,
    colorScheme: "light",
  },
  reporter: "list",
  outputDir: "../test-results/discovery",
});
