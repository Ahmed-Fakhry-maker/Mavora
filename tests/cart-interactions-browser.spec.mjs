import { test, expect } from "@playwright/test";
import { scan } from "./helpers/axe.mjs";
import { startCartServer } from "./helpers/cart-server.mjs";

let server;
test.beforeAll(async () => { server = await startCartServer(); });
test.afterAll(() => server.close());

async function seedCart(page, sizes = ["S", "M"]) {
  await page.goto(server.origin + "/cart/");
  const response = await page.request.get(server.origin + "/api/commerce/session");
  const { csrf } = await response.json();
  for (const size of sizes) {
    const added = await page.request.post(server.origin + "/api/commerce/cart-add", {
      headers: { origin: server.origin, accept: "application/json" },
      data: { _csrf: csrf, productId: "products-1", size },
    });
    expect(added.ok()).toBeTruthy();
  }
  await page.reload();
}

test("updates totals, removes and restores individual sizes without navigation on desktop and mobile", async ({ page }) => {
  await seedCart(page);
  await page.evaluate(() => { window.cartDocumentMarker = "same-document"; });
  const small = page.locator('[data-cart-product="products-1"][data-cart-size="S"]');
  await small.getByRole("spinbutton", { name: "Quantity" }).fill("2");
  await small.getByRole("button", { name: "Update quantity" }).click();
  await expect(small.locator("[data-cart-line-total]")).toHaveText("$270.00");
  await expect(page.locator("[data-cart-total]")).toHaveText("$405.00");
  await expect(page.locator("[data-cart-count]")).toHaveText("3");
  await expect(page.locator("[data-cart-feedback]")).toContainText("Quantity updated.");
  await expect(small.getByRole("button", { name: "Update quantity" })).toBeFocused();
  expect(await page.evaluate(() => window.cartDocumentMarker)).toBe("same-document");

  await page.setViewportSize({ width: 390, height: 844 });
  await small.getByRole("button", { name: "Remove item" }).click();
  await expect(small).toHaveCount(0);
  await expect(page.locator("[data-cart-total]")).toHaveText("$135.00");
  await expect(page.locator("[data-cart-count]")).toHaveText("1");
  const undo = page.getByRole("button", { name: "Undo removal" });
  await expect(undo).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(small.getByRole("spinbutton", { name: "Quantity" })).toHaveValue("2");
  await expect(page.locator("[data-cart-total]")).toHaveText("$405.00");
  await expect(page.locator("[data-cart-count]")).toHaveText("3");
  expect(await page.evaluate(() => window.cartDocumentMarker)).toBe("same-document");
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
  expect(await scan(page)).toEqual([]);
  await page.getByRole("button", { name: "Empty cart" }).click();
  await expect(page.getByRole("heading", { name: "Your cart is empty" })).toBeVisible();
  await expect(page.locator("[data-cart-count]")).toHaveText("0");
});

test("a form that gets no answer stops after 20 seconds and is never sent again", async ({ page }) => {
  await page.clock.install();
  await page.goto(server.origin + "/shop/products/products-1/");
  let sent = 0;
  await page.route("**/api/commerce/cart-add", () => { sent++; }); // Never answered.
  await page.getByRole("radio", { name: "S", exact: true }).check();
  const button = page.getByRole("button", { name: "Add to cart" }).first();
  await button.click();
  const status = page.locator(".commerce-form", { has: button }).getByRole("status");
  await page.clock.runFor(19000);
  await expect(status).toHaveText("Submitting…");
  await page.clock.runFor(2000);
  await expect(status).toContainText("Reload this page");
  await expect(button).toBeDisabled();
  await page.clock.runFor(60000);
  expect(sent).toBe(1);
});

test("adding an item confirms it and links to the cart", async ({ page }) => {
  await page.goto(server.origin + "/shop/products/products-1/");
  await page.getByRole("radio", { name: "S", exact: true }).check();
  const add = page.locator('.catalog-actions [action="/api/commerce/cart-add"]');
  await add.getByRole("button", { name: "Add to cart" }).click();
  await expect(add.getByRole("status")).toContainText("Added to cart.");
  await expect(add.getByRole("link", { name: "View cart" })).toHaveAttribute("href", "/cart/");
  await expect(page.locator("[data-cart-count]")).toHaveText("1");
  await expect(add.getByRole("button", { name: "Add to cart" })).toBeEnabled();
});

test("stock errors remain editable; uncertain requests block retries and preserve displayed totals", async ({ page }) => {
  await seedCart(page, ["S"]);
  const quantity = page.getByRole("spinbutton", { name: "Quantity" });
  const update = page.getByRole("button", { name: "Update quantity" });
  await quantity.fill(String(server.catalog.get("products-1").quantity + 1));
  await update.click();
  await expect(page.locator('[action="/api/commerce/cart-quantity"] [role="status"]')).toContainText("stock");
  await expect(quantity).toBeEnabled();
  await expect(update).toBeEnabled();
  await expect(page.locator("[data-cart-total]")).toHaveText("$135.00");
  await quantity.fill("2");
  let attempts = 0;
  await page.route("**/api/commerce/cart-quantity", async route => { attempts++; await route.abort(); });
  await update.click();
  await expect(page.locator('[action="/api/commerce/cart-quantity"] [role="status"]')).toContainText("not confirmed");
  await expect(update).toBeDisabled();
  await expect(quantity).toBeDisabled();
  await expect(page.locator("[data-cart-total]")).toHaveText("$135.00");
  expect(attempts).toBe(1);
});

test("undo expires accessibly and last-item removal can be restored inline", async ({ page }) => {
  await page.clock.install();
  await seedCart(page, ["S"]);
  await page.getByRole("button", { name: "Remove item" }).click();
  await expect(page.getByRole("heading", { name: "Your cart is empty" })).toBeVisible();
  await page.getByRole("button", { name: "Undo removal" }).click();
  await expect(page.locator(".shop-cart-row")).toHaveCount(1);
  await page.getByRole("button", { name: "Remove item" }).click();
  await expect(page.getByRole("button", { name: "Undo removal" })).toBeVisible();
  await page.clock.fastForward(61000);
  await expect(page.getByRole("button", { name: "Undo removal" })).toHaveCount(0);
  await expect(page.locator("[data-cart-undo]")).toContainText("undo period has ended");
  await expect(page.locator("[data-cart-feedback]")).toBeFocused();
});

test("quantity updates, removal and undo work using native forms without JavaScript", async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  try {
    await seedCart(page, ["S"]);
    await page.getByRole("spinbutton", { name: "Quantity" }).fill("2");
    await page.getByRole("button", { name: "Update quantity" }).click();
    await expect(page.locator("[data-cart-total]")).toHaveText("$270.00");
    await page.getByRole("button", { name: "Remove item" }).click();
    await expect(page.getByRole("heading", { name: "Your cart is empty" })).toBeVisible();
    await page.getByRole("button", { name: "Undo removal" }).click();
    await expect(page.getByRole("spinbutton", { name: "Quantity" })).toHaveValue("2");
    await expect(page.locator("[data-cart-total]")).toHaveText("$270.00");
  } finally { await context.close(); }
});
