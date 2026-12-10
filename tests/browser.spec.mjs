import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

test("retired device routes and data are unavailable in the running application", async ({ page, request }) => {
  const requests = [];
  page.on("request", req => requests.push(req.url()));
  for (const path of [
    "/sample-laptops/", "/laptops/", "/laptops/apple-macbook-pro-14/",
    "/mobile-phones/", "/mobile-phones/apple-iphone-13-pro/",
    "/browse/mobile-phones/", "/browse/mobile-phones/compare/",
    "/search/", "/sample-search/", "/compare/", "/devices/", "/guides/",
  ]) {
    const response = await page.goto(path);
    expect(response.status(), path).toBe(404);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("This page took a different path.");
    await expect(page.locator(".device-archive, .shortlist-bar, [data-product-id]")).toHaveCount(0);
  }
  for (const path of ["/data/products.json", "/scripts/api.js", "/scripts/laptop-tabs.js", "/api/laptops/example"]) {
    expect((await request.get(path)).status(), path).toBe(404);
  }
  expect(requests.some(url => /dummyjson|techspecs|\/data\/products\.json/i.test(url))).toBe(false);
});

test("public support pages retain responsive navigation, theme and accessibility", async ({ page }) => {
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    for (const path of ["/about/", "/contact/", "/privacy/"]) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await expect(page.locator(".device-archive, .shortlist-bar")).toHaveCount(0);
      await expect(page.locator('a[href^="/laptops"], a[href^="/mobile-phones"], a[href^="/sample-laptops"], a[href^="/browse/mobile-phones"]')).toHaveCount(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
    }
  }
  await page.getByRole("button", { name: "Switch to dark theme" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  const accessibility = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
  expect(accessibility.violations).toEqual([]);
  expect(errors).toEqual([]);
});

test("help navigation opens the selected answer and direct links retain the answer", async ({ page }) => {
  await page.goto("/contact/");
  await page.getByRole("navigation", { name: "On this page" }).getByRole("link", { name: "Can I place an order?" }).click();
  await expect(page.locator("#orders")).toHaveAttribute("open", "");
  await expect(page).toHaveURL(/#orders$/);
  await page.reload();
  await expect(page.locator("#orders")).toHaveAttribute("open", "");
});
