import { defineConfig } from "@playwright/test";
// A dedicated port keeps tests away from a development server or another project.
const external = process.env.MAVORA_TEST_URL;
const port = Number(process.env.MAVORA_TEST_PORT || 8791);
const baseURL = external || `http://127.0.0.1:${port}`;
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
    // Moving elements make screenshots and contrast checks unreliable.
    contextOptions: { reducedMotion: "reduce" },
  },
  webServer: external ? undefined : {
    // Start the server directly: no file watcher or npm process tree to clean up.
    command: "node scripts/serve.mjs",
    env: { PORT: String(port), APP_ORIGIN: baseURL },
    // Readiness must not depend on the external catalog API being available.
    url: `${baseURL}/about/`,
    reuseExistingServer: false,
  },
  reporter: "list",
  outputDir: "test-results",
});
