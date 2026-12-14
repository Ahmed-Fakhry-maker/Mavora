import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import raw from "../src/data/reactbd.json" with { type: "json" };
import { normalizeCatalog } from "../scripts/reactbd.mjs";
import { createCommerceHandler } from "../scripts/shop.mjs";
import { createSessionStore } from "../scripts/session.mjs";
import { shopperService, emptyShopping } from "../scripts/shoppers.mjs";

async function storefront(t, sessions) {
  const catalog = normalizeCatalog(raw);
  const handler = await createCommerceHandler({
    firebaseAuth: null,
    catalog: { read: () => catalog },
    config: { enabled: true, currency: "USD" },
    sessions,
  });
  const server = createServer((req, res) => handler(req, res));
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const origin = `http://127.0.0.1:${server.address().port}`;
  async function browser() {
    let cookie, csrf;
    const get = (path) =>
      fetch(origin + path, { headers: cookie ? { cookie } : {} });
    async function refresh() {
      const response = await get("/api/commerce/session");
      cookie = response.headers.get("set-cookie")?.split(";")[0] || cookie;
      csrf = (await response.json()).csrf;
    }
    await refresh();
    return {
      get,
      read: async (path) => (await get("/api/commerce/" + path)).json(),
      async post(action, body = {}, native = false) {
        const response = await fetch(origin + "/api/commerce/" + action, {
          method: "POST",
          redirect: "manual",
          headers: {
            origin,
            cookie,
            accept: native ? "text/html" : "application/json",
            "content-type": "application/json",
          },
          body: JSON.stringify({ _csrf: csrf, ...body }),
        });
        const rotated = response.headers.get("set-cookie");
        if (rotated) {
          cookie = rotated.split(";")[0];
          await refresh();
        }
        return response;
      },
    };
  }
  return { browser, catalog };
}

test("retail search tolerates typos and facets reflect all other active filters", () => {
  const catalog = normalizeCatalog(raw);
  const listing = (query) => catalog.listing(new URLSearchParams(query));
  assert.ok(
    listing("keyword=headphnoes").items.some((p) => /headphone/i.test(p.title)),
  );
  assert.equal(listing("keyword=Yellow+Hoody").items[0].title, "Yellow Hoodie");
  assert.ok(catalog.suggestions("headphnoes").products.length);
  assert.ok(
    catalog
      .suggestions("electrnics")
      .categories.some((c) => c.id === "electronics"),
  );
  const result = listing(
    "category=fashion&size=M&rating=4&availability=in-stock",
  );
  assert.ok(
    result.items.every(
      (p) => p.sizes.includes("M") && p.rating >= 4 && p.quantity > 0,
    ),
  );
  assert.equal(
    result.facets.sizes.find((s) => s.id === "M").count,
    result.total,
  );
  assert.ok(result.facets.brands.some((b) => b.count === 0));
  assert.throws(() => listing("rating=6"));
  assert.throws(() => listing("availability=maybe"));
  assert.throws(() => listing("size=M&size=L"));
  assert.equal(catalog.get("products-1").title, "Long Sleeve Jacket");
  assert.equal(catalog.get("products-14").sourceTitle, "Clothes with bag");
  assert.ok(
    listing("keyword=clothes+with+bag").items.some(
      (p) => p.id === "products-14",
    ),
  );
});

test("comparison caps at three; history deduplicates and is isolated; finder shares listing validation", async (t) => {
  const app = await storefront(t);
  const a = await app.browser(),
    b = await app.browser();
  for (const id of ["products-1", "products-2", "amazon-1"])
    assert.equal((await a.post("compare-add", { productId: id })).status, 200);
  assert.equal(
    (await a.post("compare-add", { productId: "walmart-101" })).status,
    400,
  );
  assert.equal((await a.read("compare")).length, 3);
  assert.deepEqual(await b.read("compare"), []);
  assert.match(
    await (await a.get("/shop/compare/")).text(),
    /Product details side by side/,
  );
  const native = await a.post(
    "compare-remove",
    { productId: "amazon-1", _return: "https://evil.example" },
    true,
  );
  assert.equal(native.status, 303);
  assert.equal(native.headers.get("location"), "/shop/compare/");
  await a.get("/shop/products/products-1/");
  await a.get("/shop/products/products-2/");
  await a.get("/shop/products/products-1/");
  assert.deepEqual(
    (await a.read("recent")).map((p) => p.id),
    ["products-1", "products-2"],
  );
  assert.deepEqual(await b.read("recent"), []);
  assert.equal(
    (await a.get("/shop/finder/?category=electronics&max=100&sort=price"))
      .status,
    200,
  );
  assert.equal((await a.get("/shop/finder/?max=-1")).status, 400);
  assert.equal(
    (await a.get("/api/commerce/suggestions?keyword=phone&keyword=other"))
      .status,
    400,
  );
  await a.post("recent-clear");
  assert.deepEqual(await a.read("recent"), []);
});

test("cart undo restores exact size and quantity, updates totals and cannot replay", async (t) => {
  const app = await storefront(t),
    a = await app.browser();
  const item = { productId: "products-1", size: "M" };
  await a.post("cart-add", item);
  const quantity = await a.post("cart-quantity", { ...item, count: 2 });
  const updated = await quantity.json();
  assert.equal(updated.cart.total, 270);
  assert.match(updated.cartHTML, /Your cart/);
  const removed = await (await a.post("cart-remove", item)).json();
  const undoToken = removed.cartHTML.match(
    /name="undoToken" value="([^"]+)"/,
  )[1];
  assert.equal((await a.read("cart")).total, 0);
  assert.match(await (await a.get("/cart/")).text(), /Undo removal/);
  const restoredResponse = await a.post("cart-restore", { undoToken });
  const restored = await restoredResponse.json();
  assert.equal(restoredResponse.status, 200, JSON.stringify(restored));
  assert.equal(restored.cart.total, 270);
  assert.equal(restored.cart.items[0].size, "M");
  assert.equal(restored.cart.items[0].count, 2);
  assert.equal((await a.post("cart-restore", { undoToken })).status, 400);
});

test("profiles sync shopping across devices and reviews enforce identity, escaping and one vote", async (t) => {
  const app = await storefront(t),
    a = await app.browser(),
    b = await app.browser();
  const credentials = { username: "alice", password: "long-enough-password" };
  await a.post("wishlist-add", { productId: "products-1" });
  assert.equal(
    (await a.post("shopper-register", { ...credentials, name: "Alice <demo>" }))
      .status,
    200,
  );
  assert.equal(
    (
      await b.post("shopper-login", {
        ...credentials,
        password: "wrong-long-password",
      })
    ).status,
    401,
  );
  assert.equal((await b.post("shopper-login", credentials)).status, 200);
  assert.equal((await b.read("wishlist"))[0].id, "products-1");
  await b.post("wishlist-add", { productId: "products-2" });
  assert.equal((await a.read("wishlist")).length, 2);
  const review = {
    productId: "products-1",
    rating: 4,
    review: "Useful <script>alert(1)</script> demo review.",
  };
  assert.equal((await a.post("shopper-review", review)).status, 200);
  await b.post("shopper-review", { ...review, rating: 5 });
  const visitor = await app.browser();
  assert.equal((await visitor.post("shopper-review", review)).status, 401);
  const html = await (await visitor.get("/shop/products/products-1/")).text();
  assert.match(html, /5.0 \/ 5 from 1 Mavora review/);
  assert.match(html, /&lt;script&gt;/);
  assert.doesNotMatch(html, /<script>alert/);
  await visitor.post("shopper-register", {
    username: "bob",
    name: "Bob",
    password: "another-long-password",
  });
  const bobPage = await (
    await visitor.get("/shop/products/products-1/")
  ).text();
  const reviewId = bobPage.match(/name="reviewId" value="([^"]+)"/)[1];
  assert.equal(
    (
      await a.post("shopper-review-helpful", {
        productId: "products-1",
        reviewId,
      })
    ).status,
    400,
  );
  await visitor.post("shopper-review-helpful", {
    productId: "products-1",
    reviewId,
  });
  assert.match(
    await (await visitor.get("/shop/products/products-1/")).text(),
    /Undo helpful vote \(1\)/,
  );
  await visitor.post("shopper-review-helpful", {
    productId: "products-1",
    reviewId,
  });
  assert.match(
    await (await visitor.get("/shop/products/products-1/")).text(),
    /Helpful \(0\)/,
  );
  await a.post("shopper-logout");
  assert.deepEqual(await a.read("wishlist"), []);
  assert.equal((await b.read("wishlist")).length, 2);
});

test("a recycled username cannot inherit another profile’s reviews", async () => {
  const store = await createSessionStore();
  const shoppers = shopperService(store);
  const catalog = normalizeCatalog(raw);
  const authenticate = async (action, body) => {
    const { entries, session } = await (await shoppers.verify(action, body)).resolve(emptyShopping());
    await store.commit(entries);
    return session;
  };
  const review = async (...details) => store.commit(await shoppers.review(...details));
  const credentials = {
    username: "recycled",
    name: "First shopper",
    password: "a-long-test-password",
  };
  const first = await authenticate("shopper-register", credentials);
  await review(
    "shopper-review",
    {
      productId: "products-1",
      rating: 4,
      review: "The original shopper’s review.",
    },
    first,
    catalog,
  );
  const profile = await store.get(first.shopperKey);
  profile.expires = 0;
  const next = await authenticate("shopper-register", { ...credentials, name: "New shopper" });
  assert.notEqual(first.shopperVersion, next.shopperVersion);
  await review(
    "shopper-review-delete",
    { productId: "products-1" },
    next,
    catalog,
  );
  assert.equal((await shoppers.reviews("products-1")).length, 1);
  await review(
    "shopper-review",
    {
      productId: "products-1",
      rating: 3,
      review: "A separate new shopper review.",
    },
    next,
    catalog,
  );
  assert.equal((await shoppers.reviews("products-1")).length, 2);
});

test("encrypted shopper records survive server restart without plaintext passwords", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "mavora-shoppers-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const settings = {
    file: join(dir, "state.enc"),
    secret: "test-only-secret-of-at-least-32-characters",
  };
  const first = await storefront(t, await createSessionStore(settings));
  const a = await first.browser();
  const credentials = {
    username: "persistent",
    password: "persistent-password",
  };
  await a.post("shopper-register", {
    ...credentials,
    name: "Persistent shopper",
  });
  await a.post("wishlist-add", { productId: "products-1" });
  await a.post("shopper-review", {
    productId: "products-1",
    rating: 4,
    review: "A review that survives a server restart.",
  });
  const encrypted = await readFile(settings.file, "utf8");
  assert.doesNotMatch(
    encrypted,
    /persistent-password|Persistent shopper|survives/,
  );
  const second = await storefront(t, await createSessionStore(settings));
  const b = await second.browser();
  assert.equal((await b.post("shopper-login", credentials)).status, 200);
  assert.equal((await b.read("wishlist"))[0].id, "products-1");
  assert.match(
    await (await b.get("/shop/products/products-1/")).text(),
    /A review that survives a server restart/,
  );
});
