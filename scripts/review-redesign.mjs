import { chromium } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { mkdir, writeFile, readFile } from "node:fs/promises";

const base = process.env.MAVORA_TEST_URL || "http://127.0.0.1:8770";
const out = ".impeccable/review";
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ channel: "msedge", headless: true });
const remaining = process.argv.includes("--remaining");
const only = process.env.MAVORA_REVIEW_ONLY?.split(",");
const report = remaining || only ? JSON.parse(await readFile(`${out}/report.json`, "utf8")).filter(r => only ? !only.includes(r.name) : !r.theme && r.name !== "archive") : [];
try {
  const probe = await browser.newPage();
  await probe.goto(base);
  const product = await probe.locator(".shop-card-title a").first().getAttribute("href");
  const category = await probe.locator(".category-tile").first().getAttribute("href");
  await probe.close();
  for (const [name, route] of [["home", "/"], ["browse", "/browse/"], ["category", category], ["product", product], ["about", "/about/"], ["help", "/contact/"], ["account", "/account/"], ["archive", "/sample-laptops/"]]) {
    if (remaining && name !== "archive") continue;
    if (only && !only.includes(name)) continue;
    for (const width of [1440, 390]) {
      const context = await browser.newContext({ viewport: { width, height: width === 390 ? 844 : 1000 }, reducedMotion: "reduce" });
      const page = await context.newPage();
      const errors = [];
      page.on("pageerror", error => errors.push(error.message));
      const response = await page.goto(base + route);
      await page.evaluate(async () => {
        await document.fonts.ready;
        document.querySelectorAll("img").forEach(i => i.loading = "eager");
        await Promise.race([Promise.all([...document.images].map(i => i.decode().catch(() => {}))), new Promise(resolve => setTimeout(resolve, 10000))]);
        window.scrollTo(0, 0);
      });
      const scan = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
      const state = await page.evaluate(() => ({
        overflow: document.documentElement.scrollWidth > innerWidth,
        headings: [...document.querySelectorAll("main h1")].map(h => h.textContent),
        brokenImages: [...document.images].filter(i => !i.naturalWidth).map(i => i.src),
        fallbackImages: [...document.images].filter(i => i.src.includes("shop-unavailable")).length,
      }));
      const file = `${out}/${name}-${width}.png`;
      await page.screenshot({ path: file, fullPage: true });
      if (name === "home") await page.screenshot({ path: `${out}/${width === 1440 ? "desktop" : "mobile"}.png`, fullPage: true });
      report.push({ name, route, width, status: response.status(), ...state, errors, violations: scan.violations.map(v => ({ id: v.id, impact: v.impact, targets: v.nodes.map(n => n.target) })) });
      console.log(JSON.stringify(report.at(-1)));
      await context.close();
    }
  }
  // Smaller and intermediate widths, plus the alternate theme, in this same inspection pass.
  for (const width of [320, 768, 1024]) {
    if (only) continue;
    const page = await browser.newPage({ viewport: { width, height: 900 }, reducedMotion: "reduce" });
    for (const route of ["/", "/browse/", product, "/contact/", "/privacy/"]) {
      await page.goto(base + route);
      report.push({ route, width, overflow: await page.evaluate(() => document.documentElement.scrollWidth > innerWidth) });
    }
    await page.close();
  }
  const darkContext = await browser.newContext({ viewport: { width: 1440, height: 1000 }, colorScheme: "dark", reducedMotion: "reduce" });
  const dark = await darkContext.newPage();
  for (const [name, route] of [["home", "/"], ["browse", "/browse/"], ["product", product]]) {
    if (only && !only.includes(name)) continue;
    await dark.goto(base + route);
    await dark.evaluate(async () => {
      await document.fonts.ready;
      document.querySelectorAll("img").forEach(i => i.loading = "eager");
      await Promise.race([Promise.all([...document.images].map(i => i.decode().catch(() => {}))), new Promise(resolve => setTimeout(resolve, 10000))]);
      window.scrollTo(0, 0);
    });
    const scan = await new AxeBuilder({ page: dark }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
    report.push({ name, theme: "dark", violations: scan.violations.map(v => ({ id: v.id, targets: v.nodes.map(n => n.target) })) });
    await dark.screenshot({ path: `${out}/${name}-dark.png`, fullPage: true });
  }
  await darkContext.close();
} finally {
  await writeFile(`${out}/report.json`, JSON.stringify(report, null, 2));
  await browser.close();
}
