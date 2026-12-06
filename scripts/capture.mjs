import { chromium } from "@playwright/test";
import { mkdir } from "node:fs/promises";
await mkdir("docs/verification", { recursive: true });
const browser = await chromium.launch({ channel: "msedge", headless: true });
for (const [name, route, width, dark] of [
  ["home-desktop", "/", 1440, false],
  ["home-mobile", "/", 390, false],
  ["catalog-desktop", "/laptops/", 1440, false],
  ["catalog-mobile", "/laptops/", 390, false],
  ["expanded-laptops-desktop", "/laptops/", 1440, false],
  ["expanded-laptops-mobile", "/laptops/", 390, false],
  ["phones-desktop", "/mobile-phones/", 1440, false],
  ["phones-mobile", "/mobile-phones/", 390, false],
  ["phone-detail-mobile", "/mobile-phones/apple-iphone-13-pro/", 390, false],
  ["product-mobile", "/laptops/apple-macbook-pro-14/", 390, false],
  ["compare-mobile", "/compare/?ids=78,82,79", 390, false],
  ["home-dark", "/", 1440, true],
]) {
  if (process.argv.length > 2 && !process.argv.slice(2).includes(name)) continue;
  const page = await browser.newPage({
    viewport: { width, height: width < 600 ? 844 : 1000 },
    colorScheme: dark ? "dark" : "light",
    reducedMotion: "reduce",
  });
  await page.goto(`http://127.0.0.1:8765${route}`);
  await page.waitForLoadState('networkidle');
  await page.waitForFunction(() => document.fonts.status === "loaded");
  await page.evaluate(() =>
    document
      .querySelectorAll("img")
      .forEach((image) => (image.loading = "eager")),
  );
  if (route.includes("compare"))
    await page.locator(".comparison-table").waitFor();
  await page.waitForFunction(() =>
    [...document.images].every(
      (image) => image.complete && image.naturalWidth > 0,
    ),
  );
  await page.evaluate(() => Promise.all([...document.images].map(image => image.decode())));
  for (const image of await page.locator('img').all()) {
    if (!(await image.isVisible())) continue;
    await image.scrollIntoViewIfNeeded();
    await page.waitForTimeout(80);
  }
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.evaluate(() => document.querySelectorAll('.comparison-table-wrap').forEach(region => region.scrollLeft = 0));
  await page.setViewportSize({ width, height: await page.evaluate(() => document.documentElement.scrollHeight) });
  await page.waitForTimeout(200);
  if (route.includes("laptops") && !route.includes("apple-"))
    await page.waitForFunction(
      () =>
        !document
          .querySelector("[data-api-status]")
          ?.textContent.includes("Checking"),
      { timeout: 15000 },
    );
  await page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      ),
  );
  await page.screenshot({
    path: `docs/verification/${name}.png`,
    fullPage: false,
  });
  console.log(`Captured ${name}`);
  await page.close();
}
await browser.close();
