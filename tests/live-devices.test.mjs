import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import {
  createDevicePageHandler,
  normalizeDeviceSearch,
  normalizeDeviceDetails,
} from "../scripts/live-devices.mjs";
import { TechSpecsError } from "../scripts/techspecs.mjs";

// Synthetic fixtures, not persisted TechSpecs content.
const id = "111111111111111111111111";
const search = {
  status: "success",
  total_results: 22,
  total_pages: 3,
  page: 0,
  data: [
    {
      Product: {
        id,
        Model: "Test Laptop <script>",
        Brand: "Test Brand",
        Category: "Laptops",
        Version: "T-1",
      },
      "Release Date": "2025-01-01",
    },
  ],
};
const details = {
  status: "success",
  data: {
    _id: id,
    Product: {
      Model: "Test Laptop",
      Brand: "Test Brand",
      Category: "Laptops",
      Version: "T-1",
      english_id: id,
    },
    Inside: {
      RAM: { Capacity: "16 GB", Unknown: "" },
      Storage: { Capacity: null },
    },
    No: { Touchscreen: "Touchscreen" },
    Metadata: { private: "internal-data" },
  },
};

async function start(t, client) {
  const handler = createDevicePageHandler(client);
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

test("device search renders provider records, encoded links and pagination over HTTP", async (t) => {
  const url = await start(t, {
    search: async (params) => {
      assert.deepEqual(params, {
        query: "Test",
        category: "Laptops",
        page: 0,
      });
      return search;
    },
  });
  const response = await fetch(`${url}/devices/?q=Test`);
  const html = await response.text();
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.match(html, /1 names starting with.*22 provider matches/);
  assert.match(html, /Test Laptop &lt;script&gt;/);
  assert.match(html, /Configuration T-1/);
  assert.match(html, /Next page/);
  assert.match(html, new RegExp(`id=${id}`));
  assert.match(html, /class="wrap commerce-page device-specs live-devices"/);
  assert.match(html, /aria-label="Device specifications"/);
  assert.match(html, /href="\/shop\/">Back to Shop/);
  assert.doesNotMatch(html, /class="browse-navigation"|data-site-search/);
  assert.doesNotMatch(html, /<script>Test|internal-data/);
});

test("landing, HEAD and invalid requests consume no provider quota", async (t) => {
  const url = await start(t, {
    search: () => assert.fail("Unexpected API request"),
    details: () => assert.fail("Unexpected API request"),
  });
  assert.equal((await fetch(`${url}/devices/`)).status, 200);
  assert.equal(
    (await fetch(`${url}/devices/?q=Test`, { method: "HEAD" })).status,
    200,
  );
  for (const query of [
    "category=Other",
    "page=NaN&q=Test",
    "page=-1",
    "id=invalid",
    `q=${"a".repeat(201)}`,
  ])
    assert.equal((await fetch(`${url}/devices/?${query}`)).status, 400);
  const response = await fetch(`${url}/devices/`, { method: "POST" });
  assert.equal(response.status, 405);
  assert.equal(response.headers.get("allow"), "GET, HEAD");
});

test("device details render real fields without internal metadata or guessed values", async (t) => {
  const url = await start(t, {
    details: async (productId) => {
      assert.equal(productId, id);
      return details;
    },
  });
  const response = await fetch(`${url}/devices/?id=${id}`);
  const html = await response.text();
  assert.equal(response.status, 200);
  assert.match(html, /RAM · Capacity/);
  assert.match(html, /16 GB/);
  assert.match(html, /Not included/);
  assert.match(html, /href="\/shop\/">Back to Shop/);
  assert.doesNotMatch(html, /class="browse-navigation"|data-site-search/);
  assert.doesNotMatch(html, /internal-data|Unknown<|Storage · Capacity/);
});

test("quota and provider failures preserve search and never reveal provider errors", async (t) => {
  for (const status of [401, 403, 404, 429, 503]) {
    const url = await start(t, {
      search: async () => {
        throw new TechSpecsError("secret credential", status);
      },
    });
    const response = await fetch(`${url}/devices/?q=Test`);
    const html = await response.text();
    assert.equal(
      response.status,
      status === 429 || status === 404 ? status : 502,
    );
    assert.match(html, /value="Test"/);
    assert.doesNotMatch(html, /secret credential/);
  }
});

test("device response validation rejects missing identities and mismatched configurations", () => {
  assert.throws(
    () => normalizeDeviceSearch({ status: "success", data: [] }),
    /invalid search response/,
  );
  assert.throws(
    () =>
      normalizeDeviceSearch({
        ...search,
        data: [{ Product: { Model: "Test" } }],
      }),
    /invalid device record/,
  );
  assert.throws(
    () => normalizeDeviceDetails(details, "222222222222222222222222"),
    /invalid specification record/,
  );
});
