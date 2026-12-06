import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { createCatalogSearchHandler } from "../scripts/catalog-search.mjs";
import { filterDevicePrefixes } from "../scripts/live-devices.mjs";
const products = JSON.parse(readFileSync("src/data/products.json", "utf8"));

test("shared search renders all prefix matches without JavaScript and rejects invalid requests", async t => {
  const handler = createCatalogSearchHandler(products);
  const server = createServer(handler);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => { server.closeAllConnections(); return new Promise(resolve => server.close(resolve)); });
  const origin = `http://127.0.0.1:${server.address().port}`;
  const response = await fetch(`${origin}/search/?q=aPp`);
  const html = await response.text();
  assert.equal(response.status, 200);
  assert.match(html, /6 of 24 devices/);
  assert.match(html, /value="aPp"/);
  assert.equal((html.match(/<article class="product-card"/g) || []).length, 6);
  assert.match(await (await fetch(`${origin}/search/?q=Book`)).text(), /0 of 24 devices/);
  const unsafe = await (await fetch(`${origin}/search/?q=%3Cimg%3E`)).text();
  assert.match(unsafe, /value="&lt;img&gt;"/);
  assert.equal((await fetch(`${origin}/search/?q=${"a".repeat(201)}`)).status, 400);
  assert.equal((await fetch(`${origin}/search/`, { method: "POST" })).status, 405);
  assert.equal(await (await fetch(`${origin}/search/`, { method: "HEAD" })).text(), "");
});

test("live prefix filtering excludes fuzzy matches while retaining provider pagination", () => {
  const results = { total: 40, totalPages: 2, hasNext: true, devices: [
    { name: "Apple MacBook Air", brand: "Apple" },
    { name: "MacBook Pro", brand: "Apple" },
    { name: "ThinkPad", brand: "Lenovo" },
  ] };
  const filtered = filterDevicePrefixes(results, " mAc ");
  assert.deepEqual(filtered.devices.map(item => item.name), ["Apple MacBook Air", "MacBook Pro"]);
  assert.equal(filtered.total, 40);
  assert.equal(filtered.hasNext, true);
  assert.equal(results.devices.length, 3);
});
