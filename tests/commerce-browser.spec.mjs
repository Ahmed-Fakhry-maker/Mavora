import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { readFile } from "node:fs/promises";
import { startCommerceServer, ids } from "./helpers/commerce-server.mjs";
let shop;
async function addToCart(page, button, javaScriptEnabled) {
  await Promise.all([
    javaScriptEnabled
      ? page.waitForResponse(response => response.url().endsWith("/api/commerce/cart-add") && response.request().method() === "POST")
      : page.waitForNavigation(),
    button.click(),
  ]);
  if (javaScriptEnabled) {
    await expect(button.locator("..").getByRole("status")).toContainText("Added to cart.");
    await expect(button).toBeEnabled();
  }
}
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

test("wishlist adds to cart and checkout rejects a changed review with and without JavaScript", async ({ browser }) => {
  test.setTimeout(90000);
  for (const javaScriptEnabled of [true, false]) {
    const local = await startCommerceServer();
    const context = await browser.newContext({ javaScriptEnabled, viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    await page.route("https://ecommerce.routemisr.com/**", route => route.abort());
    try {
      await page.goto(local.url + "/account/sign-in/");
      await page.getByLabel("Email", { exact: true }).fill("customer@example.test");
      await page.getByLabel("Password (at least 8 characters)", { exact: true }).fill("test-password");
      await page.getByRole("button", { name: "Sign in", exact: true }).click();
      await expect(page).toHaveURL(local.url + "/account/");
      await page.goto(`${local.url}/shop/products/${ids.product}/`);
      await Promise.all([page.waitForNavigation(), page.getByRole("button", { name: "Save to wishlist", exact: true }).click()]);
      await page.goto(local.url + "/wishlist/");
      await addToCart(page, page.getByRole("button", { name: "Add to cart", exact: true }), javaScriptEnabled);
      await expect(page).toHaveURL(local.url + "/wishlist/");
      expect(local.state.wishlist).toEqual([ids.product]);
      expect(local.state.cart[0].product._id).toBe(ids.product);
      await page.getByRole("navigation", { name: "Shop access", exact: true }).getByRole("link", { name: "Cart", exact: true }).click();
      await page.getByRole("link", { name: "Review checkout", exact: true }).click();
      const checkout = page.locator('form[action="/api/commerce/checkout"]');
      await expect(checkout.getByLabel("Street and delivery details")).toHaveCount(1);
      await checkout.getByLabel("Street and delivery details").fill("Test street");
      await checkout.getByLabel("Phone", { exact: true }).fill("01000000000");
      await checkout.getByLabel("City", { exact: true }).fill("Cairo");
      await checkout.getByLabel("Postal code").fill("12345");
      local.state.cart[0].count = 2;
      await checkout.getByRole("button", { name: /Place cash order|Continue with selected payment/ }).click();
      await expect(page.getByText(/Your cart quantities or prices changed/)).toBeVisible();
      expect(local.state.orders).toHaveLength(0);
      if (javaScriptEnabled) await page.getByRole("link", { name: "Review updated checkout" }).click();
      else await expect(page.getByLabel("Street and delivery details")).toHaveValue("Test street");
      await expect(page.locator(".shop-summary")).toContainText("× 2");
    } finally { await context.close(); await local.close(); }
  }
});

test("online checkout redirects once and returns to an unconfirmed status with and without JavaScript", async ({ browser }) => {
  for (const javaScriptEnabled of [true, false]) {
    const local = await startCommerceServer();
    const context = await browser.newContext({ javaScriptEnabled });
    const page = await context.newPage();
    await page.route("https://ecommerce.routemisr.com/**", route => route.abort());
    await page.route("https://checkout.stripe.com/**", route => route.fulfill({ contentType: "text/html", body: "<h1>Mock payment provider</h1>" }));
    try {
      await page.goto(local.url + "/account/sign-in/");
      await page.getByLabel("Email", { exact: true }).fill("customer@example.test");
      await page.getByLabel("Password (at least 8 characters)", { exact: true }).fill("test-password");
      await page.getByRole("button", { name: "Sign in", exact: true }).click();
      await expect(page).toHaveURL(local.url + "/account/");
      await page.goto(`${local.url}/shop/products/${ids.product}/`);
      await addToCart(page, page.getByRole("button", { name: "Add to cart", exact: true }), javaScriptEnabled);
      await expect(page).toHaveURL(`${local.url}/shop/products/${ids.product}/`);
      await page.getByRole("navigation", { name: "Shop access", exact: true }).getByRole("link", { name: "Cart", exact: true }).click();
      await page.getByRole("link", { name: "Review checkout", exact: true }).click();
      const checkout = page.locator('form[action="/api/commerce/checkout"]');
      await checkout.getByLabel("Street and delivery details").fill("Test street");
      await checkout.getByLabel("Phone", { exact: true }).fill("01000000000");
      await checkout.getByLabel("City", { exact: true }).fill("Cairo");
      await checkout.getByLabel("Payment method").selectOption("online");
      await checkout.getByRole("button", { name: /Continue to payment|Continue with selected payment/ }).click();
      await expect(page).toHaveURL(/^https:\/\/checkout.stripe.com\/c\//);
      await page.goto(local.url + "/allorders?success=true");
      await expect(page).toHaveURL(local.url + "/checkout/return/");
      await expect(page.getByText(/Returning from payment does not confirm success/)).toBeVisible();
      await expect(page.getByRole("link", { name: "Continue existing payment" })).toBeVisible();
      await page.goto(local.url + "/checkout/");
      await expect(page.locator('form[action="/api/commerce/checkout"]')).toHaveCount(0);
      expect(local.state.calls.filter(call => call.path.includes("checkout-session"))).toHaveLength(1);
      expect(local.state.orders).toHaveLength(0);
    } finally { await context.close(); await local.close(); }
  }
});

test("checkout applies saved addresses only on request and accepts changes for this order", async ({ browser }) => {
  test.setTimeout(90000);
  for (const javaScriptEnabled of [true, false]) {
    const local = await startCommerceServer();
    const product = local.state.products[0];
    local.state.cart = [{ product, count: 1, price: product.price }];
    const addresses = [
      { _id: ids.address, name: "Home", details: "Home street", city: "Cairo", phone: "01000000000" },
      { _id: ids.stranger, name: "Work", details: "Office street", city: "Giza", phone: "01100000000" },
    ];
    local.state.addresses = structuredClone(addresses);
    const context = await browser.newContext({ javaScriptEnabled, viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    await page.route("https://ecommerce.routemisr.com/**", route => route.abort());
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    try {
      await page.goto(local.url + "/account/sign-in/");
      await page.getByLabel("Email", { exact: true }).fill("customer@example.test");
      await page.getByLabel("Password (at least 8 characters)", { exact: true }).fill("test-password");
      await page.getByRole("button", { name: "Sign in", exact: true }).click();
      await expect(page).toHaveURL(local.url + "/account/");
      await page.goto(local.url + "/checkout/");
      const checkout = page.locator(".shop-checkout-form");
      const details = checkout.getByLabel("Street and delivery details");
      const postalCode = checkout.getByLabel("Postal code");
      const picker = page.getByLabel("Use a saved address");
      await expect(page.getByLabel("Saved address preview")).toContainText("Home street");
      await expect(details).toHaveValue("");
      await details.fill("Draft address");
      await postalCode.fill("99999");
      await picker.selectOption(ids.stranger);
      await expect(details).toHaveValue("Draft address");
      await expect(postalCode).toHaveValue("99999");
      if (javaScriptEnabled) await expect(page.getByLabel("Saved address preview")).toContainText("Office street");
      await page.getByRole("button", { name: "Apply saved address" }).click();
      await expect(details).toHaveValue("Office street");
      await expect(checkout.getByLabel("City", { exact: true })).toHaveValue("Giza");
      await expect(checkout.getByLabel("Phone", { exact: true })).toHaveValue("01100000000");
      await expect(postalCode).toHaveValue("");
      await details.fill("Changed for this order");
      await picker.selectOption(ids.address);
      await expect(details).toHaveValue("Changed for this order");
      await page.getByRole("link", { name: "Enter a different address" }).click();
      for (const name of ["details", "phone", "city", "postalCode"])
        await expect(checkout.locator(`[name="${name}"]`)).toHaveValue("");
      local.state.addresses = [];
      await page.reload();
      await expect(picker).toHaveCount(0);
      await expect(details).toHaveValue("");
      local.state.addressesUnavailable = true;
      await page.reload();
      await expect(page.getByText("Saved addresses could not be loaded. Enter your delivery details below.")).toBeVisible();
      await expect(details).toBeEditable();
      local.state.addresses = structuredClone(addresses);
      local.state.addressesUnavailable = false;
      await page.reload();
      await picker.selectOption(ids.stranger);
      await page.getByRole("button", { name: "Apply saved address" }).click();
      await expect(details).toHaveValue("Office street");
      await details.fill("Changed for this order");
      await postalCode.fill("12345");
      if (javaScriptEnabled) await page.screenshot({ path: "test-results/checkout-address-choice-mobile.png", fullPage: true });
      await checkout.getByRole("button", { name: /Place cash order|Continue with selected payment/ }).click();
      await expect(page).toHaveURL(local.url + "/account/orders/");
      expect(local.state.orders[0].shippingAddress).toEqual({ details: "Changed for this order", city: "Giza", phone: "01100000000", postalCode: "12345" });
      expect(local.state.addresses).toEqual(addresses);
      expect(errors).toEqual([]);
    } finally { await context.close(); await local.close(); }
  }
});

test("wishlist, checkout and expanded orders fit both themes and pass accessibility checks", async ({ page }) => {
  test.setTimeout(120000);
  const local = await startCommerceServer();
  const product = local.state.products[0];
  local.state.wishlist = [ids.product];
  local.state.cart = [{ product, count: 2, price: product.price }];
  local.state.addresses = [{ _id: ids.address, name: "Home", details: "Test street", city: "Cairo", phone: "01000000000" }];
  local.state.orders = [{ _id: ids.order, id: 7, user: ids.user, paymentMethodType: "cash", totalOrderPrice: product.price * 2,
    cartItems: [{ product, count: 2, price: product.price }], createdAt: "2026-12-10T12:00:00Z", shippingPrice: 0, taxPrice: 0,
    shippingAddress: { details: "Test street", city: "Cairo", phone: "01000000000", postalCode: "12345" } }];
  try {
    await page.goto(local.url + "/account/sign-in/");
    await page.getByLabel("Email", { exact: true }).fill("customer@example.test");
    await page.getByLabel("Password (at least 8 characters)", { exact: true }).fill("test-password");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page).toHaveURL(local.url + "/account/");
    for (const width of [1440, 390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      for (const theme of ["light", "dark"]) {
        for (const [route, label] of [["/wishlist/", "wishlist"], ["/checkout/", "checkout"], ["/account/orders/", "orders"]]) {
          await page.goto(local.url + route);
          await page.evaluate(theme => document.documentElement.dataset.theme = theme, theme);
          if (label === "orders") await page.getByText("View order details", { exact: true }).click();
          expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), `${label}, ${theme}, ${width}px`).toBe(false);
          if (width !== 320) {
            const result = await new AxeBuilder({ page }).analyze();
            expect(result.violations).toEqual([]);
            await page.screenshot({ path: `test-results/commerce-${label}-${theme}-${width}.png`, fullPage: true });
          }
        }
      }
    }
  } finally { await local.close(); }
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
      await expect(page.locator('a[href^="/laptops"], a[href^="/mobile-phones"], a[href^="/sample-laptops"], a[href^="/browse/mobile-phones"]')).toHaveCount(0);
      const primary = page.getByRole("navigation", { name: "Main", exact: true });
      await primary.getByRole("link", { name: "Shop", exact: true }).click();
      await expect(page).toHaveURL(shop.url + "/shop/");
      await expect(primary.getByRole("link", { name: "Shop", exact: true })).toHaveAttribute("aria-current", "page");
      await expect(page.locator('a[href^="/laptops"], a[href^="/mobile-phones"], a[href^="/sample-laptops"], a[href^="/browse/mobile-phones"]')).toHaveCount(0);
      await page.goto(shop.url + "/");
      await page.locator(".category-tile").filter({ hasText: "Electronics" }).click();
      await expect(page).toHaveURL(`${shop.url}/shop/?category=${shop.state.categories[1]._id}`);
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
      await expect(page).toHaveURL(`${shop.url}/shop/?category=${shop.state.categories[0]._id}`);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("Women's Fashion");
      expect(requests.some(url => url.includes("dummyjson") || url.endsWith("/data/products.json"))).toBe(false);
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
    } finally { await context.close(); }
  }
});

test("product cards add the selected item from home and Shop with or without JavaScript", async ({ browser }) => {
  for (const javaScriptEnabled of [true, false]) {
    shop.state.cart = [];
    const context = await browser.newContext({ javaScriptEnabled, viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    await page.route("https://ecommerce.routemisr.com/**", route => route.abort());
    try {
      await page.goto(shop.url + "/");
      await expect(page.locator(".shop-card-actions .button")).toHaveCount(6);
      await page.locator(".shop-card").first().getByRole("link", { name: "Add to cart", exact: true }).click();
      await expect(page).toHaveURL(/\/account\/sign-in\//);
      await page.getByLabel("Email", { exact: true }).fill("customer@example.test");
      await page.getByLabel("Password (at least 8 characters)", { exact: true }).fill("test-password");
      await page.getByRole("button", { name: "Sign in", exact: true }).click();
      await expect(page).toHaveURL(`${shop.url}/shop/products/${ids.product}/`);
      for (const route of ["/", "/shop/", "/shop/?sort=price&page=2"]) {
        await page.goto(shop.url + route);
        await expect(page.locator('.shop-card form[action="/api/commerce/cart-add"]')).toHaveCount(route === "/" ? 6 : route === "/shop/" ? 12 : 1);
        const card = page.locator(".shop-card").nth(route === "/shop/" ? 1 : 0);
        const productId = await card.locator('[name="productId"]').inputValue();
        const button = card.getByRole("button", { name: "Add to cart", exact: true });
        if (javaScriptEnabled) await page.evaluate(() => window.cartPageMarker = true);
        await addToCart(page, button, javaScriptEnabled);
        await expect(page).toHaveURL(shop.url + route);
        expect(shop.state.cart.some(line => line.product._id === productId)).toBe(true);
        if (javaScriptEnabled) {
          expect(await page.evaluate(() => window.cartPageMarker)).toBe(true);
          if (route === "/") {
            await addToCart(page, button, true);
            expect(shop.state.cart.find(line => line.product._id === productId).count).toBe(2);
            await card.screenshot({ path: "test-results/add-to-cart-mobile.png" });
            await page.setViewportSize({ width: 1440, height: 900 });
            await card.screenshot({ path: "test-results/add-to-cart-desktop.png" });
            await page.setViewportSize({ width: 390, height: 844 });
          }
        }
      }
      expect(shop.state.cart).toHaveLength(3);
      expect(shop.state.cart.reduce((total, line) => total + line.count, 0)).toBe(javaScriptEnabled ? 4 : 3);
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
      const headerAccount = page.getByRole("navigation", { name: "Shop access", exact: true }).getByRole("link", { name: "Test customer", exact: true });
      await expect(headerAccount).toHaveText("Test customer");
      await headerAccount.click();
      await expect(page).toHaveURL(`${shop.url}/account/`);
      await expect(page.getByLabel("Name", { exact: true })).toHaveValue("Test customer");
      await page.getByRole("navigation", { name: "Main", exact: true }).getByRole("link", { name: "About Mavora", exact: true }).click();
      await expect(headerAccount).toHaveText("Test customer");
      await headerAccount.click();
      await expect(page).toHaveURL(`${shop.url}/account/`);
      await page.goto(`${shop.url}/shop/products/${ids.product}/`);
      await Promise.all([page.waitForNavigation(), page.getByRole("button", { name: "Save to wishlist" }).click()]);
      await expect(page.locator(".shop-session")).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Sign out", exact: true })).toHaveCount(0);
      await headerAccount.click();
      await expect(page).toHaveURL(`${shop.url}/account/`);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("Your shop account");
      await expect(page.getByRole("button", { name: "Sign out", exact: true })).toBeVisible();
      await page.goto(`${shop.url}/shop/products/${ids.product}/`);
      await page.getByLabel("Your review").fill("Useful product details.");
      await page.getByRole("radio", { name: "4 stars", exact: true }).check();
      await Promise.all([page.waitForNavigation(), page.getByRole("button", { name: "Submit review" }).click()]);
      await expect(page.locator(".shop-review")).toContainText(
        "Useful product details.",
      );
      await addToCart(page, page.getByRole("button", { name: "Add to cart", exact: true }), javaScriptEnabled);
      await expect(page).toHaveURL(`${shop.url}/shop/products/${ids.product}/`);
      await page.getByRole("navigation", { name: "Shop access", exact: true }).getByRole("link", { name: "Cart", exact: true }).click();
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
      await page.getByLabel("Use a saved address").selectOption(ids.address);
      await page.getByRole("button", { name: "Apply saved address", exact: true }).click();
      const cash = page.locator('form[action="/api/commerce/checkout"]');
      await expect(cash.getByLabel("Street and delivery details")).toHaveValue("Test street");
      await expect(cash.getByLabel("Phone", { exact: true })).toHaveValue("01000000000");
      await expect(cash.getByLabel("City", { exact: true })).toHaveValue("Cairo");
      await cash.getByLabel("Postal code").fill("12345");
      await cash.getByRole("button", { name: /Place cash order|Continue with selected payment/ }).click();
      await expect(page).toHaveURL(`${shop.url}/account/orders/`);
      await expect(page.locator(".shop-row")).toContainText(
        "Payment due on delivery",
      );
      await expect(page.getByRole("status").filter({ hasText: "was received" })).toBeVisible();
      await page.getByText("View order details", { exact: true }).click();
      await expect(page.locator(".shop-order-details")).toContainText("Test street");
      await expect(page.locator(".shop-order-details")).toContainText("EGP");
      await expect(page.getByRole("button", { name: "Sign out", exact: true })).toHaveCount(0);
      await headerAccount.click();
      await expect(page).toHaveURL(`${shop.url}/account/`);
      await page.getByRole("button", { name: "Sign out" }).click();
      await expect(page).toHaveURL(`${shop.url}/account/sign-in/`);
      await expect(page.getByRole("navigation", { name: "Shop access", exact: true }).getByRole("link", { name: "Account", exact: true })).toBeVisible();
      await page.goto(shop.url + "/cart/");
      await expect(page).toHaveURL(/account\/sign-in/);
      expect(errors).toEqual([]);
    } finally {
      await context.close();
    }
  }
});

test("reviews retain provider content, dates and pagination and support owner edits without JavaScript", async ({ browser }) => {
  test.setTimeout(60000);
  const previous = shop.state.reviews;
  shop.state.reviews = Array.from({ length: 13 }, (_, i) => ({
    _id: i === 0 ? ids.review : `6428ebc6dc1175abc65ca1${String(i).padStart(2, "0")}`,
    product: ids.product,
    user: { _id: i === 0 ? ids.user : ids.stranger, name: i === 0 ? "Test customer" : "اسم عميل طويل لاختبار عرض المراجعات" },
    review: i === 0 ? 'First line.\n<script>alert("untrusted")</script>' : "Provider review content.",
    rating: i === 0 ? 4 : 3,
    createdAt: i === 0 ? "2026-12-01T12:00:00.000Z" : i === 1 ? "invalid" : undefined,
  }));
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.route("https://ecommerce.routemisr.com/**", route => route.abort());
  try {
    await page.goto(`${shop.url}/shop/products/${ids.product}/`);
    await expect(page.locator(".shop-review")).toHaveCount(12);
    await expect(page.locator(".shop-review time")).toHaveCount(1);
    await expect(page.locator(".shop-review time")).toHaveText("Dec 1, 2026");
    await expect(page.locator(".shop-review").first()).toContainText('<script>alert("untrusted")</script>');
    await expect(page.locator(".shop-review").first().getByRole("img", { name: "4 out of 5 stars" })).toBeVisible();
    await expect(page.locator(".review-provenance")).toContainText("has not verified");
    await page.getByRole("navigation", { name: "Review pages" }).getByRole("link", { name: "Next" }).click();
    await expect(page.locator(".shop-review")).toHaveCount(1);
    await page.getByRole("navigation", { name: "Review pages" }).getByRole("link", { name: "Previous" }).click();
    const visualContext = await browser.newContext();
    const visual = await visualContext.newPage();
    await visual.route("https://ecommerce.routemisr.com/**", route => route.abort());
    try {
      for (const theme of ["light", "dark"]) {
        for (const width of [1440, 390]) {
          await visual.setViewportSize({ width, height: 900 });
          await visual.goto(`${shop.url}/shop/products/${ids.product}/`);
          await visual.evaluate(theme => document.documentElement.dataset.theme = theme, theme);
          await expect(visual.locator(".shop-reviews")).toBeVisible();
          expect(await visual.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
          const scan = await new AxeBuilder({ page: visual }).include(".shop-reviews").analyze();
          expect(scan.violations).toEqual([]);
          await visual.locator(".shop-reviews").screenshot({ path: `test-results/reviews-${theme}-${width}.png` });
        }
      }
    } finally {
      await visualContext.close();
    }
    await page.goto(`${shop.url}/account/sign-in/?next=/shop/products/${ids.product}/`);
    await page.getByLabel("Email", { exact: true }).fill("customer@example.test");
    await page.getByLabel("Password (at least 8 characters)", { exact: true }).fill("test-password");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    const own = page.locator(".shop-review").first();
    await own.getByText("Edit your review", { exact: true }).click();
    await expect(own.getByRole("radio", { name: "4 stars", exact: true })).toBeChecked();
    await own.getByLabel("Review", { exact: true }).fill("Updated customer experience.\nSecond line.");
    await own.getByRole("radio", { name: "2 stars", exact: true }).check();
    await own.getByRole("button", { name: "Save review" }).click();
    await expect(page.locator(".shop-review").first()).toContainText("Updated customer experience.");
    await expect(page.locator(".shop-review").first().getByRole("img", { name: "2 out of 5 stars" })).toBeVisible();
    await page.locator(".shop-review").first().getByText("Edit your review", { exact: true }).click();
    await page.getByRole("button", { name: "Delete review" }).click();
    await expect(page.locator(".shop-review")).toHaveCount(12);
    await expect(page.getByText("Updated customer experience.")).toHaveCount(0);
  } finally {
    shop.state.reviews = previous;
    await context.close();
  }
});

test("filter removal preserves other choices and product thumbnails update the main view", async ({ page }) => {
  const category = shop.state.categories[0]._id;
  const brand = shop.state.products[0].brand._id;
  await page.goto(`${shop.url}/shop/?category=${category}&brand=${brand}&min=100&page=2`);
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
        "Shop",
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
          path: `test-results/route-${route === "/" ? "home" : route === "/shop/" ? "catalog" : route.startsWith("/shop/products/") ? "product" : "sign-in"}-${width}.png`,
          fullPage: true,
        });
      }
    }
  }
});
