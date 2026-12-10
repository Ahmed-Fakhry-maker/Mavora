import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { createCatalogSearchHandler } from "../scripts/catalog-search.mjs";
import { filterDevicePrefixes } from "../scripts/live-devices.mjs";
import { paginateProducts, catalogStatus } from "../src/scripts/search.js";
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
  assert.ok(html.includes(catalogStatus(paginateProducts(products, { q: "aPp" }), "devices")));
  assert.match(html, /value="aPp"/);
  assert.equal((html.match(/<article class="product-card"/g) || []).length, paginateProducts(products, { q: "aPp" }).items.length);
  assert.match(await (await fetch(`${origin}/search/?q=missing-model`)).text(), /0 devices found/);
  for (const route of ["/browse/", "/browse/mobile-phones/", "/sample-laptops/", "/mobile-phones/"]) {
    const page = await (await fetch(`${origin}${route}?page=9`)).text();
    assert.equal((page.match(/<article class="product-card"/g) || []).length, 4);
    assert.match(page, /Showing 97–100 of 100/);
    assert.match(page, /data-catalog-page="8"/);
    assert.match(page, /aria-current="page">9/);
    assert.doesNotMatch(page, /rel="next"/);
  }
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
