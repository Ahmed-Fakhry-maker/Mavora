import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  selectProducts,
  validSelection,
  readState,
  stateURL,
} from "../src/scripts/search.js";
import { fetchUpdates, normalizeUpdates } from "../src/scripts/api.js";
import { validateProducts } from "../scripts/validate-data.mjs";
const catalog = JSON.parse(readFileSync("src/data/products.json", "utf8"));
const products = catalog.filter(product => product.id >= 78 && product.id <= 82);

test("both collections contain 12 distinct real models with local images and model descriptions", () => {
  assert.equal(validateProducts(catalog).length, 24);
  for (const category of ["laptops", "mobile-phones"]) {
    const collection = catalog.filter(product => product.category === category);
    assert.equal(collection.length, 12);
    assert.equal(new Set(collection.map(product => product.slug)).size, 12);
    assert.equal(new Set(collection.map(product => product.images[0].src)).size, 12);
    assert.equal(new Set(collection.map(product => product.description)).size, 12);
    assert.ok(collection.every(product => product.description.length > 100));
    assert.ok(collection.every(product => product.source.startsWith("https://")));
    const brands = [...new Set(collection.map(product => product.brand))];
    assert.ok(brands.every(brand => collection.filter(product => product.brand === brand).length > 1));
  }
});

test("search combines normalized title, brand, budget and sorting without changing the source", () => {
  const original = products.map((product) => product.id);
  assert.deepEqual(
    selectProducts(products, { q: "  DELL  " }).map((product) => product.id),
    [82],
  );
  assert.deepEqual(
    selectProducts(products, { brand: "Apple", budget: "1500" }),
    [],
  );
  assert.deepEqual(
    selectProducts(products, { budget: "1500", sort: "price-asc" }).map(
      (product) => product.id,
    ),
    [81, 80, 82],
  );
  assert.deepEqual(
    selectProducts(products, { sort: "price-desc" }).map(
      (product) => product.id,
    ),
    [78, 79, 82, 80, 81],
  );
  assert.equal(selectProducts(products, { q: "missing model" }).length, 0);
  assert.equal(selectProducts(products, { q: "" }).length, 5);
  assert.deepEqual(
    products.map((product) => product.id),
    original,
  );
});
test("prefix search includes all matching names and brands and excludes internal substrings", () => {
  const names = q => selectProducts(catalog, { q }).map(product => product.name);
  assert.equal(names("aPp").length, 6);
  assert.equal(names("  Apple   MacBook  ").length, 3);
  assert.equal(names("iPh").length, 3);
  assert.equal(names("Samsung G").length, 3);
  assert.deepEqual(names("Book"), []);
  assert.deepEqual(names("13 Pro"), []);
  assert.deepEqual(names("<script>"), []);
  assert.equal(names("   ").length, catalog.length);
});

test("shortlists reject unknown IDs, deduplicate and cap at three", () => {
  assert.deepEqual(
    validSelection(["78", "78", "invalid", "81", "82", "80"], products),
    ["78", "81", "82"],
  );
  assert.deepEqual(validSelection(["<script>", "999"], products), []);
});
test("filter URLs round trip reserved characters and preserve only supported fields", () => {
  const state = {
    q: "Dell & Apple",
    brand: "",
    budget: "1500",
    sort: "price-asc",
  };
  const url = stateURL(state, "/laptops/");
  assert.deepEqual(readState(url.slice(url.indexOf("?"))), state);
  assert.equal(
    stateURL({ q: "", sort: "", brand: "", budget: "" }, "/laptops/"),
    "/laptops/",
  );
  assert.equal(readState("?q=test&unsafe=true").unsafe, undefined);
});
test("data validation blocks duplicates, missing local images and unverified published offers", () => {
  assert.equal(validateProducts(products).length, 5);
  const copy = () => structuredClone(products);
  let invalid = copy();
  invalid[1].slug = invalid[0].slug;
  assert.throws(() => validateProducts(invalid), /duplicate product slug/);
  invalid = copy();
  invalid[0].status = "published";
  assert.throws(() => validateProducts(invalid), /Published products require/);
  invalid = copy();
  invalid[0].images[0].src = "/missing.webp";
  assert.throws(() => validateProducts(invalid), /Missing local image/);
  invalid = copy();
  invalid[0].priceAmount = -1;
  assert.throws(() => validateProducts(invalid), /Invalid price/);
});
test("API updates validate prices and omit unsafe or irrelevant external fields", () => {
  const update = normalizeUpdates({
    products: [
      {
        id: 78,
        title: "<img onerror=alert(1)>",
        price: 1234,
        thumbnail: "javascript:alert(1)",
        stock: 99,
      },
    ],
  });
  assert.deepEqual(update, [{ id: 78, priceAmount: 1234 }]);
  for (const data of [
    {},
    { products: [] },
    { products: [{ id: 78, title: "Laptop", price: "bad" }] },
  ])
    assert.throws(() => normalizeUpdates(data));
});
test("request success, HTTP failure, malformed data, network failure and timeout settle correctly", async () => {
  assert.deepEqual(
    await fetchUpdates(async () => ({
      ok: true,
      json: async () => ({
        products: [{ id: 78, title: "Laptop", price: 1500 }],
      }),
    })),
    [{ id: 78, priceAmount: 1500 }],
  );
  await assert.rejects(
    fetchUpdates(async () => ({ ok: false, status: 503 })),
    /503/,
  );
  await assert.rejects(
    fetchUpdates(async () => ({ ok: true, json: async () => ({}) })),
    /Invalid product response/,
  );
  await assert.rejects(
    fetchUpdates(async () => {
      throw new TypeError("Network unavailable");
    }),
    /Network unavailable/,
  );
  await assert.rejects(
    fetchUpdates(
      (url, { signal }) =>
        new Promise((resolve, reject) =>
          signal.addEventListener("abort", () =>
            reject(Object.assign(new Error("Timeout"), { name: "AbortError" })),
          ),
        ),
      10,
    ),
    { name: "AbortError" },
  );
});
