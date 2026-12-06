import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import {
  createLaptopPageHandler,
  normalizeLaptopListing,
  normalizeFullLaptop,
} from "../scripts/laptops.mjs";
import { createTechSpecsClient } from "../scripts/techspecs.mjs";
import { TechSpecsError } from "../scripts/techspecs.mjs";
import { laptopImage, laptopCardImage } from "../src/templates/laptop-images.mjs";

test("laptop photos match known models and disclose unmatched reference imagery", () => {
  const exact = laptopImage({ brand: "Dell", name: "Dell XPS 13 9310", version: "16 GB" });
  assert.equal(exact.src, "/images/laptops/1004-1.webp");
  assert.equal(exact.matched, true);
  const unknown = laptopImage({ brand: "Dell", name: "XPS 13 93100" });
  assert.equal(unknown.matched, false);
  assert.match(laptopCardImage({ brand: "HP", name: "Unknown model" }), /Illustrative image/);
  assert.match(laptopCardImage({ brand: "Apple", name: "MacBook Air M2" }), /Model reference/);
});

// Synthetic records keep repeatable checks independent of the provider quota.
const id = "111111111111111111111111";
const listing = {
  status: "success",
  total_results: 1000,
  total_pages: 50,
  page: 0,
  data: [
    {
      Product: {
        id,
        Brand: "Test Brand",
        Model: "",
        Category: "Laptops",
        Version: "",
      },
    },
  ],
};
const detail = {
  status: "success",
  data: {
    _id: id,
    Product: {
      Model: "Test laptop <script>",
      Brand: "Test Brand",
      Category: "Laptops",
      Version: "TEST-1",
    },
    Inside: { RAM: { Capacity: "16 GB", Unknown: null }, HasFan: false },
    Ports: [{ Name: "USB-C", Count: 2 }],
    Metadata: { Origin: "Synthetic fixture" },
    added_on: "2025-01-01",
    Empty: [],
    No: { HDMI: "HDMI" },
  },
};

async function start(t, client) {
  const handler = createLaptopPageHandler(client);
  const server = createServer(async (request, response) => {
    if (!(await handler(request, response))) {
      response.writeHead(404);
      response.end();
    }
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(
    () =>
      new Promise((resolve) => {
        server.closeAllConnections();
        server.close(resolve);
      }),
  );
  return `http://127.0.0.1:${server.address().port}`;
}

test("full laptop records preserve nested arrays, empty fields, booleans, scalar fields and metadata", () => {
  const record = normalizeFullLaptop(detail, id);
  const rows = record.groups.flatMap((group) => group.rows);
  assert.ok(
    rows.some(
      ([key, value]) => key === "RAM · Unknown" && value === "Not provided",
    ),
  );
  assert.ok(
    rows.some(([key, value]) => key === "Item 1 · Count" && value === "2"),
  );
  assert.ok(rows.some(([key, value]) => key === "HasFan" && value === "No"));
  assert.ok(rows.some(([, value]) => value === "Synthetic fixture"));
  assert.ok(rows.some(([, value]) => value === "2025-01-01"));
  assert.ok(rows.some(([, value]) => value === id));
  assert.throws(
    () => normalizeFullLaptop(detail, "222222222222222222222222"),
    /Invalid laptop/,
  );
});

test("blank provider model names remain identifiable without breaking the laptop listing", () => {
  const result = normalizeLaptopListing(listing);
  assert.equal(result.devices[0].name, "Test Brand · model not provided");
  assert.equal(result.totalPages, 50);
  assert.equal(result.hasNext, true);
  assert.throws(
    () =>
      normalizeLaptopListing({
        ...listing,
        data: [...listing.data, ...listing.data],
      }),
    /Invalid laptop/,
  );
});

test("complete laptop records use real manufacturer part numbers when Model is blank", () => {
  const record = structuredClone(detail);
  record.data.Product.Model = "";
  record.data.Product["Part Number"] = "TEST-EXACT-123";
  record.data.Product.Version = "";
  const result = normalizeFullLaptop(record, id);
  assert.equal(result.name, "Test Brand TEST-EXACT-123");
  assert.equal(result.version, "TEST-EXACT-123");
});

test("laptop page lists all available configurations with tab links and full-page fallback", async (t) => {
  let detailCalls = 0;
  const origin = await start(t, {
    list: async (params) => {
      assert.deepEqual(params, { category: "Laptops", page: 0, size: 20 });
      return listing;
    },
    details: async () => {
      detailCalls++;
      return detail;
    },
  });
  let response = await fetch(`${origin}/laptops/`);
  let html = await response.text();
  assert.equal(response.status, 200);
  assert.equal(detailCalls, 0);
  assert.match(html, /1,000 available configurations · Page 1 of 50/);
  assert.match(html, /data-laptop-tab=/);
  assert.match(html, /Retrieve all specifications on this page/);
  response = await fetch(`${origin}/laptops/?id=${id}`);
  html = await response.text();
  assert.equal(detailCalls, 1);
  assert.match(html, /Test laptop &lt;script&gt;/);
  assert.match(html, /Synthetic fixture/);
  assert.match(html, /data-state="loaded"/);
});

test("laptop fragments provide escaped full specifications and sanitize quota errors", async (t) => {
  let blocked = false;
  const origin = await start(t, {
    details: async () => {
      if (blocked) throw new TechSpecsError("secret provider message", 429);
      return detail;
    },
  });
  let response = await fetch(`${origin}/api/laptops/${id}`);
  assert.equal(response.headers.get("cache-control"), "no-store");
  const data = await response.json();
  assert.equal(data.id, id);
  assert.match(data.cardImage, /<img /);
  assert.match(data.cardImage, /Illustrative image/);
  assert.match(data.html, /&lt;script&gt;/);
  assert.doesNotMatch(data.html, /<script>/);
  blocked = true;
  response = await fetch(`${origin}/api/laptops/${id}`);
  assert.equal(response.status, 429);
  assert.match((await response.json()).error, /request limit/);
});

test("invalid requests and HEAD never consume laptop quota", async (t) => {
  const fail = () => assert.fail("Unexpected provider request");
  const origin = await start(t, { list: fail, search: fail, details: fail });
  assert.equal(
    (await fetch(`${origin}/laptops/`, { method: "HEAD" })).status,
    200,
  );
  assert.equal(
    (await fetch(`${origin}/api/laptops/${id}`, { method: "HEAD" })).status,
    200,
  );
  for (const path of [
    "/laptops/?page=-1",
    "/laptops/?id=bad",
    "/api/laptops/bad",
  ])
    assert.equal((await fetch(origin + path)).status, 400);
  assert.equal(
    (await fetch(`${origin}/laptops/`, { method: "POST" })).status,
    405,
  );
});

test("complete laptop listing calls the documented query-free endpoint with credentials in headers", async () => {
  const client = createTechSpecsClient({
    apiId: "test-id",
    apiKey: "test-key",
    fetcher: async (url, options) => {
      assert.equal(url.pathname, "/v5/products/search/");
      assert.equal(url.searchParams.has("query"), false);
      assert.equal(url.searchParams.get("page"), "3");
      assert.equal(options.headers["x-api-id"], "test-id");
      return Response.json(listing);
    },
  });
  await client.list({ category: "Laptops", page: 3 });
  assert.throws(() => client.list({ page: -1 }), /Invalid search/);
});
