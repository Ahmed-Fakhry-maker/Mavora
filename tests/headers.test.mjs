import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { layout } from "../src/templates/components.mjs";
import { assertSecured } from "./helpers/headers.mjs";
import { customerReviews } from "../src/templates/reviews.mjs";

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

test("templates need no inline styles or scripts", () => {
  const product = { id: "p", rating: 3.94, ratingCount: 2 };
  const html = layout({ title: "T", description: "D", content: customerReviews({ product, reviews: { items: [] } }), demo: true });
  assert.match(html, /3\.94 out of 5 stars/);
  assert.doesNotMatch(html, /\sstyle=|<style|<script>|\son\w+=/);
});
