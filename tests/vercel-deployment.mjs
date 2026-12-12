import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile, access } from "node:fs/promises";
import { createServer } from "node:http";
import { once } from "node:events";

test("Vercel output serves dynamic pages, API and native cart forms", async t => {
  execFileSync(process.execPath, ["scripts/build-vercel.mjs"], { stdio: "pipe" });
  const output = new URL("../.vercel/output/", import.meta.url);
  const config = JSON.parse(await readFile(new URL("config.json", output)));
  assert.deepEqual(config.routes, [{ handle: "filesystem" }, { src: "/(.*)", dest: "/storefront" }]);
  // Static entry pages would shadow the function and display the server warning.
  await assert.rejects(access(new URL("static/index.html", output)), { code: "ENOENT" });
  for (const file of ["styles/site.css", "scripts/app.js", "fonts", "images/catalog/products-1.jpg", "favicon.svg"])
    await access(new URL(`static/${file}`, output));
  const functionRoot = new URL("functions/storefront.func/", output);
  const descriptor = JSON.parse(await readFile(new URL(".vc-config.json", functionRoot)));
  assert.equal(descriptor.runtime, "nodejs24.x");
  assert.equal(descriptor.shouldAddHelpers, false);
  await assert.rejects(access(new URL(".env.local", functionRoot)), { code: "ENOENT" });

  process.env.VERCEL_ENV = "production";
  process.env.VERCEL_PROJECT_PRODUCTION_URL = "mavora-nu.vercel.app";
  delete process.env.APP_ORIGIN;
  delete process.env.COMMERCE_SESSION_FILE;
  const origin = "https://mavora-nu.vercel.app";
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (url, options) => String(url).startsWith("https://fakestoreapi.noksha.dev/")
    ? Promise.reject(new Error("offline deployment test"))
    : originalFetch(url, options);
  t.after(() => { globalThis.fetch = originalFetch; });
  const { default: handler } = await import(new URL(descriptor.handler, functionRoot));
  const server = createServer(handler);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => { server.closeAllConnections(); server.close(); });
  const base = `http://127.0.0.1:${server.address().port}`;
  for (const path of ["/", "/shop/", "/account/sign-in/", "/account/register/", "/about/"]) {
    const response = await fetch(base + path);
    assert.equal(response.status, 200, path);
    assert.doesNotMatch(await response.text(), /The collection needs a server/);
  }
  const products = await (await fetch(base + "/api/commerce/products?category=electronics")).json();
  const product = products.items[0];
  assert.ok(product.id);
  assert.match(product.images[0], /^\/images\/catalog\//);
  const sessionResponse = await fetch(base + "/api/commerce/session");
  const cookie = sessionResponse.headers.get("set-cookie").split(";")[0];
  assert.match(sessionResponse.headers.get("set-cookie"), /Secure/);
  const { csrf } = await sessionResponse.json();
  const add = await fetch(base + "/api/commerce/cart-add", {
    method: "POST", redirect: "manual",
    headers: { origin, cookie, "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ _csrf: csrf, productId: product.id }),
  });
  assert.equal(add.status, 303, await add.text());
  const cart = await fetch(base + "/cart/", { headers: { cookie } });
  assert.equal(cart.status, 200);
  assert.match(await cart.text(), new RegExp(product.id));
  const missing = await fetch(base + "/missing-page/");
  assert.equal(missing.status, 404);
  assert.match(await missing.text(), /This page took a different path/);
});
