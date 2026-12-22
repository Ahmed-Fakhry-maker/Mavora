import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import raw from "../src/data/reactbd.json" with { type: "json" };
import { createCatalog, normalizeCatalog } from "../scripts/reactbd.mjs";
import { createCommerceHandler } from "../scripts/shop.mjs";
import { createMemoryStore } from "../scripts/memory-store.mjs";
import { createSessionStore } from "../scripts/session.mjs";
import { storageUnavailable } from "../scripts/database.mjs";
import { siteHandler } from "../scripts/static-site.mjs";
import { startCartServer } from "./helpers/cart-server.mjs";

// Personal data that must never reach a log line.
const secrets = /sam@example\.com|hunter2|private-token|sid=|mavora_session/;
const uuid = /^[a-f\d]{8}-[a-f\d]{4}-4[a-f\d]{3}-[a-f\d]{4}-[a-f\d]{12}$/;

function capture(t) {
  const lines = [];
  for (const level of ["log", "warn", "error"])
    t.mock.method(console, level, (...args) => lines.push({ level, text: args.map(String).join(" ") }));
  return {
    lines,
    events: () => lines.map(({ text }) => { try { return JSON.parse(text); } catch { return { unparsed: text }; } }),
  };
}

async function listen(t, handle) {
  const server = createServer(async (request, response) => {
    if (await handle(request, response)) return;
    response.writeHead(404);
    response.end();
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => { server.closeAllConnections(); server.close(); });
  return `http://127.0.0.1:${server.address().port}`;
}

// A shop over a memory store whose operations can be made to fail.
async function shop(t, { proxy, fail = {}, catalog } = {}) {
  const store = createMemoryStore({ sessions: await createSessionStore({}) });
  const failing = new Proxy(store, {
    get: (target, name) => fail[name] ? async () => { throw fail[name](); } : target[name],
  });
  const product = normalizeCatalog(structuredClone(raw));
  const handler = await createCommerceHandler({
    catalog: catalog ?? { read: () => product }, store: failing,
    config: { enabled: true, currency: "USD", ...(proxy ? { proxy } : {}) },
  });
  return listen(t, handler);
}

test("every shop response carries a request ID, and Vercel's own ID is trusted only on Vercel", async (t) => {
  capture(t);
  const local = await shop(t);
  const forged = await fetch(local + "/shop/", { headers: { "x-vercel-id": "fra1::iad1::forged-1" } });
  assert.equal(forged.status, 200);
  assert.match(forged.headers.get("x-request-id"), uuid);
  const second = await fetch(local + "/shop/");
  assert.notEqual(second.headers.get("x-request-id"), forged.headers.get("x-request-id"));

  const vercel = await shop(t, { proxy: "vercel" });
  const given = await fetch(vercel + "/shop/", { headers: { "x-vercel-id": "fra1::iad1::abcde-1702483823645-ab4a4e8e3d57" } });
  assert.equal(given.headers.get("x-request-id"), "fra1::iad1::abcde-1702483823645-ab4a4e8e3d57");
  // Anything that is not an ID is replaced rather than repeated.
  const odd = await fetch(vercel + "/shop/", { headers: { "x-vercel-id": "<script>" } });
  assert.match(odd.headers.get("x-request-id"), uuid);
});

test("an unexpected failure is a 500 with a reference, logged once without personal data", async (t) => {
  const log = capture(t);
  const url = await shop(t, {
    fail: { open: () => Object.assign(new Error("lost sam@example.com hunter2 private-token"), { code: "EWEIRD" }) },
  });
  const guest = await fetch(url + "/api/commerce/session");
  const cookie = guest.headers.get("set-cookie").split(";")[0];

  const page = await fetch(url + "/cart/?email=sam@example.com", { headers: { cookie } });
  assert.equal(page.status, 500);
  const id = page.headers.get("x-request-id");
  assert.match(id, uuid);
  const html = await page.text();
  assert.match(html, new RegExp(`Reference: ${id}`));
  assert.doesNotMatch(html, /hunter2/);

  const api = await fetch(url + "/api/commerce/session", { headers: { cookie } });
  assert.equal(api.status, 500);
  const body = await api.json();
  assert.equal(body.error.code, "internal_error");
  assert.equal(body.error.requestId, api.headers.get("x-request-id"));

  const failed = log.events().filter((event) => event.requestId === id);
  assert.equal(failed.length, 1, JSON.stringify(log.events()));
  assert.equal(failed[0].level, "error");
  assert.equal(failed[0].status, 500);
  assert.equal(failed[0].method, "GET");
  assert.equal(failed[0].path, "/cart/");
  assert.equal(failed[0].error.name, "Error");
  assert.equal(failed[0].error.code, "EWEIRD");
  assert.match(failed[0].error.at, /scripts[\\/]\S+\.mjs:\d+/);
  assert.equal(typeof failed[0].ms, "number");
  assert.doesNotMatch(log.lines.map(({ text }) => text).join("\n"), secrets);
});

test("a database outage is a traceable 503", async (t) => {
  const log = capture(t);
  const url = await shop(t, { fail: { createGuest: storageUnavailable, open: storageUnavailable } });
  const response = await fetch(url + "/cart/");
  assert.equal(response.status, 503);
  const id = response.headers.get("x-request-id");
  assert.match(await response.text(), new RegExp(`Reference: ${id}`));
  const [event] = log.events().filter((entry) => entry.requestId === id);
  assert.equal(event.status, 503);
  assert.equal(event.error.code, "storage_unavailable");
});

test("a supplier failure keeps the last good catalog and is traced to the request that noticed it", async (t) => {
  const log = capture(t);
  let calls = 0;
  const catalog = createCatalog({
    load: async () => {
      calls++;
      throw Object.assign(new Error("supplier said sam@example.com"), { code: "ECONNRESET" });
    },
  });
  const url = await shop(t, { catalog });
  const response = await fetch(url + "/shop/");
  assert.equal(response.status, 200);
  const id = response.headers.get("x-request-id");
  for (let i = 0; i < 50 && !log.events().some((event) => event.requestId === id); i++)
    await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(calls, 1);
  const [event] = log.events().filter((entry) => entry.requestId === id);
  assert.equal(event.level, "warn");
  assert.match(event.event, /last complete ReactBD catalog/);
  assert.equal(event.error.code, "ECONNRESET");
  assert.doesNotMatch(log.lines.map(({ text }) => text).join("\n"), secrets);
  assert.match(await (await fetch(url + "/shop/")).text(), /data-product-id=|class="product/);
});

test("the health check reports the database and catalog without creating a session", async (t) => {
  capture(t);
  const url = await shop(t);
  const healthy = await fetch(url + "/api/health");
  assert.equal(healthy.status, 200);
  assert.equal(healthy.headers.get("set-cookie"), null);
  assert.equal(healthy.headers.get("cache-control"), "no-store");
  assert.match(healthy.headers.get("content-security-policy"), /default-src 'self'/);
  assert.match(healthy.headers.get("x-request-id"), uuid);
  const report = await healthy.json();
  assert.equal(report.status, "ok");
  assert.deepEqual(report.database, { status: "ok", storage: "memory" });
  assert.equal(report.catalog.source, "snapshot");
  assert.ok(report.catalog.products > 0);
  assert.equal(report.catalog.updatedAt, null);

  const head = await fetch(url + "/api/health", { method: "HEAD" });
  assert.equal(head.status, 200);
  assert.equal(await head.text(), "");
  assert.equal((await fetch(url + "/api/health", { method: "POST" })).status, 405);

  const down = await shop(t, { fail: { ping: storageUnavailable } });
  const outage = await fetch(down + "/api/health");
  assert.equal(outage.status, 503);
  const failed = await outage.json();
  assert.equal(failed.status, "unavailable");
  assert.equal(failed.database.status, "unavailable");
  assert.ok(failed.catalog.products > 0);
});

test("the health check gives the age of a refreshed catalog", async (t) => {
  capture(t);
  let time = Date.parse("2026-12-19T10:00:00Z");
  const product = normalizeCatalog(structuredClone(raw));
  const catalog = createCatalog({ load: async () => product, now: () => time });
  await catalog.refresh();
  time += 90 * 60 * 1000;
  const report = await (await fetch(await shop(t, { catalog }) + "/api/health")).json();
  assert.equal(report.catalog.source, "supplier");
  assert.equal(report.catalog.updatedAt, "2026-12-19T10:00:00.000Z");
  assert.equal(report.catalog.ageMinutes, 90);
  assert.equal(report.catalog.stale, true);
});

test("the local server answers 404 only for missing files and 500 for failures", async (t) => {
  const log = capture(t);
  const root = await mkdtemp(join(tmpdir(), "mavora-site-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, "about"));
  await writeFile(join(root, "about", "index.html"), "<p>About</p>");
  let broken = false;
  const handler = siteHandler({
    root,
    notFoundPage: "<p>Missing</p>",
    handleCommerce: async () => {
      if (broken) throw Object.assign(new Error("hunter2"), { code: "EBROKEN" });
      return false;
    },
  });
  const url = await listen(t, async (request, response) => { await handler(request, response); return true; });
  assert.equal((await fetch(url + "/about/")).status, 200);
  for (const path of ["/missing/", "/about/index.html/x", "/%E0%A4%A", "/..%2f..%2fwindows/win.ini"]) {
    const missing = await fetch(url + path);
    assert.equal(missing.status, 404, path);
    assert.match(await missing.text(), /Missing/);
  }
  assert.equal(log.lines.length, 0, "missing files are not errors");
  broken = true;
  const failed = await fetch(url + "/about/");
  assert.equal(failed.status, 500);
  const id = failed.headers.get("x-request-id");
  assert.match(await failed.text(), new RegExp(`Reference: ${id}`));
  const [event] = log.events();
  assert.equal(event.requestId, id);
  assert.equal(event.error.code, "EBROKEN");
  assert.doesNotMatch(log.lines.map(({ text }) => text).join("\n"), /hunter2/);
});

test("existing log messages carry the request ID as structured lines", async (t) => {
  const log = capture(t);
  const { mockFirebase } = await import("./helpers/firebase-auth.mjs");
  const firebase = mockFirebase();
  firebase.state.beforeSend = () => { throw new TypeError("offline sam@example.com"); };
  const shopServer = await startCartServer({ firebaseAuth: firebase.auth });
  t.after(() => shopServer.close());
  const page = await fetch(shopServer.origin + "/account/register/");
  const cookie = page.headers.get("set-cookie").split(";")[0];
  const csrf = (await page.text()).match(/name="_csrf" value="([^"]+)"/)[1];
  const registered = await fetch(shopServer.origin + "/api/commerce/shopper-register", {
    method: "POST", redirect: "manual",
    headers: { cookie, origin: shopServer.origin, "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ _csrf: csrf, name: "Sam", email: "sam@example.com", password: "old-password", rePassword: "old-password" }),
  });
  assert.equal(registered.status, 303);
  const [event] = log.events();
  assert.equal(event.level, "error");
  assert.equal(event.event, "A confirmation message was not sent.");
  assert.equal(event.requestId, registered.headers.get("x-request-id"));
  assert.doesNotMatch(log.lines.map(({ text }) => text).join("\n"), secrets);
});
