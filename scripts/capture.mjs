import { chromium } from "@playwright/test";
import { mkdir } from "node:fs/promises";
// Screenshots are local evidence, not project files: .capture/ is ignored by Git.
await mkdir(".capture", { recursive: true });
const browser = await chromium.launch({ channel: "msedge", headless: true });
for (const [name, route, width, dark] of [
  ["home-desktop", "/", 1440, false],
  ["home-mobile", "/", 390, false],
  ["shop-desktop", "/shop/", 1440, false],
  ["shop-mobile", "/shop/", 390, false],
  ["about-mobile", "/about/", 390, false],
  ["help-mobile", "/contact/", 390, false],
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
  await page.setViewportSize({ width, height: await page.evaluate(() => document.documentElement.scrollHeight) });
  await page.waitForTimeout(200);
  await page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      ),
  );
  await page.screenshot({
    path: `.capture/${name}.png`,
    fullPage: false,
  });
  console.log(`Captured ${name}`);
  await page.close();
}
await browser.close();
