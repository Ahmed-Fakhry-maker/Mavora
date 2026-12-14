import { test } from "node:test";
import assert from "node:assert/strict";
import { openStore } from "../scripts/store.mjs";
import { checkDeployment } from "../scripts/check-deployment.mjs";
import { connectionOptions } from "../scripts/database.mjs";
import { maintenance } from "../scripts/maintenance.mjs";

test("hosts with several instances never fall back to memory or files", async (t) => {
  await assert.rejects(openStore({ shared: true, env: { COMMERCE_SESSION_FILE: "/tmp/x", DATABASE_URL: "postgres://u:p@h/d" } }), /COMMERCE_SESSION_FILE cannot be used on Vercel/);
  const error = t.mock.method(console, "error", () => {});
  const store = await openStore({ shared: true, env: {} });
  assert.match(error.mock.calls[0].arguments[0], /DATABASE_URL is missing/);
  for (const work of ["open", "createGuest", "change", "signIn", "reviews", "deleteShopper"])
    await assert.rejects(store[work](), { status: 503, code: "storage_unavailable" });
  const local = await openStore({ env: {} });
  assert.equal(local.persistent, false);
  assert.ok((await local.createGuest()).sid);
});

test("a production build stops when the database is missing, unreachable or misconfigured", async () => {
  const env = { VERCEL_ENV: "production" };
  await assert.rejects(checkDeployment(env), /DATABASE_URL/);
  await assert.rejects(checkDeployment({ ...env, DATABASE_URL: "postgres://user:hunter2@127.0.0.1:1/shop" }), (error) => {
    assert.match(error.message, /could not be checked/);
    assert.doesNotMatch(error.message, /hunter2/);
    return true;
  });
  await assert.rejects(checkDeployment({ VERCEL_ENV: "preview", COMMERCE_SESSION_FILE: "x" }), /COMMERCE_SESSION_FILE/);
  await checkDeployment({ VERCEL_ENV: "preview" });
  await checkDeployment({});
});

test("remote database connections always verify TLS", () => {
  assert.deepEqual(connectionOptions("postgresql://me:p%40ss@db.example.com/shop?sslmode=require&channel_binding=require"), {
    host: "db.example.com", port: 5432, user: "me", password: "p@ss", database: "shop",
    ssl: { rejectUnauthorized: true }, connectionTimeoutMillis: 3000,
  });
  assert.equal(connectionOptions("postgres://me:x@localhost:5433/shop").ssl, false);
  assert.throws(() => connectionOptions("postgres://me:x@db.example.com/shop?sslmode=disable"), /TLS/);
  for (const url of ["", "https://example.com/x", "postgres://localhost"])
    assert.throws(() => connectionOptions(url), /DATABASE_URL/);
});

test("scheduled cleanup requires its secret", async (t) => {
  t.mock.method(console, "log", () => {});
  let runs = 0;
  const store = { cleanup: async () => { runs++; return { sessions: 2 }; } };
  const call = async (secret, authorization, url = "/api/maintenance/cleanup") => {
    const response = { writeHead(status) { this.status = status; }, end() {} };
    const handled = await maintenance({ store, secret })({ url, method: "GET", headers: { authorization } }, response);
    return handled ? response.status : null;
  };
  const secret = "a-long-enough-cron-secret";
  assert.equal(await call(secret, `Bearer ${secret}`, "/shop/"), null);
  for (const [configured, sent] of [[secret, undefined], [secret, "Bearer wrong"], [undefined, "Bearer undefined"], ["", "Bearer "], ["short", "Bearer short"]])
    assert.equal(await call(configured, sent), 401);
  assert.equal(runs, 0);
  assert.equal(await call(secret, `Bearer ${secret}`), 200);
  assert.equal(runs, 1);
  store.cleanup = async () => { throw new Error("down"); };
  t.mock.method(console, "error", () => {});
  assert.equal(await call(secret, `Bearer ${secret}`), 503);
});
