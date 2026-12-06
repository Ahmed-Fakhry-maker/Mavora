import { test } from "node:test";
import assert from "node:assert/strict";
import { createTechSpecsClient } from "../scripts/techspecs.mjs";

const credentials = { apiId: "test-id", apiKey: "test-secret" };

test("TechSpecs requires both credentials before making a request", async () => {
  let called = false;
  const client = createTechSpecsClient({
    apiId: "",
    apiKey: "test-secret",
    fetcher: async () => {
      called = true;
    },
  });
  await assert.rejects(client.search({ query: "MacBook Air" }), /Set both/);
  assert.equal(called, false);
});

test("TechSpecs sends credentials only in headers to the fixed provider origin", async () => {
  const client = createTechSpecsClient({
    ...credentials,
    fetcher: async (url, options) => {
      assert.equal(url.origin, "https://api.techspecs.io");
      assert.equal(url.pathname, "/v5/products/search");
      assert.equal(url.searchParams.get("query"), "Dell & Apple");
      assert.equal(url.searchParams.get("category"), "Laptops");
      assert.equal(url.searchParams.get("page"), "0");
      assert.ok(!url.href.includes(credentials.apiKey));
      assert.equal(options.headers["x-api-id"], credentials.apiId);
      assert.equal(options.headers["x-api-key"], credentials.apiKey);
      assert.equal(options.redirect, "error");
      return Response.json({ status: "success", data: [] });
    },
  });
  assert.deepEqual(
    await client.search({ query: "Dell & Apple", category: "Laptops" }),
    { status: "success", data: [] },
  );
});

test("TechSpecs errors omit upstream bodies and secrets", async () => {
  for (const status of [401, 403, 404, 429, 503]) {
    const client = createTechSpecsClient({
      ...credentials,
      fetcher: async () => new Response("account info test-secret", { status }),
    });
    await assert.rejects(client.search({ query: "iPhone" }), (error) => {
      assert.equal(error.status, status);
      assert.doesNotMatch(error.message, /test-secret|account info/);
      return true;
    });
  }
});

test("TechSpecs rejects malformed responses, transport errors and invalid input", async () => {
  for (const response of [
    new Response("not JSON"),
    Response.json(null),
    Response.json([]),
    Response.json({ status: "fail" }),
  ]) {
    const client = createTechSpecsClient({
      ...credentials,
      fetcher: async () => response,
    });
    await assert.rejects(
      client.search({ query: "iPhone" }),
      /invalid product response/,
    );
  }
  for (const [name, message] of [
    ["TimeoutError", /timed out/],
    ["TypeError", /Could not connect/],
  ]) {
    const client = createTechSpecsClient({
      ...credentials,
      fetcher: async () => {
        throw Object.assign(new Error("test-secret"), { name });
      },
    });
    await assert.rejects(client.search({ query: "iPhone" }), message);
  }
  const client = createTechSpecsClient(credentials);
  assert.throws(() => client.search({ query: "" }), /device name/);
  assert.throws(
    () => client.search({ query: "iPhone", category: "phones" }),
    /Category/,
  );
  assert.throws(
    () => client.search({ query: "iPhone", size: 500 }),
    /result count/,
  );
  assert.throws(
    () => client.search({ query: "iPhone", size: 1 }),
    /result count/,
  );
  assert.throws(
    () => client.details("../search"),
    /Invalid TechSpecs product ID/,
  );
});

test("TechSpecs details use the provider product ID and English specifications", async () => {
  const client = createTechSpecsClient({
    ...credentials,
    fetcher: async (url) => {
      assert.equal(url.pathname, "/v5/products/63e96260ff7af4b68a304765");
      assert.equal(url.searchParams.get("lang"), "en");
      return Response.json({ status: "success", data: { product: {} } });
    },
  });
  await client.details("63e96260ff7af4b68a304765");
});
