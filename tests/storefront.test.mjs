import { test } from "node:test";
import assert from "node:assert/strict";
import { startCommerceServer, ids } from "./helpers/commerce-server.mjs";

test("legacy Browse URLs redirect directly to Shop without fetching products or creating a session", async t => {
  for (const enabled of [true, false]) {
    const shop = await startCommerceServer({ enabled });
    t.after(shop.close);
    const query = `?category=${ids.product}&brand=${ids.other}&min=100&sort=price&page=2`;
    for (const path of ["/browse", "/browse/", "/shop"]) {
      for (const method of ["GET", "HEAD"]) {
        const response = await fetch(shop.url + path + query, { method, redirect: "manual" });
        assert.equal(response.status, 308);
        assert.equal(response.headers.get("location"), "/shop/" + query);
        assert.equal(response.headers.get("set-cookie"), null);
        assert.equal(await response.text(), "");
      }
    }
    assert.equal(shop.state.calls.length, 0);
  }
});

test("home and Shop use only provider taxonomy and preserve category pagination", async t => {
  const shop = await startCommerceServer({ accountsEnabled: false });
  t.after(shop.close);
  const category = shop.state.categories[0];
  // An unfamiliar provider category must appear without editing a template.
  shop.state.categories.push({ _id: "6439d61c0049ad0b52b90051", name: "New & <Seasonal>", image: "https://unapproved.example/photo.jpg" });
  const home = await (await fetch(shop.url + "/")).text();
  assert.equal((home.match(/disabled title="Cart services are currently unavailable">Add to cart/g) || []).length, 6);
  assert.doesNotMatch(home, /action="\/api\/commerce\/cart-add"/);
  assert.match(home, /A good find/);
  assert.match(home, /href="\/shop\/">Shop<\/a>/);
  assert.doesNotMatch(home, /href="\/browse\//);
  assert.equal((home.match(/class="category-tile"/g) || []).length, 3);
  assert.match(home, /New &amp; &lt;Seasonal&gt;/);
  assert.match(home, /src="\/images\/shop-unavailable.svg"/);
  assert.doesNotMatch(home, /class="browse-navigation"|class="hero-laptop"|data-product-id=/);
  assert.doesNotMatch(home, /Device guide archive|Sample laptops|Sample phones|DummyJSON|TechSpecs|href="\/(?:laptops|mobile-phones|devices|compare|guides|sample-search|sample-laptops)\//);
  const browse = await (await fetch(`${shop.url}/shop/?category=${category._id}&page=2`)).text();
  assert.equal((browse.match(/disabled title="Cart services are currently unavailable">Add to cart/g) || []).length, 1);
  assert.match(browse, /<h1>Women&#39;s Fashion<\/h1>/);
  assert.match(browse, /Page 2 of 2/);
  assert.match(browse, /href="\/shop\/" aria-current="page">Shop<\/a>/);
  assert.match(browse, /<form action="\/shop\/" method="get"/);
  assert.doesNotMatch(browse, /href="\/browse\//);
  assert.equal((browse.match(/data-provider="route"/g) || []).length, 1);
  assert.match(browse, new RegExp(`href="/shop/\\?category=${category._id}&amp;page=1"`));
  assert.ok(shop.state.calls.some(c => c.query.get("category[in]") === category._id));
  const empty = await (await fetch(`${shop.url}/shop/?category=${shop.state.categories[1]._id}`)).text();
  assert.match(empty, /<h1>Electronics<\/h1>/);
  assert.match(empty, /No products in Electronics right now/);
  assert.doesNotMatch(empty, /data-provider="route"/);
  const detail = await (await fetch(`${shop.url}/shop/products/${ids.product}/`)).text();
  assert.match(detail, new RegExp(`/shop/\\?category=${category._id}`));
  const head = await fetch(shop.url + "/shop/", { method: "HEAD" });
  assert.equal(head.status, 200);
  assert.equal(await head.text(), "");
  const redirect = await fetch(`${shop.url}/shop?category=${category._id}`, { redirect: "manual" });
  assert.equal(redirect.status, 308);
  assert.equal(redirect.headers.get("location"), `/shop/?category=${category._id}`);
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

test("an empty API Mobiles category never adds local phones or laptop categories", async t => {
  const shop = await startCommerceServer({ accountsEnabled: false });
  t.after(shop.close);
  const category = shop.state.categories[1];
  category.name = "Mobiles";
  const home = await (await fetch(shop.url + "/")).text();
  assert.match(home, />Mobiles</);
  assert.doesNotMatch(home, />Laptops</);
  const result = await fetch(`${shop.url}/shop/?category=${category._id}`);
  assert.equal(result.status, 200);
  const html = await result.text();
  assert.match(html, /No products in Mobiles right now/);
  assert.doesNotMatch(html, /data-provider="route"|data-product-id=|iPhone|MacBook|DummyJSON|TechSpecs/);
});
