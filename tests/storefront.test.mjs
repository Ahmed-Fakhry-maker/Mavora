import { test } from "node:test";
import assert from "node:assert/strict";
import { startCommerceServer, ids } from "./helpers/commerce-server.mjs";

test("home and Browse follow provider taxonomy, preserve category pagination and separate the archive", async t => {
  const shop = await startCommerceServer({ accountsEnabled: false });
  t.after(shop.close);
  const category = shop.state.categories[0];
  // An unfamiliar provider category must appear without editing a template.
  shop.state.categories.push({ _id: "6439d61c0049ad0b52b90051", name: "New & <Seasonal>", image: "https://unapproved.example/photo.jpg" });
  const home = await (await fetch(shop.url + "/")).text();
  assert.match(home, /A good find/);
  assert.equal((home.match(/class="category-tile"/g) || []).length, 3);
  assert.match(home, /New &amp; &lt;Seasonal&gt;/);
  assert.match(home, /src="\/images\/shop-unavailable.svg"/);
  assert.doesNotMatch(home, /class="browse-navigation"|class="hero-laptop"|data-product-id=/);
  const browse = await (await fetch(`${shop.url}/browse/?category=${category._id}&page=2`)).text();
  assert.match(browse, /<h1>Women&#39;s Fashion<\/h1>/);
  assert.match(browse, /Page 2 of 2/);
  assert.equal((browse.match(/data-provider="route"/g) || []).length, 1);
  assert.match(browse, new RegExp(`href="/browse/\\?category=${category._id}&amp;page=1"`));
  assert.ok(shop.state.calls.some(c => c.query.get("category[in]") === category._id));
  const empty = await (await fetch(`${shop.url}/browse/?category=${shop.state.categories[1]._id}`)).text();
  assert.match(empty, /<h1>Electronics<\/h1>/);
  assert.match(empty, /No products in Electronics right now/);
  assert.doesNotMatch(empty, /data-provider="route"/);
  const detail = await (await fetch(`${shop.url}/shop/products/${ids.product}/`)).text();
  assert.match(detail, new RegExp(`/browse/\\?category=${category._id}`));
  const head = await fetch(shop.url + "/browse/", { method: "HEAD" });
  assert.equal(head.status, 200);
  assert.equal(await head.text(), "");
  const redirect = await fetch(`${shop.url}/browse?category=${category._id}`, { redirect: "manual" });
  assert.equal(redirect.status, 308);
  assert.equal(redirect.headers.get("location"), `/browse/?category=${category._id}`);
});

test("provider failure is visible on the homepage and never substitutes device samples", async t => {
  const shop = await startCommerceServer();
  t.after(shop.close);
  shop.state.categories[0]._id = "broken-provider-category";
  const result = await fetch(shop.url + "/");
  assert.equal(result.status, 502);
  const html = await result.text();
  assert.match(html, /The shop needs a moment/);
  assert.doesNotMatch(html, /data-provider="route"|data-product-id=/);
});
