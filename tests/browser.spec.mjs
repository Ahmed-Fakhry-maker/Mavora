import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { once } from "node:events";
import { createDevicePageHandler } from "../scripts/live-devices.mjs";
import { TechSpecsError } from "../scripts/techspecs.mjs";
import { createLaptopPageHandler } from "../scripts/laptops.mjs";
import { mkdir } from "node:fs/promises";
import { selectProducts, paginateProducts, catalogStatus } from "../src/scripts/search.js";
const products = JSON.parse(readFileSync("src/data/products.json", "utf8"));
const laptops = products.filter(product => product.category === "laptops");
const phones = products.filter(product => product.category === "mobile-phones");
const visibleNames = (collection, state = {}) => paginateProducts(collection, state).items.map(product => product.name);

test("category pagination covers 100 products, remembers URLs and resets filters", async ({ page, browser, baseURL }) => {
  test.setTimeout(90000);
  for (const [route, category] of [["/sample-laptops/", "laptops"], ["/browse/mobile-phones/", "mobile-phones"]]) {
    await page.goto(route);
    await expect(page.locator("[data-api-status]")).toContainText("updated");
    const seen = new Set();
    const pager = page.locator(".catalog-pagination");
    for (let number = 1; number <= 9; number++) {
      await expect(page.locator(".product-card:visible")).toHaveCount(number === 9 ? 4 : 12);
      await expect(pager.locator('[aria-current="page"]')).toHaveText(String(number));
      const ids = await page.locator(".product-card:visible").evaluateAll(cards => cards.map(card => card.dataset.productId));
      for (const id of ids) { expect(seen.has(id)).toBe(false); seen.add(id); }
      if (number < 9) await pager.getByRole("link", { name: "Next", exact: true }).click();
    }
    expect(seen.size).toBe(100);
    await expect(pager.getByRole("link", { name: "Next", exact: true })).toHaveCount(0);
    await page.reload();
    await expect(page.locator(".product-card:visible")).toHaveCount(4);
    await pager.getByRole("link", { name: "Previous", exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`${route}\\?page=8$`));
    await page.goBack();
    await expect(pager.locator('[aria-current="page"]')).toHaveText("9");
    await page.getByLabel("Brand", { exact: true }).selectOption("Apple");
    await expect(page).not.toHaveURL(/page=/);
    const collection = products.filter(product => product.category === category);
    await expect(page.locator(".product-card:visible h3")).toHaveText(visibleNames(collection, { brand: "Apple" }));
    await page.locator(".reset-filters").click();
    await pager.getByRole("link", { name: "Page 2", exact: true }).click();
    const add = page.locator(".product-card:visible [data-add]").first();
    const id = await add.getAttribute("data-add");
    await add.click();
    await pager.getByRole("link", { name: "Page 1", exact: true }).click();
    await expect(page.locator(`.shortlist-item [data-remove="${id}"]`)).toBeVisible();
    await page.locator("[data-clear-shortlist]").click();
    await page.getByRole("navigation", { name: "Browse categories" }).getByRole("link", { name: category === "laptops" ? "Mobile phones" : "Laptops", exact: true }).click();
    await expect(page.locator('.catalog-pagination [aria-current="page"]')).toHaveText("1");
  }
  const context = await browser.newContext({ javaScriptEnabled: false });
  try {
    const fallback = await context.newPage();
    await fallback.goto(`${baseURL}/browse/mobile-phones/?page=9`);
    await expect(fallback.locator(".product-card:visible")).toHaveCount(4);
    await fallback.locator(".catalog-pagination").getByRole("link", { name: "Previous", exact: true }).click();
    await expect(fallback.locator(".product-card:visible")).toHaveCount(12);
    await fallback.getByLabel("Brand", { exact: true }).selectOption("Apple");
    await fallback.getByRole("button", { name: "Apply filters", exact: true }).click();
    await expect(fallback).not.toHaveURL(/page=/);
    await expect(fallback.locator(".product-card:visible h3")).toHaveText(visibleNames(phones, { brand: "Apple" }));
  } finally { await context.close(); }
});

test("page content stays within its route with and without JavaScript", async ({ browser, baseURL }) => {
  for (const javaScriptEnabled of [true, false]) {
    const context = await browser.newContext({ javaScriptEnabled, baseURL });
    try {
      const page = await context.newPage();
      const errors = [];
      page.on("pageerror", error => errors.push(error.message));
      for (const width of [1440, 390]) {
        await page.setViewportSize({ width, height: 900 });
        for (const route of ["/", "/about/", "/contact/", "/privacy/", "/404.html"]) {
          await page.goto(route);
          await expect(page.locator("main h1")).toHaveCount(1);
          await expect(page.locator("main .browse-navigation")).toHaveCount(0);
          await expect(page.getByRole("search", { name: "All devices", exact: true })).toHaveCount(0);
        }
        await page.goto("/sample-laptops/");
        const primary = page.getByRole("navigation", { name: "Main", exact: true });
        for (const [name, heading] of [["About Mavora", "A good find for every day."], ["Help & contact", "A useful place to start."]]) {
          await primary.getByRole("link", { name, exact: true }).click();
          await expect(primary.getByRole("link", { name, exact: true })).toHaveAttribute("aria-current", "page");
          await expect(page.locator("main h1")).toHaveText(heading);
          await expect(page.locator("main .browse-navigation, main .product-card")).toHaveCount(0);
          expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
          if (javaScriptEnabled) {
            await page.screenshot({ path: `test-results/isolated-${name === "About Mavora" ? "about" : "contact"}-${width}.png` });
          }
        }
        await primary.getByRole("link", { name: "Browse", exact: true }).click();
        await expect(page).toHaveURL(/\/browse\/$/);
        await expect(page.locator("main .browse-navigation")).toHaveCount(0);
        await expect(page.locator("main .commerce-page")).toBeVisible();
        await page.goBack();
        await expect(page.locator("main h1")).toHaveText("A useful place to start.");
        await expect(page.locator("main .browse-navigation, main .product-card")).toHaveCount(0);
      }
      expect(errors).toEqual([]);
    } finally {
      await context.close();
    }
  }
});

test("category tabs show 12 of 100 product cards on desktop and mobile", async ({ page }) => {
  const categories = page.getByRole("navigation", { name: "Browse categories" });
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/sample-laptops/");
    for (const [category, noun] of [["Laptops", "laptops"], ["Mobile phones", "phones"], ["Laptops", "laptops"]]) {
      await categories.getByRole("link", { name: category, exact: true }).click();
      await expect(page.locator(".product-card:visible")).toHaveCount(12);
      await expect(page.locator("#catalog-status")).toHaveText(`Showing 1–12 of 100 ${noun}`);
      await page.locator(".product-card:visible").last().scrollIntoViewIfNeeded();
      await expect(page.locator(".product-card:visible").last()).toBeInViewport();
      expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
    }
    await expect(page.getByRole("navigation", { name: "Browse pages" }).getByRole("link")).toHaveText(["Laptop collection", "All phones", "Compare devices", "Buying guides"]);
    await page.screenshot({ path: `test-results/browse-12-laptops-${width}.png`, fullPage: true });
  }
});

test("Browse groups related pages by device category and keeps phone comparison context", async ({ page, browser }) => {
  await page.goto("/browse/mobile-phones/");
  const categories = page.getByRole("navigation", { name: "Browse categories" });
  const sections = page.getByRole("navigation", { name: "Browse pages" });
  await expect(categories.getByRole("link", { name: "Mobile phones", exact: true })).toHaveAttribute("aria-current", "page");
  await expect(sections.getByRole("link")).toHaveText(["Laptop collection", "All phones", "Compare devices", "Buying guides"]);
  await expect(page.locator(".product-card:visible")).toHaveCount(12);
  await page.locator(".catalog-toolbar").getByRole("searchbox").fill("Samsung");
  await expect(page.locator(".product-card:visible h3")).toHaveText(visibleNames(phones, { q: "Samsung" }));
  await page.reload();
  await expect(page.locator(".catalog-toolbar").getByRole("searchbox")).toHaveValue("Samsung");
  await page.locator(".reset-filters").click();
  await page.locator('[data-add="123"]').click();
  await page.locator("[data-compare-link]").click();
  await expect(page).toHaveURL(/\/browse\/mobile-phones\/compare\/\?ids=123$/);
  await page.getByRole("button", { name: "Remove iPhone 13 Pro from comparison" }).click();
  await expect(page).toHaveURL(/\/browse\/mobile-phones\/compare\/\?ids=$/);
  await expect(categories.getByRole("link", { name: "Mobile phones", exact: true })).toHaveAttribute("aria-current", "page");
  await page.getByRole("navigation", { name: "Browse pages" }).getByRole("link", { name: "All phones", exact: true }).click();
  await page.evaluate(async () => {
    document.querySelectorAll("img").forEach(image => image.loading = "eager");
    await Promise.all([...document.images].map(image => image.decode()));
  });
  for (const theme of ["light", "dark"]) {
    await page.evaluate(theme => document.documentElement.dataset.theme = theme, theme);
    for (const width of [1440, 1024, 768, 390, 320]) {
      await page.setViewportSize({ width, height: width < 600 ? 844 : 1000 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
      if ([1440, 390].includes(width)) {
        await mkdir(".impeccable/review", { recursive: true });
        // Rasterize the full catalog in the viewport; some Chromium captures
        // leave decoded offscreen images blank when using fullPage alone.
        for (const image of await page.locator(".product-image:visible img").all()) {
          await image.scrollIntoViewIfNeeded();
          await page.waitForTimeout(80);
        }
        await page.evaluate(() => window.scrollTo(0, 0));
        await page.setViewportSize({ width, height: await page.evaluate(() => document.documentElement.scrollHeight) });
        await page.waitForTimeout(200);
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        await page.screenshot({ path: `.impeccable/review/browse-phones-${theme}-${width}.png` });
        await page.setViewportSize({ width, height: width < 600 ? 844 : 1000 });
      }
    }
    expect((await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze()).violations).toEqual([]);
  }
  await page.goto("/guides/");
  await expect(categories.getByRole("link", { name: "Laptops", exact: true })).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("navigation", { name: "Browse pages" }).getByRole("link", { name: "Buying guides", exact: true })).toHaveAttribute("aria-current", "page");
  const noJS = await browser.newContext({ javaScriptEnabled: false });
  try {
    const fallback = await noJS.newPage();
    await fallback.goto(new URL("/browse/mobile-phones/", page.url()).href);
    await expect(fallback.getByRole("navigation", { name: "Browse categories" }).getByRole("link", { name: "Laptops", exact: true })).toHaveAttribute("href", "/sample-laptops/");
    await fallback.getByRole("navigation", { name: "Browse categories" }).getByRole("link", { name: "Laptops", exact: true }).click();
    await expect(fallback.locator(".product-card:visible")).toHaveCount(12);
  } finally { await noJS.close(); }
});

test("laptop tabs keep full records on one page, support keyboard selection and resume bulk retrieval", async ({ page, baseURL, browser }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const ids = ["111111111111111111111111", "222222222222222222222222", "333333333333333333333333"];
  const calls = new Map();
  const records = ids.map((id, index) => ({ Product: { id, Model: `Synthetic laptop ${index + 1}`, Brand: "Test Brand", Category: "Laptops", Version: `TEST-${index + 1}` } }));
  const handler = createLaptopPageHandler({
    list: async () => ({ status: "success", total_results: 3, page: 0, total_pages: 1, data: records }),
    search: async () => ({ status: "success", total_results: 3, page: 0, total_pages: 1, data: records }),
    details: async id => {
      const count = (calls.get(id) || 0) + 1; calls.set(id, count);
      if (id === ids[2] && count === 1) throw new TechSpecsError("Synthetic quota", 429);
      return { status: "success", data: { _id: id, Product: records[ids.indexOf(id)].Product,
        Inside: { RAM: { Capacity: "16 GB", Unknown: null } }, Metadata: { Source: "Synthetic fixture" },
        Accessories: [{ Name: "Test adapter" }], HasTouchscreen: false } };
    },
  });
  const server = createServer(async (request, response) => {
    if (await handler(request, response)) return;
    const asset = await fetch(new URL(request.url, baseURL));
    response.writeHead(asset.status, { "Content-Type": asset.headers.get("content-type") || "text/plain" });
    response.end(Buffer.from(await asset.arrayBuffer()));
  });
  server.listen(0, "127.0.0.1"); await once(server, "listening");
  const origin = `http://127.0.0.1:${server.address().port}`;
  try {
    await page.goto(`${origin}/laptops/`);
    await expect(page).toHaveTitle("Laptop configurations and full specifications | Mavora");
    await expect(page.getByRole("navigation", { name: "Browse categories" }).getByRole("link", { name: "Laptops", exact: true })).toHaveAttribute("aria-current", "page");
    const tabs = page.getByRole("tab");
    await expect(tabs).toHaveCount(3);
    await expect(page.locator(".laptop-tab img")).toHaveCount(3);
    await expect(page.getByRole("tabpanel", { name: /Synthetic laptop 1/ })).toContainText("16 GB");
    await tabs.nth(0).focus(); await page.keyboard.press("ArrowRight");
    await expect(tabs.nth(1)).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(tabs.nth(1)).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("tabpanel", { name: /Synthetic laptop 2/ })).toContainText("Synthetic fixture");
    await expect(tabs.nth(1).locator(".laptop-tab-name")).toHaveText("Synthetic laptop 2");
    await expect(tabs.nth(1).locator("img")).toBeVisible();
    await expect(tabs.nth(1).locator("img")).toHaveJSProperty("complete", true);
    expect(page.url()).toContain(`/laptops/?id=${ids[1]}`);
    await page.getByRole("button", { name: "Retrieve all specifications on this page" }).click();
    await expect(page.locator("[data-laptop-progress]")).toContainText("API request limit reached");
    await expect(page.locator("[data-laptop-progress]")).toContainText("2 of 3");
    await page.getByRole("button", { name: "Retrieve all specifications on this page" }).click();
    await expect(page.locator("[data-laptop-progress]")).toContainText("3 of 3");
    expect(calls.get(ids[0])).toBe(1); expect(calls.get(ids[1])).toBe(1);
    await tabs.nth(0).click();
    for (const theme of ["light", "dark"]) {
      await page.evaluate(theme => document.documentElement.dataset.theme = theme, theme);
      for (const width of [1440, 1024, 768, 390, 320]) {
        await page.setViewportSize({ width, height: width < 600 ? 844 : 1000 });
        expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
        if (theme === "light" && [1440,390].includes(width)) {
          await mkdir(".impeccable/review", { recursive: true });
          await page.screenshot({ path: `.impeccable/review/laptop-${width}.png`, fullPage: true });
        }
      }
      expect((await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze()).violations).toEqual([]);
    }
    const noJS = await browser.newContext({ javaScriptEnabled: false });
    const fallback = await noJS.newPage();
    await fallback.goto(`${origin}/laptops/?id=${ids[0]}`);
    await expect(fallback.locator(".laptop-panel:visible")).toContainText("Test adapter");
    await noJS.close();
  } finally { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
});

test("live device form, specifications, quota recovery and responsive themes", async ({ page, baseURL }) => {
  const id = "111111111111111111111111";
  // Deliberately synthetic data; browser regressions never spend provider quota.
  const handler = createDevicePageHandler({
    search: async ({ query, category, page }) => {
      if (query === "quota") throw new TechSpecsError("private upstream message", 429);
      return { status: "success", page, total_pages: 1, total_results: query === "missing" ? 0 : 1,
        data: query === "missing" ? [] : [{ Product: { id, Model: "Synthetic Test Device", Brand: "Test Brand", Category: category, Version: "TEST-1" } }] };
    },
    details: async () => ({ status: "success", data: { _id: id,
      Product: { Model: "Synthetic Test Device", Brand: "Test Brand", Category: "Laptops", Version: "TEST-1" },
      Inside: { RAM: { Capacity: "16 GB" } } } }),
  });
  const server = createServer(async (request, response) => {
    if (await handler(request, response)) return;
    const asset = await fetch(new URL(request.url, baseURL));
    response.writeHead(asset.status, { "Content-Type": asset.headers.get("content-type") || "text/plain" });
    response.end(Buffer.from(await asset.arrayBuffer()));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const origin = `http://127.0.0.1:${server.address().port}`;
    await page.goto(`${origin}/devices/`);
    await page.getByLabel("Device name").fill("Synthetic Test Device");
    await page.getByLabel("Device type").selectOption("Smartphones");
    await page.getByRole("button", { name: "Search devices" }).click();
    await expect(page.locator(".device-results")).toContainText("TEST-1");
    await expect(page.getByLabel("Device type")).toHaveValue("Smartphones");
    await expect(page.locator("[data-browse-category]")).toHaveAttribute("data-browse-category", "mobile-phones");
    await page.getByRole("link", { name: "View specifications" }).click();
    await expect(page.locator(".device-spec-groups")).toContainText("16 GB");
    for (const theme of ["light", "dark"]) {
      await page.evaluate(theme => document.documentElement.dataset.theme = theme, theme);
      for (const width of [1440, 1024, 768, 390, 320]) {
        await page.setViewportSize({ width, height: 900 });
        expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
      }
      expect((await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze()).violations).toEqual([]);
    }
    await page.goto(`${origin}/devices/?q=quota`);
    await expect(page.getByRole("alert")).toContainText("request limit");
    await expect(page.getByLabel("Device name")).toHaveValue("quota");
    await page.getByLabel("Device name").fill("missing");
    await page.getByRole("button", { name: "Search devices" }).click();
    await expect(page.getByRole("heading", { name: "No matching devices." })).toBeVisible();
    await expect(page.locator("body")).not.toContainText("private upstream message");
  } finally {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
});
const payload = {
  products: products.map((product) => ({
    id: product.id,
    title: product.name,
    price: product.priceAmount,
  })),
};
test.beforeEach(async ({ page }) => {
  await page.route(
    "https://dummyjson.com/products/category/laptops?limit=12",
    (route) => route.fulfill({ json: payload }),
  );
  await page.route("https://dummyjson.com/products/category/smartphones?limit=0", route => route.fulfill({ json: { products: phones.map(product => ({ id: product.id, title: product.name, price: product.priceAmount })) } }));
});

test("shared navigation isolates page content and Browse keeps instant prefix search", async ({ page, browser }) => {
  test.setTimeout(60000);
  let navigation;
  const primaryLinks = [["Browse", "/browse/"], ["About Mavora", "/about/"], ["Help & contact", "/contact/"]];
  for (const route of ["/", "/about/", "/privacy/", "/contact/", "/guides/", "/sample-laptops/", "/mobile-phones/", "/devices/", "/404.html"]) {
    await page.goto(route);
    for (const name of ["Main", "Footer"]) {
      const primary = page.getByRole("navigation", { name, exact: true });
      expect(await primary.locator("a").evaluateAll(nodes => nodes.map(node => [node.textContent, node.getAttribute("href")]))).toEqual(primaryLinks);
      for (const width of [1440, 1024, 768, 390, 320]) {
        await page.setViewportSize({ width, height: 900 });
        for (const link of await primary.getByRole("link").all()) {
          await expect(link).toBeVisible();
          if (name === "Main") await expect(link).toBeInViewport();
        }
      }
    }
    const inBrowse = ["/guides/", "/sample-laptops/", "/mobile-phones/", "/devices/"].includes(route);
    await expect(page.locator(".browse-navigation")).toHaveCount(inBrowse ? 1 : 0);
    await expect(page.getByRole("searchbox", { name: "Search all devices", exact: true })).toHaveCount(inBrowse ? 1 : 0);
    if (inBrowse) {
      const links = await page.getByRole("navigation", { name: "Browse pages" }).locator("a").evaluateAll(nodes => nodes.map(node => [node.textContent, node.getAttribute("href")]));
      if (navigation) expect(links).toEqual(navigation);
      navigation = links;
    }
  }
  await page.goto("/sample-laptops/");
  const primary = page.getByRole("navigation", { name: "Main", exact: true });
  for (const [name, heading] of [["About Mavora", "A good find for every day."], ["Help & contact", "A useful place to start."]]) {
    await primary.getByRole("link", { name, exact: true }).click();
    await expect(primary.getByRole("link", { name, exact: true })).toHaveAttribute("aria-current", "page");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(heading);
    await expect(page.locator(".browse-navigation")).toHaveCount(0);
    await expect(page.locator(".product-card")).toHaveCount(0);
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await page.screenshot({ path: `test-results/${name === "About Mavora" ? "about" : "contact"}-${width}.png` });
    }
  }
  await primary.getByRole("link", { name: "Browse", exact: true }).click();
  await expect(page.locator(".browse-navigation")).toHaveCount(0);
  await page.goto("/sample-laptops/");
  await expect(page.locator(".product-card:visible")).toHaveCount(12);
  const input = page.getByRole("searchbox", { name: "Search all devices", exact: true });
  const results = page.getByRole("region", { name: "Matching devices" });
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.screenshot({ path: `test-results/primary-navigation-${width}.png` });
  }
  await input.fill("a");
  await expect(results.locator("li")).toHaveCount(selectProducts(products, { q: "a" }).length);
  await input.fill("  aPp  ");
  await expect(results.locator("li")).toHaveCount(selectProducts(products, { q: "app" }).length);
  await input.press("ArrowDown");
  await expect(results.locator("li a").first()).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(input).toBeFocused();
  await expect(results).toBeHidden();
  await input.fill("missing-model");
  await expect(results).toContainText("No matching devices");
  await expect(results.locator("li")).toHaveCount(0);
  await input.fill("<script>");
  await expect(results).toContainText("No matching devices");
  await input.fill("Apple Mac");
  await expect(results.locator("li")).toHaveCount(selectProducts(products, { q: "Apple Mac" }).length);
  for (const width of [1440, 1024, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
  }
  await input.press("Enter");
  await expect(page).toHaveURL(/\/sample-search\/\?q=Apple\+Mac/);
  await expect(page.locator(".product-card:visible h3")).toHaveText(visibleNames(products, { q: "Apple Mac" }));
  await page.locator(".catalog-toolbar").getByRole("searchbox").fill("iPh");
  await expect(page.locator(".product-card:visible h3")).toHaveText(visibleNames(products, { q: "iPh" }));
  await page.reload();
  await expect(page.locator(".product-card:visible h3")).toHaveText(visibleNames(products, { q: "iPh" }));
  const noJS = await browser.newContext({ javaScriptEnabled: false });
  try {
    const fallback = await noJS.newPage();
    await fallback.setViewportSize({ width: 320, height: 844 });
    await fallback.goto(new URL("/about/", page.url()).href);
    const primary = fallback.getByRole("navigation", { name: "Main", exact: true });
    for (const link of await primary.getByRole("link").all()) await expect(link).toBeInViewport();
    await primary.getByRole("link", { name: "Help & contact", exact: true }).click();
    await expect(primary.getByRole("link", { name: "Help & contact", exact: true })).toHaveAttribute("aria-current", "page");
    await expect(fallback.locator(".browse-navigation")).toHaveCount(0);
    await primary.getByRole("link", { name: "Browse", exact: true }).click();
    await fallback.goto(new URL("/sample-laptops/", page.url()).href);
    await fallback.getByLabel("Search all devices", { exact: true }).fill("Apple");
    await fallback.getByRole("search", { name: "All devices", exact: true }).getByRole("button", { name: "Search", exact: true }).click();
    await expect(fallback.locator(".product-card:visible h3")).toHaveText(visibleNames(products, { q: "Apple" }));
    await expect(fallback.locator("#catalog-status")).toHaveText(catalogStatus(paginateProducts(products, { q: "Apple" }), "devices"));
  } finally { await noJS.close(); }
});

test("catalog discovery, sorting, URL reload and history", async ({ page }) => {
  await page.goto("/sample-laptops/");
  await expect(page.locator("[data-api-status]")).toContainText("updated");
  await page.locator(".catalog-toolbar").getByRole("searchbox").fill("  DELL  ");
  await expect(page.locator(".product-card:visible h3")).toHaveText(visibleNames(laptops, { q: "Dell" }));
  await page.reload();
  await expect(page.locator(".catalog-toolbar").getByRole("searchbox")).toHaveValue("  DELL  ");
  await expect(page.locator(".product-card:visible h3")).toHaveText(visibleNames(laptops, { q: "Dell" }));
  await page.getByRole("button", { name: "Reset filters" }).first().click();
  await page.getByLabel("Demo price", { exact: true }).selectOption("1500");
  await page.getByLabel("Sort by").selectOption("price-asc");
  await expect(page.locator(".product-card:visible h3")).toHaveText(visibleNames(laptops, { budget: "1500", sort: "price-asc" }));
  await page.getByLabel("Brand", { exact: true }).selectOption("Apple");
  await expect(page.locator(".product-card:visible h3")).toHaveText(visibleNames(laptops, { brand: "Apple", budget: "1500", sort: "price-asc" }));
  await page.locator(".catalog-toolbar").getByRole("searchbox").fill("missing model");
  await expect(page.locator("#catalog-empty")).toBeVisible();
  await page.goBack();
  await expect(page.locator(".product-card:visible h3")).toHaveText(visibleNames(laptops, { brand: "Apple", budget: "1500", sort: "price-asc" }));
});

test("shortlist caps at three, persists, shares IDs and handles invalid URLs", async ({
  page,
}) => {
  await page.goto("/sample-laptops/");
  await page.locator('[data-add="78"]').click();
  await page.locator('[data-add="79"]').click();
  await page.locator('[data-add="80"]').click();
  await page.locator('[data-add="81"]').click();
  await expect(page.locator(".toast")).toContainText("holds 3");
  await expect(page.locator(".shortlist-item")).toHaveCount(3);
  await page.reload();
  await expect(page.locator(".shortlist-item")).toHaveCount(3);
  await page.locator("[data-compare-link]").click();
  await expect(page).toHaveURL(/ids=78,79,80/);
  await expect(page.locator(".comparison-table thead h2")).toHaveCount(3);
  await page.getByLabel("Show differences only").check();
  await expect(page.locator(".comparison-table tbody")).not.toContainText(
    "Not provided",
  );
  await page.locator('.comparison-table [data-remove="79"]').click();
  await expect(page).toHaveURL(/ids=78,80/);
  await page.goBack();
  await expect(page.locator(".comparison-table thead h2")).toHaveCount(3);
  await page.goto("/compare/?ids=78,78,invalid,82,81,80");
  await expect(page.locator(".comparison-table thead h2")).toHaveText([
    "MacBook Pro 14",
    "XPS 13 9300",
    "Yoga 920",
  ]);
  await page.goto("/compare/?ids=invalid");
  await expect(
    page.getByRole("heading", { name: "Your shortlist starts with a device." }),
  ).toBeVisible();
});

test("failed API retains useful content and retry refreshes demo prices", async ({
  page,
}) => {
  let requests = 0;
  await page.route(
    "https://dummyjson.com/products/category/laptops?limit=12",
    (route) =>
      ++requests === 1
        ? route.fulfill({ status: 503 })
        : route.fulfill({
            json: { products: [{ id: 78, title: "Laptop", price: 2100 }] },
          }),
  );
  await page.goto("/sample-laptops/");
  await expect(page.locator("[data-api-status]")).toContainText(
    "Update unavailable",
  );
  await expect(page.locator(".product-card:visible")).toHaveCount(12);
  await page.getByRole("button", { name: "Retry update" }).click();
  await expect(page.locator('[data-price-id="78"]')).toHaveText("2,100.00");
  await expect(page.locator("[data-api-status]")).toContainText("updated");
});

test("theme, visible mobile navigation, keyboard and product gallery", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.keyboard.press("Tab");
  await expect(
    page.getByRole("link", { name: "Skip to content" }),
  ).toBeFocused();
  await page.getByRole("button", { name: "Switch to dark theme" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  const primary = page.getByRole("navigation", { name: "Main", exact: true });
  await primary.getByRole("link", { name: "About Mavora", exact: true }).click();
  await expect(primary.getByRole("link", { name: "About Mavora", exact: true })).toHaveAttribute("aria-current", "page");
  await primary.getByRole("link", { name: "Help & contact", exact: true }).click();
  await expect(primary.getByRole("link", { name: "Help & contact", exact: true })).toHaveAttribute("aria-current", "page");
  await primary.getByRole("link", { name: "Browse", exact: true }).click();
  await expect(page).toHaveURL(/\/browse\/$/);
  await expect(primary.getByRole("link", { name: "Browse", exact: true })).toHaveAttribute("aria-current", "page");
  await page.goto("/laptops/apple-macbook-pro-14/");
  await page.getByRole("button", { name: "View 2 of MacBook Pro 14" }).click();
  await expect(page.locator(".detail-image")).toHaveAttribute(
    "src",
    "/images/laptops/78-2.webp",
  );
  const response = await page.goto("/does-not-exist/");
  expect(response.status()).toBe(404);
});

test("server-rendered products survive disabled JavaScript and unavailable storage", async ({
  browser,
  page,
  baseURL,
}) => {
  const noJS = await browser.newContext({ javaScriptEnabled: false });
  const staticPage = await noJS.newPage();
  await staticPage.goto(`${baseURL}/sample-laptops/`);
  await expect(staticPage.locator(".product-card:visible")).toHaveCount(12);
  await staticPage
    .getByRole("link", { name: "MacBook Pro 14", exact: true })
    .click();
  await expect(
    staticPage.getByRole("heading", { name: "MacBook Pro 14", exact: true }),
  ).toBeVisible();
  await staticPage.goto(`${baseURL}/mobile-phones/`);
  await expect(staticPage.locator(".product-card:visible")).toHaveCount(12);
  await expect(staticPage.locator(".product-description:visible")).toHaveCount(12);
  await noJS.close();
  await page.addInitScript(() =>
    Object.defineProperty(window, "localStorage", {
      get() {
        throw new Error("Storage unavailable");
      },
    }),
  );
  await page.goto("/sample-laptops/");
  await page.locator('[data-add="78"]').click();
  await expect(page.locator(".shortlist-item")).toHaveCount(1);
  await page.getByRole("button", { name: "Switch to dark theme" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
});

test("mobile phones have independent filters, model details and a shared device comparison", async ({ page }) => {
  await page.goto("/");
  await page.locator(".device-archive summary").click();
  await page.getByRole("link", { name: "Sample phones", exact: true }).click();
  await expect(page).toHaveURL(/\/mobile-phones\/$/);
  await expect(page.locator(".product-card:visible")).toHaveCount(12);
  await expect(page.locator("#catalog-status")).toHaveText("Showing 1–12 of 100 phones");
  await expect(page.locator(".product-description:visible")).toHaveCount(12);
  await expect(page.locator("#brand-filter option")).toHaveCount(new Set(phones.map(product => product.brand)).size + 1);
  await page.getByLabel("Brand", { exact: true }).selectOption("Samsung");
  await expect(page.locator(".product-card:visible h3")).toHaveText(visibleNames(phones, { brand: "Samsung" }));
  await page.getByLabel("Demo price", { exact: true }).selectOption("500");
  await page.getByLabel("Sort by").selectOption("price-desc");
  await expect(page.locator(".product-card:visible h3")).toHaveText(visibleNames(phones, { brand: "Samsung", budget: "500", sort: "price-desc" }));
  await page.reload();
  await expect(page.getByLabel("Brand", { exact: true })).toHaveValue("Samsung");
  await expect(page.locator(".product-card:visible h3")).toHaveText(visibleNames(phones, { brand: "Samsung", budget: "500", sort: "price-desc" }));
  await page.locator(".catalog-toolbar").getByRole("searchbox").fill("missing");
  await expect(page.getByRole("heading", { name: "No phones found." })).toBeVisible();
  await page.locator("[data-reset]").click();
  await page.locator('[data-add="123"]').click();
  await page.getByRole("link", { name: "iPhone 13 Pro", exact: true }).click();
  await expect(page).toHaveURL(/\/mobile-phones\/apple-iphone-13-pro\/$/);
  await expect(page.locator(".breadcrumbs")).toContainText("Mobile phones");
  await page.getByRole("button", { name: "View 2 of iPhone 13 Pro" }).click();
  await expect(page.locator(".detail-image")).toHaveAttribute("src", "/images/mobile-phones/123-2.webp");
  await page.goto("/sample-laptops/");
  await expect(page.locator("#brand-filter option")).toHaveCount(new Set(laptops.map(product => product.brand)).size + 1);
  await page.locator('[data-add="78"]').click();
  await page.locator("[data-compare-link]").click();
  await expect(page.locator(".comparison-table thead h2")).toHaveText(["iPhone 13 Pro", "MacBook Pro 14"]);
  await page.getByRole("link", { name: "iPhone 13 Pro", exact: true }).click();
  await expect(page).toHaveURL(/\/mobile-phones\/apple-iphone-13-pro\/$/);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole("navigation", { name: "Main", exact: true }).getByRole("link", { name: "Browse", exact: true })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Main", exact: true }).getByRole("link", { name: "Browse", exact: true })).toHaveAttribute("aria-current", "page");
});

test("help navigation opens the selected answer and direct links retain the answer", async ({ page }) => {
  await page.goto("/contact/");
  await page.getByRole("navigation", { name: "On this page" }).getByRole("link", { name: "Can I place an order?" }).click();
  await expect(page.locator("#orders")).toHaveAttribute("open", "");
  await expect(page).toHaveURL(/#orders$/);
  await page.reload();
  await expect(page.locator("#orders")).toHaveAttribute("open", "");
});

test("all public pages, responsive widths, image loading and accessibility", async ({
  page,
  request,
}) => {
  test.setTimeout(240000);
  const routes = [
    "/",
    "/browse/mobile-phones/",
    "/browse/mobile-phones/compare/?ids=123,124",
    "/sample-laptops/",
    "/search/?q=Apple",
    "/mobile-phones/",
    // Detail pages share one template. Audit every original record plus an
    // imported laptop/reference image and an imported phone/photo; HTTP-check
    // every product URL below rather than repeating axe on 200 identical shells.
    ...products.filter(product => product.id < 2000 || product.id === 2000 || product.id === 3000)
      .map((product) => `/${product.category}/${product.slug}/`),
    "/compare/?ids=78,123",
    "/compare/?ids=78,82",
    "/guides/",
    "/guides/choose-a-laptop/",
    "/guides/understand-laptop-specs/",
    "/guides/compare-laptops/",
    "/about/",
    "/contact/",
    "/privacy/",
    "/19-%20DynamicPage.html",
  ];
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const failures = [];
  const links = new Set();
  for (const product of products) links.add(`/${product.category}/${product.slug}/`);
  for (const route of routes) {
    await page.goto(route);
    await page.locator("main").waitFor();
    await page.evaluate(async () => {
      document
        .querySelectorAll("img")
        .forEach((image) => (image.loading = "eager"));
      await Promise.all(
        [...document.images].map((image) => image.decode().catch(() => {})),
      );
    });
    expect(await page.locator("h1").count(), route).toBe(1);
    expect(await page.locator('a[href="#"]').count(), route).toBe(0);
    expect(
      await page.evaluate(() =>
        [...document.images]
          .filter((image) => !image.complete || !image.naturalWidth)
          .map((image) => image.src),
      ),
      route,
    ).toEqual([]);
    (
      await page
        .locator('a[href^="/"]')
        .evaluateAll((nodes) => nodes.map((node) => node.getAttribute("href")))
    ).forEach((link) => links.add(link));
    for (const width of [1440, 1024, 768, 390, 320]) {
      await page.setViewportSize({ width, height: width < 600 ? 844 : 1000 });
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth > innerWidth,
        ),
        `${route} at ${width}`,
      ).toBe(false);
    }
    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
      .analyze();
    if (results.violations.length)
      failures.push({
        route,
        violations: results.violations.map((item) => ({
          id: item.id,
          nodes: item.nodes.map((node) => ({
            target: node.target,
            summary: node.failureSummary,
          })),
        })),
      });
  }
  for (const link of links) {
    // Commerce links are exercised by commerce-browser.spec.mjs with an injected
    // provider. Regression tests must not depend on Route network availability.
    if (["/shop/", "/browse/", "/account/", "/cart/", "/wishlist/", "/account/orders/", "/#categories"].includes(link) || link.startsWith("/browse/?") || link.startsWith("/shop/products/")) continue;
    expect((await (link === "/sample-laptops/" || link.startsWith("/laptops/") ? request.head(link) : request.get(link))).status(), link).toBe(200);
  }
  expect(errors).toEqual([]);
  expect(failures).toEqual([]);
});
