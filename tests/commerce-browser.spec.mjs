import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { readFile } from "node:fs/promises";
import { startCommerceServer, ids } from "./helpers/commerce-server.mjs";
let shop;
test.beforeAll(async () => {
  shop = await startCommerceServer();
});
test.afterAll(async () => {
  await shop.close();
});
test.beforeEach(async ({ page }) => {
  const fallback = await readFile("public/images/shop-unavailable.svg", "utf8");
  await page.route("https://ecommerce.routemisr.com/**", (route) =>
    route.fulfill({ contentType: "image/svg+xml", body: fallback }),
  );
});

test("storefront categories drive native browsing, empty states and product breadcrumbs", async ({ browser }) => {
  for (const javaScriptEnabled of [true, false]) {
    const context = await browser.newContext({ javaScriptEnabled, viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    const requests = [];
    page.on("request", req => requests.push(req.url()));
    await page.route("https://ecommerce.routemisr.com/**", route => route.abort());
    try {
      await page.goto(shop.url + "/");
      await expect(page.getByRole("heading", { level: 1 })).toContainText("Everyday shopping.");
      await expect(page.locator(".category-tile")).toHaveCount(2);
      await page.locator(".category-tile").filter({ hasText: "Electronics" }).click();
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("Electronics");
      await expect(page.getByText("No products in Electronics right now")).toBeVisible();
      await page.getByRole("navigation", { name: "Product categories" }).getByRole("link", { name: "Women's Fashion", exact: true }).click();
      await expect(page.locator(".shop-card")).toHaveCount(12);
      await expect(page.getByLabel("Category", { exact: true })).toHaveValue(shop.state.categories[0]._id);
      await page.getByRole("navigation", { name: "Shop pages", exact: true }).getByRole("link", { name: "Next", exact: true }).click();
      await expect(page.locator(".shop-card")).toHaveCount(1);
      await page.reload();
      await expect(page.getByRole("navigation", { name: "Product categories" }).getByRole("link", { name: "Women's Fashion", exact: true })).toHaveAttribute("aria-current", "page");
      await page.locator(".shop-card").getByRole("link", { name: "View product", exact: true }).click();
      await page.getByRole("navigation", { name: "Breadcrumb", exact: true }).getByRole("link", { name: "Women's Fashion", exact: true }).click();
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("Women's Fashion");
      expect(requests.some(url => url.includes("dummyjson") || url.endsWith("/data/products.json"))).toBe(false);
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
    } finally { await context.close(); }
  }
});

test("shop browse, account, saved data, cart, cash checkout and reviews work through native forms", async ({
  browser,
}) => {
  test.setTimeout(90000);
  for (const javaScriptEnabled of [true, false]) {
    shop.state.cart = [];
    shop.state.orders = [];
    shop.state.wishlist = [];
    shop.state.addresses = [];
    shop.state.reviews = [];
    const context = await browser.newContext({ javaScriptEnabled });
    const page = await context.newPage();
    await page.route("https://ecommerce.routemisr.com/**", (route) =>
      route.abort(),
    );
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    try {
      await page.goto(shop.url + "/shop/");
      await expect(page.locator(".shop-card")).toHaveCount(12);
      await page
        .getByRole("navigation", { name: "Shop pages", exact: true })
        .getByRole("link", { name: "Next", exact: true })
        .click();
      await expect(page.locator(".shop-card")).toHaveCount(1);
      await page.getByLabel("Search products").fill("Woman");
      await page.getByRole("button", { name: "Apply filters" }).click();
      await expect(page).not.toHaveURL(/page=2/);
      await page
        .getByRole("link", { name: "View product", exact: true })
        .click();
      await page
        .getByRole("link", { name: "Sign in to save or add to cart" })
        .click();
      await page
        .getByLabel("Email", { exact: true })
        .fill("customer@example.test");
      await page
        .getByLabel("Password (at least 8 characters)", { exact: true })
        .fill("test-password");
      await page.getByRole("button", { name: "Sign in", exact: true }).click();
      await expect(page).toHaveURL(`${shop.url}/shop/products/${ids.product}/`);
      await Promise.all([page.waitForNavigation(), page.getByRole("button", { name: "Save to wishlist" }).click()]);
      await expect(page.locator(".shop-session")).toContainText(
        "Test customer",
      );
      await page.getByLabel("Your review").fill("Useful product details.");
      await page.getByLabel("Rating (1–5)", { exact: true }).fill("4");
      await Promise.all([page.waitForNavigation(), page.getByRole("button", { name: "Submit review" }).click()]);
      await expect(page.locator(".shop-review")).toContainText(
        "Useful product details.",
      );
      await page
        .getByRole("button", { name: "Add to cart", exact: true })
        .click();
      await expect(page).toHaveURL(`${shop.url}/cart/`);
      await page.getByLabel("Quantity", { exact: true }).fill("2");
      await Promise.all([page.waitForNavigation(), page.getByRole("button", { name: "Update quantity" }).click()]);
      await expect(page.getByLabel("Quantity", { exact: true })).toHaveValue(
        "2",
      );
      await page.getByLabel("Coupon code").fill("TEST");
      await Promise.all([page.waitForNavigation(), page.getByRole("button", { name: "Apply coupon" }).click()]);
      await expect(page.locator(".shop-summary")).toContainText("100");
      await page
        .getByRole("navigation", { name: "Shop", exact: true })
        .getByRole("link", { name: "Addresses" })
        .click();
      await page.getByLabel("Address name").fill("Home");
      await page.getByLabel("Street and delivery details").fill("Test street");
      await page.getByLabel("City", { exact: true }).fill("Cairo");
      await page.getByLabel("Phone", { exact: true }).fill("01000000000");
      await Promise.all([page.waitForNavigation(), page.getByRole("button", { name: "Save address" }).click()]);
      await expect(page.locator(".shop-row")).toContainText("Test street");
      await page.goto(shop.url + "/checkout/");
      const cash = page.locator('form[action="/api/commerce/order-cash"]');
      await cash.getByLabel("Street and delivery details").fill("Test street");
      await cash.getByLabel("Phone", { exact: true }).fill("01000000000");
      await cash.getByLabel("City", { exact: true }).fill("Cairo");
      await cash.getByLabel("Postal code").fill("12345");
      await cash.getByRole("button", { name: "Place cash order" }).click();
      await expect(page).toHaveURL(`${shop.url}/account/orders/`);
      await expect(page.locator(".shop-row")).toContainText(
        "Payment due on delivery",
      );
      await page.getByRole("button", { name: "Sign out" }).click();
      await expect(page).toHaveURL(`${shop.url}/account/sign-in/`);
      await page.goto(shop.url + "/cart/");
      await expect(page).toHaveURL(/account\/sign-in/);
      expect(errors).toEqual([]);
    } finally {
      await context.close();
    }
  }
});

test("filter removal preserves other choices and product thumbnails update the main view", async ({ page }) => {
  const category = shop.state.categories[0]._id;
  const brand = shop.state.products[0].brand._id;
  await page.goto(`${shop.url}/browse/?category=${category}&brand=${brand}&min=100&page=2`);
  await page.getByRole("link", { name: "Remove Min: 100 filter", exact: true }).click();
  const url = new URL(page.url());
  expect(url.searchParams.get("category")).toBe(category);
  expect(url.searchParams.get("brand")).toBe(brand);
  expect(url.searchParams.has("min")).toBe(false);
  expect(url.searchParams.has("page")).toBe(false);
  await expect(page.locator(".shop-card")).toHaveCount(12);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await expect(page.locator(".filter-disclosure")).not.toHaveAttribute("open", "");
  await page.locator(".filter-disclosure summary").click();
  await expect(page.getByLabel("Brand", { exact: true })).toBeVisible();
  await page.goto(`${shop.url}/shop/products/${ids.product}/`);
  const view = page.locator("[data-gallery-view]").nth(1);
  const source = await view.getAttribute("href");
  await view.click();
  await expect(view).toHaveAttribute("aria-current", "true");
  await expect(page.locator(".shop-main-image")).toHaveAttribute("src", source);
  expect(page.url()).toContain(`/shop/products/${ids.product}/`);
  expect(source).toMatch(/^https:\/\/ecommerce\.routemisr\.com\//);
});

test("default capability gates explain unavailable search and accounts", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const gated = await startCommerceServer({ keywordSearchEnabled: false, accountsEnabled: false, currency: null });
  try {
    await page.goto(gated.url + "/shop/");
    await expect(page.getByLabel("Search products")).toHaveCount(0);
    await page.locator(".filter-disclosure summary").click();
    await expect(page.getByText("Browse by category, brand or price. Product keyword search is currently unavailable.")).toBeVisible();
    await expect(page.locator(".shop-card").first()).toContainText("currency unconfirmed");
    expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
    await page.screenshot({ path: "test-results/route-default-390.png", fullPage: true });
    await page.getByRole("navigation", { name: "Shop access", exact: true }).getByRole("link", { name: "Account", exact: true }).click();
    await expect(page.locator("main h1")).toHaveText("Shop accounts are unavailable");
    await expect(page.getByRole("navigation", { name: "Shop access", exact: true }).getByRole("link", { name: "Account", exact: true })).toHaveAttribute("aria-current", "page");
  } finally { await gated.close(); }
});

test("shop surfaces fit desktop and mobile, retain navigation, and pass accessibility checks", async ({
  page,
}) => {
  shop.state.cart = [];
  shop.state.orders = [];
  for (const width of [1440, 1024, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    for (const route of [
      "/",
      "/browse/",
      "/shop/",
      `/shop/products/${ids.product}/`,
      "/account/sign-in/",
    ]) {
      await page.goto(shop.url + route);
      await expect(page.locator("main h1")).toHaveCount(1);
      const primary = page.getByRole("navigation", {
        name: "Main",
        exact: true,
      });
      await expect(primary.getByRole("link")).toHaveText([
        "Browse",
        "About Mavora",
        "Help & contact",
      ]);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth > innerWidth,
        ),
      ).toBe(false);
      if (width === 1440 || width === 390) {
        const results = await new AxeBuilder({ page }).analyze();
        expect(results.violations).toEqual([]);
        await page.screenshot({
          path: `test-results/route-${route === "/" ? "home" : route === "/browse/" ? "browse" : route === "/shop/" ? "catalog" : route.startsWith("/shop/products/") ? "product" : "sign-in"}-${width}.png`,
          fullPage: true,
        });
      }
    }
  }
});
