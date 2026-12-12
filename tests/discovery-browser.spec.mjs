import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { startCartServer } from "./helpers/cart-server.mjs";
import { mockFirebase } from "./helpers/firebase-auth.mjs";

let shop;
test.beforeAll(async () => {
  shop = await startCartServer();
});
test.afterAll(async () => {
  shop.close();
});

for (const javaScriptEnabled of [true, false]) {
  test(`Firebase email signup, sign-out and sign-in work with JavaScript ${javaScriptEnabled ? "enabled" : "disabled"}`, async ({ browser }) => {
    const firebase = mockFirebase();
    const firebaseShop = await startCartServer({ firebaseAuth: firebase.auth });
    const context = await browser.newContext({ javaScriptEnabled, viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    try {
      await page.goto(firebaseShop.origin + "/shop/products/products-1/");
      await page.getByRole("button", { name: "Save to wishlist" }).click();
      await expect(page.getByRole("button", { name: "Remove from wishlist" })).toBeVisible();
      await page.goto(firebaseShop.origin + "/account/");
      const register = page.locator('form[action="/api/commerce/shopper-register"]');
      const login = page.locator('form[action="/api/commerce/shopper-login"]');
      await register.getByLabel("Display name").fill("Firebase shopper");
      await register.getByLabel("Email address").fill("browser@example.com");
      await register.getByLabel("Choose a password (at least 6 characters)", { exact: true }).fill("six123");
      await register.getByRole("button").click();
      await expect(page.getByRole("heading", { name: "Firebase shopper" })).toBeVisible();
      await expect(page.locator(".profile-summary")).toContainText("browser@example.com");
      await page.getByRole("button", { name: "Sign out", exact: true }).click();
      await expect(login).toBeVisible();
      await login.getByLabel("Email address").fill("browser@example.com");
      await login.getByLabel("Password", { exact: true }).fill("wrong-password");
      await login.getByRole("button").click();
      await expect(page.getByText("The email or password is incorrect.", { exact: true })).toBeVisible();
      await login.getByLabel("Password", { exact: true }).fill("six123");
      await login.getByRole("button").click();
      await expect(page.getByRole("heading", { name: "Firebase shopper" })).toBeVisible();
      await page.getByRole("link", { name: "Open wishlist" }).click();
      await expect(page.locator(".shop-card-title")).toContainText("Long Sleeve Jacket");
      expect(firebase.calls.filter(call => call.url.includes("accounts:signUp"))).toHaveLength(1);
    } finally {
      await context.close();
      firebaseShop.close();
    }
  });
}

test("search suggestions support keyboard navigation and typo searches", async ({
  page,
}) => {
  await page.goto(shop.origin + "/");
  const search = page.getByRole("searchbox");
  await search.fill("headphnoes");
  const suggestions = page.getByRole("region", { name: "Search suggestions" });
  await expect(suggestions).toBeVisible();
  await expect(suggestions.getByRole("link").first()).toContainText(
    /headphone/i,
  );
  await search.press("ArrowDown");
  await expect(suggestions.getByRole("link").first()).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(search).toBeFocused();
  await expect(suggestions).toBeHidden();
  await search.press("Enter");
  await expect(page.locator(".catalog-card").first()).toContainText(
    /headphone/i,
  );
});

test("comparison, finder, history and zoom work at mobile widths", async ({
  page,
}) => {
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(shop.origin + "/shop/?category=electronics");
  await page.locator(".compare-control").first().getByRole("button").click();
  await expect(page.locator("[data-compare-count]")).toHaveText("(1)");
  await page.locator(".compare-control").nth(1).getByRole("button").click();
  await expect(page.locator("[data-compare-count]")).toHaveText("(2)");
  await page.goto(shop.origin + "/shop/compare/");
  await expect(page.getByRole("table")).toBeVisible();
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
  }
  await page.goto(shop.origin + "/shop/finder/");
  await page
    .getByRole("combobox", { name: "Department", exact: true })
    .selectOption("electronics");
  await page.getByLabel("Maximum demo price").fill("100");
  await page.getByRole("button", { name: "Find matching products" }).click();
  await expect(
    page.locator(".finder-results .catalog-card").first(),
  ).toBeVisible();
  await page.goto(shop.origin + "/shop/products/products-1/");
  await page.getByRole("link", { name: "Enlarge product photo" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();
  await page.goto(shop.origin + "/shop/recent/");
  await expect(
    page.locator('.shop-card-title a[href="/shop/products/products-1/"]'),
  ).toHaveCount(1);
  await page.getByRole("button", { name: "Clear browsing history" }).click();
  await expect(page.locator(".catalog-card")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("profiles and public reviews work with native forms and accessible pages", async ({
  browser,
}) => {
  const context = await browser.newContext({
    javaScriptEnabled: false,
    viewport: { width: 390, height: 844 },
  });
  const page = await context.newPage();
  try {
    await page.goto(shop.origin + "/account/");
    await page
      .getByLabel("Display name", { exact: true })
      .fill("Browser reviewer");
    await page
      .getByLabel("Choose a username", { exact: true })
      .fill("reviewer-browser");
    await page
      .getByLabel("Choose a password (12–128 characters)", { exact: true })
      .fill("browser-review-password");
    await page.getByRole("button", { name: "Create shopper profile" }).click();
    await expect(
      page.getByRole("heading", { name: "Browser reviewer" }),
    ).toBeVisible();
    await page.goto(shop.origin + "/shop/products/products-1/");
    await page
      .getByRole("combobox", { name: "Your rating", exact: true })
      .selectOption("4");
    await page
      .getByLabel("Your review", { exact: true })
      .fill("A useful review submitted through a native form.");
    await page.getByRole("button", { name: "Publish your review" }).click();
    await expect(page.locator(".shopper-review")).toContainText("native form");
    await page.locator(".compare-control").first().getByRole("button").click();
    await expect(
      page.locator(".compare-control").first().getByRole("button"),
    ).toHaveText("Remove from comparison");
  } finally {
    await context.close();
  }
});

test("new shopping pages have no accessibility violations or narrow-screen overflow", async ({
  page,
}) => {
  for (const path of [
    "/shop/",
    "/shop/finder/",
    "/shop/compare/",
    "/shop/recent/",
    "/account/",
    "/shop/products/products-1/",
  ]) {
    await page.goto(shop.origin + path);
    for (const width of [320, 390, 768, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
        path,
      ).toBeLessThanOrEqual(width);
    }
    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
      .analyze();
    expect(
      results.violations.map((v) => [v.id, v.nodes.map((n) => n.target)]),
      path,
    ).toEqual([]);
  }
});
