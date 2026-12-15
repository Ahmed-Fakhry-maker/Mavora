import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { once } from "node:events";
import { rename } from "node:fs/promises";
import { resolve } from "node:path";
import { assertSecured } from "./helpers/headers.mjs";

async function occupy(t, port = 0) {
  const server = createServer();
  server.listen(port, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise((resolve) => server.close(resolve)));
  return server.address().port;
}

function launch(t, port, overrides = {}) {
  const env = { ...process.env, ...overrides };
  env.COMMERCE_ENABLED = "false";
  delete env.PORT;
  if (port !== undefined) env.PORT = String(port);
  const child = spawn(process.execPath, ["scripts/serve.mjs"], {
    env,
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  child.stdout.on("data", (data) => (output += data));
  child.stderr.on("data", (data) => (output += data));
  const exited = once(child, "exit");
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) child.kill();
    await exited;
  });
  return {
    exited,
    output: () => output,
    async url() {
      for await (const chunk of child.stdout) {
        const match = output.match(/Mavora is running at (http:\/\/[^\s]+)/);
        if (match) return match[1];
      }
      throw new Error(`Server exited before listening: ${output}`);
    },
  };
}

test(
  "dev server serves the site on a fallback port when 8765 is occupied",
  { timeout: 15000 },
  async (t) => {
    try {
      await occupy(t, 8765);
    } catch (error) {
      // A pre-existing listener also supplies the conflict being tested.
      if (error.code !== "EADDRINUSE") throw error;
    }
    const server = launch(t);
    const url = await server.url();
    const port = Number(new URL(url).port);
    assert.ok(port > 8765 && port <= 8785);
    assert.match(server.output(), /Port 8765 is in use; trying 8766/);
    const response = await fetch(url, { signal: AbortSignal.timeout(5000) });
    assert.equal(response.status, 200);
    assert.match(await response.text(), /Mavora/);
    for (const path of [
      "/sample-laptops/", "/laptops/", "/laptops/apple-macbook-pro-14/",
      "/mobile-phones/", "/mobile-phones/apple-iphone-13-pro/",
      "/browse/mobile-phones/", "/browse/mobile-phones/compare/",
      "/search/", "/sample-search/", "/compare/", "/devices/", "/guides/",
      "/19-%20DynamicPage.html", "/data/products.json",
      "/images/laptops/78-1.webp", "/images/mobile-phones/3000-1.jpg",
      "/scripts/api.js", "/scripts/laptop-tabs.js", "/api/laptops/example",
    ]) {
      const retired = await fetch(url + path, { signal: AbortSignal.timeout(5000) });
      assert.equal(retired.status, 404, path);
      assert.doesNotMatch(await retired.text(), /data-product-id=|DummyJSON|TechSpecs/);
    }
    // Rebuilding temporarily removes generated files, including the 404 page.
    // The server must still answer and remain alive during that interval.
    const errorPage = resolve("dist/404.html");
    const backup = resolve("dist/404-rebuild-test.html");
    await rename(errorPage, backup);
    try {
      const missing = await fetch(`${url}/missing-during-rebuild/`, { signal: AbortSignal.timeout(5000) });
      assert.equal(missing.status, 404);
      assert.match(await missing.text(), /Mavora/);
    } finally {
      await rename(backup, errorPage);
    }
    assert.equal((await fetch(url)).status, 200);
  },
);

test(
  "an occupied explicit PORT exits with an actionable error",
  { timeout: 15000 },
  async (t) => {
    const port = await occupy(t);
    const server = launch(t, port);
    const [code] = await server.exited;
    assert.equal(code, 1);
    assert.match(server.output(), new RegExp(`port ${port} is in use`));
    assert.match(server.output(), /Set PORT to an available port/);
    assert.doesNotMatch(server.output(), /Unhandled|Mavora is running/);
  },
);

test(
  "an invalid PORT exits with a clear validation error",
  { timeout: 15000 },
  async (t) => {
    const server = launch(t, "invalid");
    const [code] = await server.exited;
    assert.equal(code, 1);
    assert.match(
      server.output(),
      /PORT must be an integer between 1 and 65535/,
    );
  },
);

test(
  "watched development uses a fallback when the default port is occupied",
  { timeout: 15000 },
  async t => {
    try {
      await occupy(t, 8765);
    } catch (error) {
      if (error.code !== "EADDRINUSE") throw error;
    }
    const server = launch(t, undefined, { MAVORA_DEV_SERVER: "true" });
    const url = await server.url();
    const port = Number(new URL(url).port);
    assert.ok(port > 8765 && port <= 8785);
    assert.match(server.output(), /Port 8765 is in use; trying 8766/);
    assert.equal((await fetch(url)).status, 200);
  },
);

// Here, because tests in one file take turns and others in this file rebuild dist/.
test("every kind of response has the same security headers", { timeout: 60000 }, async (t) => {
  const env = { ...process.env, PORT: "0", COMMERCE_ENABLED: "true", FIREBASE_API_KEY: "", FIREBASE_PROJECT_ID: "", DATABASE_URL: "", COMMERCE_SESSION_FILE: "", NODE_ENV: "development" };
  for (let port = 8911; ; port++) {
    const child = spawn(process.execPath, ["scripts/serve.mjs"], { env: { ...env, PORT: String(port) }, stdio: ["ignore", "pipe", "pipe"] });
    let output = "";
    for (const stream of [child.stdout, child.stderr]) stream.on("data", (data) => { output += data; });
    const exited = once(child, "exit");
    while (!/running at/.test(output) && child.exitCode === null) await new Promise((resolve) => setTimeout(resolve, 50));
    if (child.exitCode !== null) {
      assert.ok(/is in use/.test(output) && port < 8920, output);
      continue;
    }
    t.after(async () => { child.kill(); await exited; });
    const base = `http://127.0.0.1:${port}`;
    for (const [path, status, options] of [
      ["/", 200], ["/shop/", 200], ["/shop/products/products-1/", 200], ["/shop/products/nope/", 404], ["/about/", 200], ["/privacy/", 200],
      ["/account/sign-in/", 200], ["/cart/", 200], ["/cart", 303], ["/browse/", 308], ["/missing/", 404], ["/api/commerce/categories", 200], ["/api/commerce/nope", 404],
      ["/api/commerce/cart-add", 403, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }],
      ["/styles/site.css", 200], ["/scripts/app.js", 200], ["/favicon.svg", 200],
    ]) {
      const response = await fetch(base + path, { redirect: "manual", ...options });
      assert.equal(response.status, status, path);
      assertSecured(response, path);
    }
    return;
  }
});
