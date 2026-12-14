import { test } from "node:test";
import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { once } from "node:events";
import { connect, createServer as createNetServer } from "node:net";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import raw from "../../src/data/reactbd.json" with { type: "json" };
import { normalizeCatalog } from "../../scripts/reactbd.mjs";
import { createCommerceHandler } from "../../scripts/shop.mjs";
import { migrate, readMigrations } from "../../scripts/migrate.mjs";
import { schemaVersion, createPostgresStore } from "../../scripts/postgres-store.mjs";
import { createDatabase } from "../helpers/postgres.mjs";
import { testStore, fakeAuth } from "../helpers/stores.mjs";

const options = { timeout: 60000 };
const origin = "https://shop.example";
const catalog = normalizeCatalog(raw);
const items = [...catalog.index.values()].filter((p) => !p.sizes.length && (p.quantity == null || p.quantity > 30)).map((p) => p.id);
const cookieOf = (response) => response.headers.get("set-cookie")?.split(";")[0];

async function startProcess(t, url) {
  const child = fork(fileURLToPath(new URL("../helpers/shop-process.mjs", import.meta.url)), { env: { ...process.env, DATABASE_URL: url }, execArgv: [] });
  const kill = async () => { if (child.exitCode === null && !child.killed) { child.kill("SIGKILL"); await once(child, "exit"); } };
  t.after(kill);
  const [port] = await once(child, "message");
  return { base: `http://127.0.0.1:${port}`, kill };
}
const get = (server, path, cookie) => fetch(server.base + path, { redirect: "manual", headers: cookie ? { cookie } : {} });
const read = async (server, path, cookie) => (await get(server, "/api/commerce/" + path, cookie)).json();
async function visit(server) {
  const response = await get(server, "/api/commerce/session");
  return { cookie: cookieOf(response), csrf: (await response.json()).csrf };
}
async function post(server, who, action, body = {}) {
  return fetch(`${server.base}/api/commerce/${action}`, {
    method: "POST", redirect: "manual",
    headers: { origin, cookie: who.cookie, accept: "application/json", "content-type": "application/json" },
    body: JSON.stringify({ _csrf: who.csrf, ...body }),
  });
}
async function signIn(server, email, who) {
  const response = await post(server, who || await visit(server), "shopper-login", { email, password: "secret1" });
  assert.equal(response.status, 200, await response.clone().text());
  const cookie = cookieOf(response);
  return { cookie, csrf: (await read(server, "session", cookie)).csrf };
}

test("one cookie works on two server processes and a restart loses nothing", options, async (t) => {
  const { url } = await testStore(t);
  let [a, b] = await Promise.all([startProcess(t, url), startProcess(t, url)]);
  const guest = await visit(a);
  // Fewer than the per-minute limit on each server.
  const results = await Promise.all(Array.from({ length: 20 }, async (_, i) => {
    // Each server answers "busy" to overlapping changes from one browser, so retry those.
    for (;;) {
      const response = await post(i % 2 ? a : b, guest, "cart-add", { productId: items[i % 2] });
      if (response.status !== 409) return response.status;
      await new Promise((resolve) => setTimeout(resolve, 200 + Math.random() * 800));
    }
  })).catch((error) => error);
  assert.ok(Array.isArray(results), String(results));
  const accepted = results.filter((status) => status === 200).length;
  const cart = await read(a, "cart", guest.cookie);
  assert.equal(cart.items.reduce((sum, l) => sum + l.count, 0), accepted);
  assert.equal((await read(b, "cart", guest.cookie)).version, cart.version);

  const shopper = await signIn(b, "me@example.com", guest);
  assert.equal((await read(a, "session", shopper.cookie)).user.email, "me@example.com");
  assert.equal((await read(a, "session", guest.cookie)).user, null);
  await Promise.all([a.kill(), b.kill()]);
  [a, b] = await Promise.all([startProcess(t, url), startProcess(t, url)]);
  for (const server of [a, b]) {
    assert.equal((await read(server, "session", shopper.cookie)).csrf, shopper.csrf);
    assert.equal((await read(server, "cart", shopper.cookie)).version, cart.version);
  }
  assert.equal((await post(a, shopper, "shopper-logout")).status, 200);
  assert.equal((await read(b, "session", shopper.cookie)).user, null);
});

test("simultaneous sign-ins, reviews and votes on two processes stay correct", options, async (t) => {
  const { url, store } = await testStore(t, { auth: fakeAuth() });
  const servers = await Promise.all([startProcess(t, url), startProcess(t, url)]);
  const guests = await Promise.all(Array.from({ length: 6 }, (_, i) => visit(servers[i % 2])));
  await Promise.all(guests.map((guest, i) => post(servers[(i + 1) % 2], guest, "cart-add", { productId: items[i] })));
  const devices = await Promise.all(guests.map((guest, i) => signIn(servers[i % 2], "me@example.com", guest)));
  assert.equal((await read(servers[0], "cart", devices[0].cookie)).items.length, 6);
  await Promise.all(devices.map((device, i) => post(servers[i % 2], device, "shopper-review", { productId: "products-1", rating: 4, review: "A useful demo review." })));
  const [review, ...others] = await store.reviews("products-1");
  assert.equal(others.length, 0);
  const voters = await Promise.all(Array.from({ length: 6 }, (_, i) => signIn(servers[i % 2], `voter${i}@example.com`)));
  await Promise.all(voters.map((voter, i) => post(servers[(i + 1) % 2], voter, "shopper-review-helpful", { productId: "products-1", reviewId: review.id })));
  assert.equal((await store.reviews("products-1"))[0].helpful.length, 6);
});

test("100 parallel requests across two processes keep their session", options, async (t) => {
  const { url } = await testStore(t);
  const servers = await Promise.all([startProcess(t, url), startProcess(t, url)]);
  const guest = await visit(servers[0]);
  const responses = await Promise.all(Array.from({ length: 100 }, (_, i) => get(servers[i % 2], "/api/commerce/session", guest.cookie)));
  for (const response of responses) {
    assert.equal(cookieOf(response), undefined);
    assert.equal((await response.json()).csrf, guest.csrf);
  }
});

// A proxy that can drop every database connection and refuse new ones.
async function breakableDatabase(t, url) {
  const target = new URL(url), sockets = new Set();
  let down = false;
  const proxy = createNetServer((client) => {
    if (down) return client.destroy();
    const upstream = connect(target.port || 5432, target.hostname);
    for (const [socket, other] of [[client, upstream], [upstream, client]]) {
      sockets.add(socket);
      socket.on("error", () => {});
      socket.on("close", () => { sockets.delete(socket); other.destroy(); });
      socket.pipe(other);
    }
  });
  proxy.listen(0, "127.0.0.1");
  await once(proxy, "listening");
  t.after(() => { for (const socket of sockets) socket.destroy(); proxy.close(); });
  const through = new URL(url);
  through.hostname = "127.0.0.1"; through.port = proxy.address().port;
  return {
    url: through.href,
    drop: () => { for (const socket of sockets) socket.destroy(); },
    stop() { down = true; this.drop(); },
    start() { down = false; },
  };
}
test("during a database outage products load, changes fail clearly, and recovery needs no reload", options, async (t) => {
  const backing = await testStore(t, { auth: fakeAuth() });
  const database = await breakableDatabase(t, backing.url);
  const logged = [];
  t.mock.method(console, "error", (...args) => logged.push(args.join(" ")));
  const handler = await createCommerceHandler({
    firebaseAuth: fakeAuth(), catalog: { read: () => catalog },
    store: backing.open({ url: database.url }), config: { enabled: true, currency: "USD", origin },
  });
  const server = createServer(handler).listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => { server.closeAllConnections(); server.close(); });
  const shop = { base: `http://127.0.0.1:${server.address().port}` };
  const guest = await visit(shop);
  assert.equal((await post(shop, guest, "cart-add", { productId: items[0] })).status, 200);
  // Dropped idle connections are replaced without the shopper noticing.
  database.drop();
  assert.equal((await post(shop, guest, "cart-add", { productId: items[0] })).status, 200);

  database.stop();
  for (const cookie of [undefined, guest.cookie]) {
    for (const path of ["/", "/shop/", "/shop/products/products-1/", "/shop/finder/", "/about/", "/api/commerce/products", "/api/commerce/products/products-1"]) {
      const response = await get(shop, path, cookie);
      assert.equal(response.status, 200, path);
      assert.equal(cookieOf(response), undefined, path);
    }
    for (const path of ["/cart/", "/wishlist/", "/account/", "/checkout/", "/account/orders/", "/shop/compare/", "/shop/recent/", "/api/commerce/session", ...(cookie ? ["/api/commerce/cart"] : [])])
      assert.equal((await get(shop, path, cookie)).status, 503, path);
  }
  const page = await (await get(shop, "/shop/products/products-1/", guest.cookie)).text();
  assert.match(page, /temporarily unavailable/);
  assert.doesNotMatch(page, /No Mavora reviews yet/);
  const refused = await post(shop, guest, "cart-add", { productId: items[1] });
  assert.equal(refused.status, 503);
  assert.equal((await refused.json()).error.code, "storage_unavailable");

  database.start();
  const token = page.match(/name="_csrf" value="([^"]+)"/)[1];
  assert.equal((await post(shop, { ...guest, csrf: token }, "cart-add", { productId: items[0] })).status, 200);
  const cart = await read(shop, "cart", guest.cookie);
  assert.deepEqual(cart.items.map((l) => l.count), [3]);
  assert.doesNotMatch(logged.join("\n"), new RegExp([guest.cookie.split("=")[1], guest.csrf, new URL(backing.url).password, "127\\.0\\.0\\.1"].join("|")));
});

test("the database enforces ownership, uniqueness and hashed session IDs", options, async (t) => {
  const { store, pool, dump } = await testStore(t, { auth: fakeAuth() });
  const guest = await store.createGuest();
  const { sid } = await store.signIn(guest.sid, await store.verify("shopper-login", { email: "me@example.com", password: "secret1" }));
  await store.review(sid, "shopper-review", { productId: "products-1", rating: 5, review: "A useful demo review." }, catalog);
  const stored = await dump();
  assert.ok(!stored.includes(sid) && !stored.includes(store.csrf(sid)));
  const duplicate = { code: "23505" };
  await assert.rejects(pool.query("INSERT INTO reviews (product_id, identity_id, author_name, rating, body, expires_at) SELECT product_id, identity_id, author_name, rating, body, expires_at FROM reviews"), duplicate);
  const vote = "INSERT INTO review_votes SELECT id, identity_id FROM reviews";
  await pool.query(vote);
  await assert.rejects(pool.query(vote), duplicate);
  await assert.rejects(pool.query("INSERT INTO carts DEFAULT VALUES"), { code: "23514" });
  // Increasing the version signs out every device but keeps the author's reviews.
  await pool.query("UPDATE identities SET auth_version = auth_version + 1");
  assert.equal(await store.open(sid), null);
  assert.equal((await store.reviews("products-1")).length, 1);
});

test("migrations run once, refuse edits, and a missing schema is reported clearly", options, async (t) => {
  const database = await createDatabase(process.env.TEST_DATABASE_URL);
  const store = createPostgresStore({ url: database.url });
  t.after(async () => { await store.close(); await database.drop(); });
  const logged = [];
  t.mock.method(console, "error", (...args) => logged.push(args.join(" ")));
  await assert.rejects(store.createGuest(), { code: "storage_unavailable" });
  assert.match(logged.join("\n"), /npm run db:migrate/);
  const runs = await Promise.all([migrate(database.url), migrate(database.url)]);
  assert.deepEqual(runs.map((run) => run.length).sort(), [0, (await readMigrations()).length]);
  assert.equal((await readMigrations()).at(-1).version, schemaVersion);
  assert.ok((await store.createGuest()).sid);
  const { default: pg } = await import("pg");
  const client = new pg.Client(database.url);
  await client.connect();
  await client.query("UPDATE schema_migrations SET checksum = 'edited'");
  await client.end();
  await assert.rejects(migrate(database.url), /changed after it was applied/);
});

test("one server at a time refreshes the shared catalog", options, async (t) => {
  const { store, open } = await testStore(t);
  const claims = await Promise.all([store, open(), store, open()].map(({ catalog: shared }) => shared.claim(300000, 60000)));
  assert.equal(claims.filter(Boolean).length, 1);
  assert.equal(await store.catalog.newerThan(0), null);
  const saved = await store.catalog.save({ products: ["é"] });
  assert.deepEqual(await open().catalog.newerThan(0), { data: { products: ["é"] }, refreshed: saved });
  assert.equal(await store.catalog.newerThan(saved), null);
  assert.equal(await store.catalog.claim(300000, 60000), false);
  assert.equal(await store.catalog.claim(0, 60000), true);
});
