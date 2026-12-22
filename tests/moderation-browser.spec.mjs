import { test, expect } from "@playwright/test";
import { scan } from "./helpers/axe.mjs";
import { startCartServer } from "./helpers/cart-server.mjs";
import { fakeAuth } from "./helpers/stores.mjs";

const productId = "products-1";
const firebaseAuth = fakeAuth({
  authenticate: async (action, { email }) => ({ uid: email, projectId: "test", email, name: email.split("@")[0], emailVerified: true }),
});
let shop;
test.beforeEach(async () => { shop = await startCartServer({ firebaseAuth, moderators: ["moderator@example.com"] }); });
test.afterEach(() => shop.close());

async function signedIn(browser, email, options = {}) {
  const { post } = await shop.shopper();
  const response = await post("shopper-login", { email, password: "secret1" });
  const [name, value] = response.headers.get("set-cookie").split(";")[0].split("=");
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce", ...options });
  await context.addCookies([{ name, value, url: shop.origin }]);
  return context.newPage();
}
async function publish(browser, text) {
  const page = await signedIn(browser, "author@example.com");
  await page.goto(`${shop.origin}/shop/products/${productId}/`);
  await page.getByLabel("Your review", { exact: true }).fill(text);
  await page.getByRole("button", { name: "Publish your review" }).click();
  await expect(page.locator(".shopper-review")).toContainText(text);
  return page;
}

for (const javaScriptEnabled of [true, false]) {
  test(`reporting, hiding and restoring a review work by keyboard with JavaScript ${javaScriptEnabled ? "enabled" : "disabled"}`, async ({ browser }) => {
    const author = await publish(browser, "A review somebody objects to.");
    const reader = await signedIn(browser, "reader@example.com", { javaScriptEnabled });
    await reader.goto(`${shop.origin}/shop/products/${productId}/`);
    const summary = reader.locator(".review-report summary");
    await expect(summary).toHaveText("Report the review by author");
    await summary.focus();
    await reader.keyboard.press("Enter");
    await reader.getByLabel("What is wrong with it?").selectOption({ label: "Offensive or abusive" });
    await reader.getByRole("button", { name: "Send report" }).press("Enter");
    await expect(reader.getByText("You reported this review.")).toBeVisible();

    const moderator = await signedIn(browser, "moderator@example.com", { javaScriptEnabled });
    await moderator.goto(shop.origin + "/account/");
    await moderator.getByRole("link", { name: "Moderate reviews (1)" }).click();
    await expect(moderator.getByRole("heading", { name: "Reported reviews (1)" })).toBeVisible();
    await expect(moderator.getByLabel("Reason to hide it")).toHaveValue("abuse");
    await moderator.getByRole("button", { name: "Hide review" }).press("Enter");
    await expect(moderator.getByRole("heading", { name: "Reported reviews (0)" })).toBeVisible();

    await reader.reload();
    await expect(reader.locator(".shopper-review")).toHaveCount(0);
    await author.reload();
    await expect(author.getByText(/A moderator hid your review: Offensive or abusive/)).toBeVisible();

    await moderator.getByRole("button", { name: "Restore review" }).press("Enter");
    await expect(moderator.getByText("No reviews are hidden.")).toBeVisible();
    await reader.reload();
    await expect(reader.locator(".shopper-review")).toContainText("A review somebody objects to.");
    for (const page of [author, reader, moderator]) await page.context().close();
  });
}

test("the moderation page and report form are accessible and fit narrow screens in both themes", async ({ browser }) => {
  const long = "Unbroken".repeat(40);
  const author = await publish(browser, `A long word: ${long}`);
  const reader = await signedIn(browser, "reader@example.com");
  const post = async (page, action, body) => page.evaluate(async ([name, fields]) => {
    const { csrf } = await (await fetch("/api/commerce/session")).json();
    return (await fetch(`/api/commerce/${name}`, { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify({ _csrf: csrf, ...fields }) })).status;
  }, [action, body]);
  await reader.goto(`${shop.origin}/shop/products/${productId}/`);
  const [{ id: reviewId, createdAt: seen }] = await shop.store.reviews(productId);
  const moderator = await signedIn(browser, "moderator@example.com");
  await moderator.goto(shop.origin + "/account/moderation/");
  // One hidden review, and one that waits for a decision.
  expect(await post(moderator, "moderate-hide", { productId, reviewId, seen, reason: "spam" })).toBe(200);
  expect(await post(author, "shopper-review", { productId: "products-2", rating: 2, review: `Another long word: ${long}` })).toBe(200);
  const [other] = await shop.store.reviews("products-2");
  expect(await post(reader, "shopper-review-report", { productId: "products-2", reviewId: other.id, reason: "other" })).toBe(200);

  const pages = [
    [moderator, "/account/moderation/"], [moderator, "/account/"],
    [author, `/shop/products/${productId}/`], [await signedIn(browser, "third@example.com"), "/shop/products/products-2/"],
  ];
  for (const [page, path] of pages) {
    for (const theme of ["light", "dark"]) {
      await page.goto(shop.origin + path);
      await page.evaluate((value) => { document.documentElement.dataset.theme = value; }, theme);
      for (const details of await page.locator(".review-report").all()) await details.evaluate((node) => { node.open = true; });
      for (const width of [320, 768, 1280]) {
        await page.setViewportSize({ width, height: 900 });
        expect(await page.evaluate(() => document.documentElement.scrollWidth), `${path} at ${width}`).toBeLessThanOrEqual(width);
      }
      expect(await scan(page, "main"), `${path} ${theme}`).toEqual([]);
      if (process.env.MAVORA_SCREENSHOTS)
        for (const width of [320, 1280]) {
          await page.setViewportSize({ width, height: 900 });
          await page.locator(path.includes("products") ? "#reviews" : "main").screenshot({ path: `${process.env.MAVORA_SCREENSHOTS}/${path.replaceAll("/", "_")}-${theme}-${width}.png` });
        }
    }
  }
  for (const page of new Set(pages.map(([page]) => page).concat(reader))) await page.context().close();
});
