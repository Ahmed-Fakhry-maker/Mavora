import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { existsSync } from "node:fs";
import raw from "../src/data/reactbd.json" with { type: "json" };
import {
  createCatalog,
  loadCatalog,
  normalizeCatalog,
  sellingPrice,
} from "../scripts/reactbd.mjs";
import { createCommerceHandler } from "../scripts/shop.mjs";

test("each populated category resolves to its own inventory and every ID is stable", () => {
  const catalog = normalizeCatalog(raw);
  assert.equal(catalog.index.size, 100);
  assert.notEqual(
    catalog.get("products-1").title,
    catalog.get("amazon-1").title,
  );
  const roots = catalog.categories.filter((c) => !c.parentId);
  assert.equal(roots.length, 5);
  assert.equal(
    roots.reduce((n, c) => n + c.count, 0),
    100,
  );
  for (const c of catalog.categories) {
    const result = catalog.listing(new URLSearchParams({ category: c.id }));
    assert.ok(result.total > 0);
    assert.equal(result.total, c.count);
    assert.ok(result.items.every((p) => p.categories.includes(c.id)));
  }
  for (const p of catalog.index.values()) {
    assert.ok(existsSync("public" + p.images[0]), p.id);
    assert.doesNotMatch(p.description, /lorem ipsum/i);
  }
  const query = (s) => catalog.listing(new URLSearchParams(s));
  assert.equal(
    query("keyword=CANON&category=electronics").items[0].id,
    "walmart-101",
  );
  assert.equal(query("category=wireless-earbuds").items[0].id, "walmart-121");
  assert.equal(
    query("brand=urbanvibe&min=162&max=162").items[0].id,
    "products-6",
  );
  assert.equal(query("page=9").items.length, 4);
  const low = query("sort=price").items.map(sellingPrice);
  assert.deepEqual(
    low,
    [...low].sort((a, b) => a - b),
  );
  assert.throws(() => query("max=1&min=2"));
  assert.throws(() => query("category=a&category=b"));
});

test("refresh follows pagination, coalesces requests and rejects incomplete updates", async () => {
  let calls = 0;
  const fetchImpl = async (url) => {
    const u = new URL(url),
      feed = u.pathname.split("/").pop(),
      page = Number(u.searchParams.get("page"));
    const data = raw[feed];
    calls++;
    return Response.json({
      currentPage: page,
      totalPages: Math.ceil(data.length / 20),
      [feed === "categories" ? "totalCategories" : "totalProducts"]:
        data.length,
      data: data.slice((page - 1) * 20, page * 20),
    });
  };
  const catalog = createCatalog({ load: () => loadCatalog(fetchImpl) });
  const first = catalog.read();
  await Promise.all([catalog.refresh(), catalog.refresh()]);
  assert.equal(calls, 7);
  assert.notEqual(first, catalog.read());
  assert.equal(catalog.read().index.size, 100);
  await assert.rejects(loadCatalog(async () => Response.json({ data: [] })));
  assert.throws(() =>
    normalizeCatalog({ ...raw, products: [raw.products[0], raw.products[0]] }),
  );
  const offline = createCatalog({
    load: async () => {
      throw Error("offline test");
    },
  });
  const copy = offline.read();
  await offline.refresh();
  assert.equal(offline.read(), copy);
});

test("guest storefront supports size-specific carts and isolated demo orders without provider writes", async (t) => {
  const handler = await createCommerceHandler({
    catalog: { read: () => catalog },
    config: { enabled: true, currency: "USD" },
  });
  const catalog = normalizeCatalog(raw);
  const server = createServer((req, res) => handler(req, res));
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const origin = `http://127.0.0.1:${server.address().port}`;
  const first = await fetch(origin + "/api/commerce/session");
  const cookie = first.headers.get("set-cookie").split(";")[0];
  const { csrf } = await first.json();
  const get = (path) => fetch(origin + path, { headers: { cookie } });
  const read = async (endpoint) =>
    (await get("/api/commerce/" + endpoint)).json();
  const post = (key, body) =>
    fetch(origin + "/api/commerce/" + key, {
      method: "POST",
      headers: {
        origin,
        cookie,
        accept: "application/json",
        "content-type": "application/json",
      },
      body: JSON.stringify({ _csrf: csrf, ...body }),
    });
  for (const path of [
    "/",
    "/shop/",
    "/shop/products/products-1/",
    "/shop/?category=electronics",
    "/wishlist/",
    "/cart/",
    "/checkout/",
    "/account/orders/",
  ]) {
    const page = await get(path);
    assert.equal(page.status, 200, path);
    assert.doesNotMatch(
      await page.text(),
      /routemisr|Route|Lorem ipsum|currency unconfirmed/i,
    );
  }
  assert.equal(
    (await get("/shop/products/6428ebc6dc1175abc65ca0b9/")).status,
    404,
  );
  const item = { productId: "products-1", size: "S" };
  assert.equal(
    (await post("cart-add", { ...item, _csrf: "wrong" })).status,
    403,
  );
  assert.equal((await post("cart-add", { ...item, size: "XXL" })).status, 400);
  assert.equal(
    (await post("wishlist-add", { productId: item.productId })).status,
    200,
  );
  assert.equal((await read("wishlist")).length, 1);
  assert.equal((await post("cart-add", item)).status, 200);
  const before = await read("cart");
  assert.equal(before.total, 135);
  await post("cart-add", { ...item, size: "M" });
  assert.equal((await read("cart")).items.length, 2);
  assert.equal(
    (await post("cart-quantity", { ...item, count: 50 })).status,
    409,
  );
  await post("cart-quantity", { ...item, count: 2 });
  assert.equal(
    (await post("demo-checkout", { cartVersion: before.version })).status,
    409,
  );
  const cart = await read("cart");
  assert.equal(cart.total, 405);
  assert.equal(
    (await post("demo-checkout", { cartVersion: cart.version })).status,
    200,
  );
  assert.equal(
    (await post("demo-checkout", { cartVersion: cart.version })).status,
    409,
  );
  assert.equal((await read("orders")).length, 1);
  assert.equal((await read("cart")).items.length, 0);
  assert.deepEqual(
    await (await fetch(origin + "/api/commerce/orders")).json(),
    [],
  );
  assert.equal((await post("order-online", {})).status, 404);
});

// An in-memory stand-in for the catalog table shared by every server.
function sharedCatalog() {
  let row = { data: null, refreshed: 0 }, claimed = 0, clock = 1000;
  return {
    tick: (ms) => { clock += ms; }, now: () => clock, get row() { return row; },
    newerThan: async (time) => row.data && row.refreshed > time ? structuredClone(row) : null,
    claim: async (maxAge, hold) => {
      if (claimed > clock || (row.data && row.refreshed > clock - maxAge)) return false;
      claimed = clock + hold;
      return true;
    },
    save: async (data) => { row = { data: structuredClone(data), refreshed: clock }; claimed = 0; return clock; },
  };
}
const repriced = (price) => {
  const feeds = structuredClone(raw);
  Object.assign(feeds.products[0], { price, discountedPrice: undefined, oldPrice: undefined });
  return feeds;
};
const priceOf = (catalog) => catalog.read().get("products-1").price;

test("servers share one supplier refresh and cold starts use its result", async () => {
  const cache = sharedCatalog();
  let loads = 0;
  const options = { cache, now: cache.now, loadFeeds: async () => { loads++; return repriced(77); } };
  const [a, b] = [createCatalog(options), createCatalog(options)];
  await Promise.all([a.refresh(), b.refresh()]);
  assert.equal(loads, 1);
  cache.tick(60000);
  await b.refresh();
  assert.equal(loads, 1);
  assert.deepEqual([priceOf(a), priceOf(b)], [77, 77]);
  const cold = createCatalog(options);
  await cold.warm();
  assert.equal(priceOf(cold), 77);
  cache.tick(300001);
  await a.refresh();
  assert.equal(loads, 2);
});

test("a background refresh is registered with the host, and failures keep the last catalog", async (t) => {
  t.mock.method(console, "warn", () => {});
  const registered = [];
  const cache = sharedCatalog();
  const catalog = createCatalog({ cache, now: cache.now, background: (work) => registered.push(work), loadFeeds: async () => repriced(88) });
  catalog.read();
  assert.equal(registered.length, 1);
  await registered[0];
  assert.equal(priceOf(catalog), 88);
  const broken = createCatalog({ cache, now: cache.now, loadFeeds: async () => ({ ...repriced(1), products: [{}] }) });
  await broken.warm();
  cache.tick(400000);
  await broken.refresh();
  assert.equal(priceOf(broken), 88);
  assert.equal(cache.row.data.products[0].price, 88);
  const offline = createCatalog({ now: cache.now, cache: { newerThan: () => new Promise(() => {}), claim: async () => { throw new Error("down"); } } });
  const started = Date.now();
  await offline.warm(50);
  assert.ok(Date.now() - started < 1000);
  assert.ok(offline.read().get("products-1"));
});
