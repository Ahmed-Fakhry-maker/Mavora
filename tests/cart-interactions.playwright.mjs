import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: ".",
  testMatch: ["cart-interactions-browser.spec.mjs", "account-browser.spec.mjs"],
  workers: 1,
  use: { browserName: "chromium", channel: "msedge", headless: true, colorScheme: "light", contextOptions: { reducedMotion: "reduce" } },
  reporter: "list",
  outputDir: "../test-results/cart-interactions",
});
