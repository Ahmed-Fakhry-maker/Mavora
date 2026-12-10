// Explicit, read-only contract check. Never authenticates or creates provider data.
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { createRouteClient } from "./route-api.mjs";
import { collection, product, taxonomy } from "./commerce-models.mjs";
const client = createRouteClient();
const get = (path, query) => client.request(`/api/v1/${path}`, { query });
const raw = await get("products", { limit: 2, page: 1 });
const products = collection(raw, product);
assert.equal(products.page, 1);
assert.equal(products.items.length, 2);
const first = products.items[0];
const detail = product((await get(`products/${first.id}`)).data);
assert.equal(detail.id, first.id);
const categories = collection(await get("categories", { limit: 50 }), taxonomy);
const brands = collection(await get("brands", { limit: 2 }), taxonomy);
const mobiles = categories.items.find((c) => c.name === "Mobiles");
const electronics = categories.items.find((c) => c.name === "Electronics");
const fits = {};
for (const [name, query] of Object.entries({
  mobiles: mobiles && { "category[in]": mobiles.id },
  electronics: electronics && { "category[in]": electronics.id },
  laptops: { keyword: "laptop" },
  empty: { keyword: "zzzzmavoranotfound" },
    substring: { keyword: "hawl" },
    knownTitle: { keyword: first.title },
  bounds: { page: 999 },
  price: { sort: "-price", "price[gte]": 1000, "price[lte]": 5000 },
})) {
  if (!query) continue;
  const result = collection(
    await get("products", { limit: 2, ...query }),
    product,
  );
  fits[name] = {
    total: result.total,
    page: result.page,
    pages: result.pages,
    returned: result.items.length,
    titles: result.items.map((p) => p.title),
  };
  if (name === "price")
    assert.ok(result.items.every((p) => p.price >= 1000 && p.price <= 5000));
}
console.log(
  JSON.stringify(
    {
      checkedAt: new Date().toISOString(),
      total: products.total,
      categories: categories.items,
      brands: brands.total,
      currency:
        "Not supplied by product responses; operator verification required",
      fits,
    },
    null,
    2,
  ),
);
if (process.argv.includes("--write-fixtures")) {
  // Product/taxonomy fields only. No user information, reviews, tokens or checkout URLs.
  const p = raw.data[0];
  const sanitized = Object.fromEntries(
    [
      "_id",
      "title",
      "description",
      "price",
      "quantity",
      "imageCover",
      "images",
      "ratingsAverage",
      "ratingsQuantity",
    ].map((key) => [key, p[key]]),
  );
  for (const key of ["brand", "category"])
    sanitized[key] = { _id: p[key]._id, name: p[key].name };
  await mkdir("tests/fixtures", { recursive: true });
  await writeFile(
    "tests/fixtures/route-public.json",
    JSON.stringify(
      {
        results: raw.results,
        metadata: { ...raw.metadata, limit: 1, numberOfPages: raw.results },
        data: [sanitized],
      },
      null,
      2,
    ) + "\n",
  );
}
