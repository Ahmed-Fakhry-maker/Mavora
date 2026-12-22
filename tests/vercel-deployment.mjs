import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { access, cp, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { createServer } from "node:http";
import { connect } from "node:net";
import { once } from "node:events";
import { startCluster, createDatabase } from "./helpers/postgres.mjs";
import { migrate } from "../scripts/migrate.mjs";
import { assertSecured } from "./helpers/headers.mjs";

test("Vercel output serves dynamic pages, API and native cart forms", async t => {
  const cluster = await startCluster();
  const database = await createDatabase(cluster.url);
  t.after(async () => { await database.drop(); await cluster.stop(); });
  const build = env => execFileSync(process.execPath, ["scripts/build-vercel.mjs"], { stdio: "pipe", env: { ...process.env, ...env } });
  // Production stops before replacing the site if its database is missing or not migrated.
  assert.throws(() => build({ VERCEL_ENV: "production" }), /DATABASE_URL is not set/);
  assert.throws(() => build({ VERCEL_ENV: "production", DATABASE_URL: database.url }), /npm run db:migrate/);
  await migrate(database.url);
  build({ VERCEL_ENV: "production", DATABASE_URL: database.url });
  process.env.DATABASE_URL = database.url;
  process.env.CRON_SECRET = "a-long-enough-cron-secret";
  const output = new URL("../.vercel/output/", import.meta.url);
  const config = JSON.parse(await readFile(new URL("config.json", output)));
  const [assets, ...routes] = config.routes;
  assert.deepEqual(routes, [{ handle: "filesystem" }, { src: "/(.*)", dest: "/storefront" }]);
  assert.equal(assets.continue, true);
  const isAsset = path => new RegExp(`^(?:${assets.src})$`).test(path);
  for (const path of ["/styles/site.css", "/scripts/app.js", "/images/catalog/products-1.jpg", "/favicon.svg"]) assert.ok(isAsset(path), path);
  for (const path of ["/", "/shop/", "/api/commerce/session", "/faviconXsvg"]) assert.ok(!isAsset(path), path);
  // Static entry pages would shadow the function and display the server warning.
  await assert.rejects(access(new URL("static/index.html", output)), { code: "ENOENT" });
  for (const file of ["styles/site.css", "scripts/app.js", "fonts", "images/catalog/products-1.jpg", "favicon.svg"])
    await access(new URL(`static/${file}`, output));
  // Run an isolated copy: inside the project, Node would find packages the output lacks.
  const isolated = await mkdtemp(join(tmpdir(), "mavora-function-"));
  t.after(() => rm(isolated, { recursive: true, force: true }));
  await cp(new URL("functions/storefront.func/", output), isolated, { recursive: true });
  const functionRoot = pathToFileURL(isolated + "/");
  assert.deepEqual(config.crons, [{ path: "/api/maintenance/cleanup", schedule: "17 3 * * *" }]);
  const descriptor = JSON.parse(await readFile(new URL(".vc-config.json", functionRoot)));
  assert.equal(descriptor.runtime, "nodejs24.x");
  assert.equal(descriptor.shouldAddHelpers, false);
  await assert.rejects(access(new URL(".env.local", functionRoot)), { code: "ENOENT" });

  process.env.VERCEL_ENV = "production";
  process.env.VERCEL_PROJECT_PRODUCTION_URL = "mavora-nu.vercel.app";
  delete process.env.APP_ORIGIN;
  delete process.env.COMMERCE_SESSION_FILE;
  const origin = "https://mavora-nu.vercel.app";
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (url, options) => String(url).startsWith("https://fakestoreapi.noksha.dev/")
    ? Promise.reject(new Error("offline deployment test"))
    : originalFetch(url, options);
  t.after(() => { globalThis.fetch = originalFetch; });
  // An unusable entry is reported, which shows that the function reads this setting.
  process.env.REVIEW_MODERATORS = "not-an-address";
  const warn = t.mock.method(console, "warn", () => {});
  const { default: handler } = await import(new URL(descriptor.handler, functionRoot));
  assert.match(warn.mock.calls.map(({ arguments: [line] }) => line).join("\n"), /REVIEW_MODERATORS has entries/);
  warn.mock.restore();
  const server = createServer(handler);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => { server.closeAllConnections(); server.close(); });
  const base = `http://127.0.0.1:${server.address().port}`;
  for (const [path, status] of [["/missing/", 404], ["/api/maintenance/cleanup", 401], ["/api/commerce/categories", 200]]) {
    const response = await fetch(base + path);
    assert.equal(response.status, status, path);
    assertSecured(response, path);
  }
  assertSecured({ headers: new Headers(assets.headers) }, "static files");
  for (const path of ["/", "/shop/", "/account/sign-in/", "/account/register/", "/account/forgot-password/", "/about/"]) {
    const response = await fetch(base + path);
    assert.equal(response.status, 200, path);
    assertSecured(response, path);
    assert.doesNotMatch(await response.text(), /The collection needs a server/);
  }
  const products = await (await fetch(base + "/api/commerce/products?category=electronics")).json();
  const product = products.items[0];
  assert.ok(product.id);
  assert.match(product.images[0], /^\/images\/catalog\//);
  const sessionResponse = await fetch(base + "/api/commerce/session");
  const cookie = sessionResponse.headers.get("set-cookie").split(";")[0];
  assert.match(sessionResponse.headers.get("set-cookie"), /Secure/);
  const { csrf } = await sessionResponse.json();
  const add = await fetch(base + "/api/commerce/cart-add", {
    method: "POST", redirect: "manual",
    headers: { origin, cookie, "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ _csrf: csrf, productId: product.id }),
  });
  assert.equal(add.status, 303, await add.text());
  const cart = await fetch(base + "/cart/", { headers: { cookie } });
  assert.equal(cart.status, 200);
  assert.match(await cart.text(), new RegExp(product.id));
  const malformed = connect(server.address().port, "127.0.0.1");
  malformed.write("GET // HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n");
  let reply = "";
  malformed.on("data", chunk => { reply += chunk; });
  await once(malformed, "close");
  assert.match(reply, /^HTTP\/1\.1 400 /);

  // Previews accept both of their own addresses, and nothing else.
  Object.assign(process.env, { VERCEL_ENV: "preview", VERCEL_URL: "mavora-abc.vercel.app", VERCEL_BRANCH_URL: "mavora-git-branch.vercel.app" });
  const { default: previewHandler } = await import(new URL(`${descriptor.handler}?preview`, functionRoot));
  const preview = createServer(previewHandler);
  preview.listen(0, "127.0.0.1");
  await once(preview, "listening");
  t.after(() => { preview.closeAllConnections(); preview.close(); });
  const previewBase = `http://127.0.0.1:${preview.address().port}`;
  const previewSession = await fetch(previewBase + "/api/commerce/session");
  const previewCookie = previewSession.headers.get("set-cookie").split(";")[0];
  const token = (await previewSession.json()).csrf;
  for (const [host, status] of [["mavora-abc", 303], ["mavora-git-branch", 303], ["mavora-nu", 403]]) {
    const saved = await fetch(previewBase + "/api/commerce/wishlist-add", {
      method: "POST", redirect: "manual",
      headers: { origin: `https://${host}.vercel.app`, cookie: previewCookie, "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ _csrf: token, productId: product.id }),
    });
    assert.equal(saved.status, status, host);
  }
  // Both handlers were loaded separately but share one database.
  const shared = await (await fetch(previewBase + "/api/commerce/session", { headers: { cookie } })).json();
  assert.equal(shared.csrf, csrf);
  const cleanup = authorization => fetch(base + "/api/maintenance/cleanup", { headers: { authorization } });
  assert.equal((await cleanup("Bearer wrong")).status, 401);
  assert.equal((await cleanup(`Bearer ${process.env.CRON_SECRET}`)).status, 200);
  // Vercel sets this header itself, so each visitor has a limit of their own.
  const visit = address => fetch(base + "/api/commerce/categories", { headers: { "x-forwarded-for": address } }).then(r => r.status);
  for (let i = 0; i < 300; i++) assert.equal(await visit("192.0.2.1"), 200);
  assert.equal(await visit("192.0.2.1"), 429);
  assert.equal(await visit("192.0.2.2"), 200);
  const missing = await fetch(base + "/missing-page/");
  assert.equal(missing.status, 404);
  assert.match(await missing.text(), /This page took a different path/);
});
