import { test } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { createServer } from "node:http";
import { once } from "node:events";

// Record every module this process loads from here on. Project modules are
// imported below, after the hook, so none of them is missed.
const loaded = new Set();
registerHooks({
  resolve(specifier, context, nextResolve) {
    const result = nextResolve(specifier, context);
    loaded.add(result.url);
    return result;
  },
});
// Modules that only the previous Route integration uses.
const routeOnly = [
  "scripts/route-shop.mjs", "scripts/route-api.mjs", "scripts/account.mjs", "scripts/cart.mjs",
  "scripts/orders.mjs", "scripts/reviews.mjs", "src/templates/account.mjs", "src/templates/checkout.mjs",
];
const routeModules = () => [...loaded].filter((url) => routeOnly.some((name) => url.endsWith(`/${name}`)));

async function listen(t, handler) {
  const server = createServer(async (request, response) => {
    if (!await handler(request, response)) { response.writeHead(404); response.end(); }
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => { server.closeAllConnections(); server.close(); });
  return `http://127.0.0.1:${server.address().port}`;
}

test("the active shop loads no Route code while serving every kind of page", async (t) => {
  t.mock.method(console, "warn", () => {});
  t.mock.method(console, "error", () => {});
  const { default: raw } = await import("../src/data/reactbd.json", { with: { type: "json" } });
  const { normalizeCatalog } = await import("../scripts/reactbd.mjs");
  const { createCommerceHandler } = await import("../scripts/shop.mjs");
  const { createMemoryStore } = await import("../scripts/memory-store.mjs");
  const { createSessionStore } = await import("../scripts/session.mjs");
  const catalog = normalizeCatalog(raw);
  const store = createMemoryStore({ sessions: await createSessionStore({}) });
  const origin = await listen(t, await createCommerceHandler({
    catalog: { read: () => catalog }, store, config: { enabled: true, currency: "USD" },
  }));
  const session = await fetch(origin + "/api/commerce/session");
  const cookie = session.headers.get("set-cookie").split(";")[0];
  const { csrf } = await session.json();
  for (const path of ["/", "/shop/", "/shop/products/products-1/", "/cart/", "/wishlist/", "/checkout/",
    "/account/", "/account/sign-in/", "/account/register/", "/account/orders/", "/shop/compare/",
    "/about/", "/api/health", "/api/commerce/products", "/shop/products/missing/"])
    assert.ok((await fetch(origin + path, { headers: { cookie } })).status < 500, path);
  const added = await fetch(origin + "/api/commerce/cart-add", {
    method: "POST",
    headers: { origin, cookie, accept: "application/json", "content-type": "application/json" },
    body: JSON.stringify({ _csrf: csrf, productId: "products-1", size: catalog.get("products-1").sizes[0] ?? "" }),
  });
  assert.equal(added.status, 200);
  // A refused sign-in shows its form again.
  const refused = await fetch(origin + "/api/commerce/shopper-login", {
    method: "POST", redirect: "manual",
    headers: { origin, cookie, "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ _csrf: csrf, email: "sam@example.com", password: "secret1" }),
  });
  assert.ok(refused.status >= 400);
  assert.match(await refused.text(), /action="\/api\/commerce\/shopper-login"/);
  assert.deepEqual(routeModules(), []);

  // The check itself works: an injected Route client still loads the Route integration.
  const { commerceConfig } = await import("../scripts/shop.mjs");
  await createCommerceHandler({ client: { request: async () => ({}) }, config: commerceConfig({}) });
  assert.ok(routeModules().some((url) => url.endsWith("/scripts/route-shop.mjs")), routeModules().join("\n"));
});
