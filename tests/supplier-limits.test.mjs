import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import raw from "../src/data/reactbd.json" with { type: "json" };
import { createCatalog, loadCatalog, normalizeCatalog } from "../scripts/reactbd.mjs";
import { createCommerceHandler } from "../scripts/shop.mjs";
import { createMemoryStore } from "../scripts/memory-store.mjs";
import { createSessionStore } from "../scripts/session.mjs";
import { mergeShopping } from "../scripts/shoppers.mjs";

const feeds = ["products", "amazonproducts", "walmartproducts"];
const copy = () => structuredClone(raw);
const idOf = (feed, row) => `${feed.replace(/^(amazon|walmart)products$/, "$1")}-${row._id ?? row.id}`;

// The supplier's paginated API, serving `data` 20 rows a page.
function supplier(data, { headers = {} } = {}) {
  return async (url) => {
    const u = new URL(url);
    const feed = u.pathname.split("/").pop();
    const page = Number(u.searchParams.get("page"));
    const rows = data[feed];
    return Response.json({
      currentPage: page,
      totalPages: Math.ceil(rows.length / 20),
      [feed === "categories" ? "totalCategories" : "totalProducts"]: rows.length,
      data: rows.slice((page - 1) * 20, page * 20),
    }, { headers });
  };
}

function capture(t) {
  const lines = [];
  for (const level of ["log", "warn", "error"])
    t.mock.method(console, level, (...args) => lines.push(args.map(String).join(" ")));
  return { lines, events: () => lines.map((line) => { try { return JSON.parse(line); } catch { return { line }; } }) };
}

test("a supplier page over 1 MB is refused before it is parsed", async (t) => {
  capture(t);
  const data = copy();
  data.products[0].description = "x".repeat(1_100_000);
  await assert.rejects(loadCatalog(supplier(data)), { code: "catalog_too_large" });
  // A declared length over the limit is refused without reading the body.
  const declared = supplier(copy(), { headers: { "content-length": String(2 << 20) } });
  await assert.rejects(loadCatalog(declared), { code: "catalog_too_large" });
  // Normal pages still load.
  assert.equal((await loadCatalog(supplier(copy()))).index.size, 100);
});

test("a product beyond the limits is left out, and the rest of the catalog is kept", () => {
  const cases = {
    "title over 200 characters": (row) => { row.title = "Long ".repeat(41); },
    "2 MB title": (row) => { row.title = "x".repeat(2_000_000); },
    "control character in the title": (row) => { row.title = "Shirt\u0000"; },
    "description over 5,000 characters": (row) => { row.description = "word ".repeat(1001); },
    "brand over 80 characters": (row) => { row.brand = "b".repeat(81); },
    "type over 80 characters": (row) => { row.type = "t".repeat(81); },
    "category over 80 characters": (row) => { row.category = "c".repeat(81); },
    "21 sizes": (row) => { row.size = Array.from({ length: 21 }, (_, i) => `S${i}`); },
    "size over 30 characters": (row) => { row.size = ["M", "y".repeat(31)]; },
    "size that is not text": (row) => { row.size = ["M", { size: "L" }]; },
    "control character in a size": (row) => { row.size = ["M\u0007"]; },
    "price over 100,000": (row) => { row.price = 100_001; },
  };
  for (const [name, change] of Object.entries(cases)) {
    const data = copy();
    const row = data.amazonproducts[3];
    change(row);
    const catalog = normalizeCatalog(data);
    const id = idOf("amazonproducts", row);
    assert.equal(catalog.index.has(id), false, name);
    assert.equal(catalog.index.size, 99, name);
    assert.deepEqual(catalog.skipped, [id], name);
  }
  // Exactly at the limits is fine.
  const data = copy();
  const row = data.walmartproducts[0];
  Object.assign(row, {
    title: "T".repeat(200), description: "d".repeat(5000), brand: "b".repeat(80),
    size: Array.from({ length: 20 }, (_, i) => `${i}`.padEnd(30, "z")), price: 100_000,
  });
  const kept = normalizeCatalog(data);
  assert.equal(kept.index.size, 100);
  assert.deepEqual(kept.skipped, []);
  assert.equal(kept.index.get(idOf("walmartproducts", row)).sizes.length, 20);
});

test("prices and photos out of range are ignored rather than shown", () => {
  const data = copy();
  const row = data.products.find((r) => r.image?.startsWith("https://images.pexels.com/"));
  row.oldPrice = 1e9;
  row.image = `https://images.pexels.com/photos/1/${"p".repeat(2100)}.jpeg`;
  const product = normalizeCatalog(data).index.get(idOf("products", row));
  assert.ok(product, "the product itself is kept");
  assert.equal(product.price, row.price);
  assert.equal(product.discountedPrice, row.discountedPrice < row.price ? row.discountedPrice : null);
  assert.ok(!product.images.some((url) => url.length > 2000));
});

test("a feed with more than 5% of products beyond the limits is refused as a whole", () => {
  const spoil = (count) => {
    const data = copy();
    for (const row of data.walmartproducts.slice(0, count)) row.title = "x".repeat(300);
    return data;
  };
  assert.equal(normalizeCatalog(spoil(5)).index.size, 95);
  assert.throws(() => normalizeCatalog(spoil(6)), { code: "catalog_limits" });
  // Categories hold the whole catalog together, so one bad name refuses the update.
  const data = copy();
  data.categories[0].name = "n".repeat(81);
  assert.throws(() => normalizeCatalog(data), { code: "catalog_incomplete" });
});

test("a refused update keeps the last good catalog, and left-out products are logged", async (t) => {
  const log = capture(t);
  const good = normalizeCatalog(copy());
  const spoiled = copy();
  for (const row of spoiled.products.slice(0, 10)) row.title = "x".repeat(300);
  let next = good;
  const catalog = createCatalog({ load: async () => (typeof next === "function" ? next() : next) });
  await catalog.refresh();
  assert.equal(catalog.read(), good);
  next = () => normalizeCatalog(spoiled);
  await catalog.refresh();
  assert.equal(catalog.read(), good);
  const [refused] = log.events().filter((e) => e.event === "Using last complete ReactBD catalog.");
  assert.equal(refused.error.code, "catalog_limits");

  const few = copy();
  for (const row of few.products.slice(0, 2)) row.size = ["z".repeat(31)];
  next = normalizeCatalog(few);
  await catalog.refresh();
  assert.equal(catalog.read().index.size, 98);
  const [left] = log.events().filter((e) => e.event === "Supplier products were left out.");
  assert.equal(left.level, "warn");
  assert.equal(left.count, 2);
  assert.deepEqual(left.products, few.products.slice(0, 2).map((row) => idOf("products", row)));

  // Servers that share a catalog log it once, when the supplier's data arrives.
  const saved = [];
  const shared = createCatalog({
    cache: { newerThan: async () => null, claim: async () => true, save: async (data) => { saved.push(data); return Date.now(); } },
    loadFeeds: async () => few,
  });
  await shared.refresh();
  assert.equal(shared.read().index.size, 98);
  assert.equal(saved.length, 1);
  assert.equal(log.events().filter((e) => e.event === "Supplier products were left out.").length, 2);
});

async function shop(t, catalog) {
  const store = createMemoryStore({ sessions: await createSessionStore({}) });
  const handler = await createCommerceHandler({ catalog: { read: () => catalog }, store, config: { enabled: true, currency: "USD" } });
  const server = createServer(async (request, response) => {
    if (!await handler(request, response)) { response.writeHead(404); response.end(); }
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => { server.closeAllConnections(); server.close(); });
  const origin = `http://127.0.0.1:${server.address().port}`;
  const session = await fetch(origin + "/api/commerce/session");
  const cookie = session.headers.get("set-cookie").split(";")[0];
  const { csrf } = await session.json();
  return {
    get: (path) => fetch(origin + path, { headers: { cookie } }),
    post: (action, body) => fetch(origin + "/api/commerce/" + action, {
      method: "POST",
      headers: { origin, cookie, accept: "application/json", "content-type": "application/json" },
      body: JSON.stringify({ _csrf: csrf, ...body }),
    }),
  };
}

test("every size the shop shows works in the size filter and the cart", async (t) => {
  const data = copy();
  const tricky = [["XL / Tall", "Größe 42"], ["A&B", "1+1", "100%"], ["z".repeat(30), "  M  "], ["S", "#3", "a?b=c"]];
  const changed = data.walmartproducts.slice(0, tricky.length);
  changed.forEach((row, i) => { row.size = tricky[i]; row.stock = 50; });
  const catalog = normalizeCatalog(data);
  const client = await shop(t, catalog);
  const sizes = new Set([...catalog.index.values()].flatMap((p) => p.sizes));
  assert.ok(sizes.has("M") && sizes.has("Größe 42"));
  for (const size of sizes) {
    const query = new URLSearchParams({ size, limit: "50" });
    const listed = await client.get(`/api/commerce/products?${query}`);
    assert.equal(listed.status, 200, size);
    const ids = (await listed.json()).items.map((p) => p.id);
    for (const product of catalog.index.values())
      if (product.sizes.includes(size)) assert.ok(ids.includes(product.id), `${product.id} for ${size}`);
    assert.equal((await client.get(`/shop/?${new URLSearchParams({ size })}`)).status, 200, size);
  }
  for (const row of changed) {
    const product = catalog.index.get(idOf("walmartproducts", row));
    for (const size of product.sizes) {
      const added = await client.post("cart-add", { productId: product.id, size });
      assert.equal(added.status, 200, `${product.id} ${size}: ${await added.text()}`);
    }
  }
  const cart = await (await client.get("/api/commerce/cart")).json();
  assert.equal(cart.items.length, tricky.flat().length);
});

test("a cart holds at most 50 different lines, also after signing in", async (t) => {
  const catalog = normalizeCatalog(copy());
  const client = await shop(t, catalog);
  const products = [...catalog.index.values()].filter((p) => !p.sizes.length && (p.quantity === null || p.quantity >= 5));
  assert.ok(products.length > 50);
  for (const product of products.slice(0, 50))
    assert.equal((await client.post("cart-add", { productId: product.id, size: "" })).status, 200, product.id);
  const full = await client.post("cart-add", { productId: products[50].id, size: "" });
  assert.equal(full.status, 400);
  assert.match((await full.json()).error.message, /up to 50 different items/);
  // More of something already in the cart is still fine.
  assert.equal((await client.post("cart-add", { productId: products[0].id, size: "" })).status, 200);
  // Taking a line out and putting it back keeps the limit too.
  const removed = await client.post("cart-remove", { productId: products[1].id, size: "" });
  assert.equal(removed.status, 200);
  const undoToken = (await removed.json()).cartHTML.match(/name="undoToken" value="([^"]+)"/)[1];
  assert.equal((await client.post("cart-add", { productId: products[50].id, size: "" })).status, 200);
  const restored = await client.post("cart-restore", { undoToken });
  assert.equal(restored.status, 400);
  assert.match((await restored.json()).error.message, /up to 50 different items/);
  assert.equal((await (await client.get("/api/commerce/cart")).json()).items.length, 50);

  const line = (productId) => ({ productId, size: "", count: 1 });
  const member = { lines: products.slice(0, 45).map((p) => line(p.id)), saved: [], recent: [], compared: [] };
  const guest = { lines: products.slice(40, 60).map((p) => line(p.id)), saved: [], recent: [], compared: [] };
  mergeShopping(member, guest);
  assert.equal(member.lines.length, 50);
  assert.deepEqual(member.lines.slice(45).map((l) => l.productId), products.slice(45, 50).map((p) => p.id));
});
