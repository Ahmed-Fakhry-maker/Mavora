import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

test("ReactBD shopping across mobile and desktop", async ({ page }) => {
  test.setTimeout(120000);
  await page.goto("/");
  await expect(page.getByRole("searchbox")).toBeVisible();
  for (const width of [320, 390, 768, 820, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
  }
  await page.getByRole("searchbox").fill("Yellow Hoodie");
  await page.getByRole("searchbox").press("Enter");
  await expect(page.locator(".catalog-card")).toHaveCount(1);
  await page.getByRole("link", { name: "Choose size" }).click();
  await page.getByRole("button", { name: "Save to wishlist" }).click();
  await expect(
    page.getByRole("button", { name: "Remove from wishlist" }),
  ).toBeVisible();
  await page.getByRole("radio", { name: "M", exact: true }).check();
  await page
    .locator(".catalog-actions")
    .getByRole("button", { name: "Add to cart" })
    .click();
  await expect(page.locator("[data-cart-count]")).toHaveText("1");
  await page.getByRole("link", { name: "Cart 1 items", exact: true }).click();
  await expect(page.locator(".shop-cart-row")).toContainText("Size M");
  await page.getByRole("link", { name: "Review demo order" }).click();
  await page.getByRole("button", { name: "Place demo order" }).click();
  await expect(page.locator(".demo-order")).toContainText("Yellow Hoodie");
  await page
    .getByRole("navigation", { name: "Shop access" })
    .getByRole("link", { name: "Wishlist" })
    .click();
  await expect(page.locator(".catalog-card")).toHaveCount(1);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/shop/?category=electronics");
  await page.getByRole("link", { name: "Audio 4", exact: true }).click();
  await expect(page.locator(".catalog-card")).toHaveCount(4);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
  const result = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
    .analyze();
  expect(
    result.violations.map((v) => [v.id, v.nodes.map((n) => n.target)]),
  ).toEqual([]);
});
