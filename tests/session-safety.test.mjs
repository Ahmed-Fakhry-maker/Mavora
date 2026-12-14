import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { connect } from "node:net";
import { once } from "node:events";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import raw from "../src/data/reactbd.json" with { type: "json" };
import { normalizeCatalog } from "../scripts/reactbd.mjs";
import { createCommerceHandler, commerceConfig } from "../scripts/shop.mjs";
import { createSessionStore } from "../scripts/session.mjs";

const catalog = normalizeCatalog(raw);
const product = "/shop/products/products-1/";
const noSize = [...catalog.index.values()].filter(p => !p.sizes.length && p.quantity == null || !p.sizes.length && p.quantity > 20);
const cookieFrom = response => response.headers.get("set-cookie")?.split(";")[0];

// Identity is the submitted email. Emails starting with "slow" wait for release().
function identityProvider(t) {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  t.after(() => release());
  const calls = [];
  return {
    release, calls,
    auth: {
      provider: "firebase", projectId: "test", configured: true,
      async authenticate(action, body) {
        calls.push(action);
        if (body.email.startsWith("slow")) await gate;
        return { uid: body.email, projectId: "test", email: body.email, name: body.email.split("@")[0] };
      },
    },
  };
}
async function start(t, { sessions, auth = null, config = {} } = {}) {
  sessions ||= await createSessionStore();
  const handler = await createCommerceHandler({
    firebaseAuth: auth, catalog: { read: () => catalog }, sessions,
    config: { enabled: true, currency: "USD", ...config },
  });
  const server = createServer((request, response) => handler(request, response).catch(() => {
    response.writeHead(599); response.end();
  }));
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => { server.closeAllConnections(); server.close(); });
  const origin = `http://127.0.0.1:${server.address().port}`;
  const get = (path, cookie) => fetch(origin + path, { redirect: "manual", headers: cookie ? { cookie } : {} });
  const read = async (path, cookie) => (await get("/api/commerce/" + path, cookie)).json();
  async function guest() {
    const response = await get("/api/commerce/session");
    return { cookie: cookieFrom(response), csrf: (await response.json()).csrf };
  }
  const post = (who, action, body = {}, headers = {}) => fetch(origin + "/api/commerce/" + action, {
    method: "POST", redirect: "manual",
    headers: { origin, cookie: who.cookie, accept: "application/json", "content-type": "application/json", ...headers },
    body: JSON.stringify({ _csrf: who.csrf, ...body }),
  });
  async function signIn(email, who) {
    const response = await post(who || await guest(), "shopper-login", { email, password: "secret1" });
    assert.equal(response.status, 200, await response.clone().text());
    const cookie = cookieFrom(response);
    return { cookie, csrf: (await read("session", cookie)).csrf };
  }
  return { origin, port: server.address().port, sessions, get, read, guest, post, signIn };
}
async function failingStore(t) {
  const directory = await mkdtemp(join(tmpdir(), "mavora-safety-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const file = join(directory, "store.json");
  const sessions = await createSessionStore({ file, secret: "s".repeat(40) });
  // A directory in place of the temporary file makes every write fail.
  return {
    sessions,
    fail: () => mkdir(file + ".tmp"),
    recover: () => rm(file + ".tmp", { recursive: true }),
  };
}

test("a page load during sign-in leaves the old cookie signed out", { timeout: 15000 }, async t => {
  const provider = identityProvider(t);
  const shop = await start(t, { auth: provider.auth });
  const visitor = await shop.guest();
  const login = shop.post(visitor, "shopper-login", { email: "slow@example.com", password: "secret1" });
  await sleep(60);
  const page = shop.get(product, visitor.cookie);
  await sleep(60);
  provider.release();
  const signedIn = cookieFrom(await login);
  assert.equal((await page).status, 200);
  assert.equal((await shop.read("session", visitor.cookie)).user, null);
  assert.equal((await shop.read("session", signedIn)).user.email, "slow@example.com");
});

test("page loads overlapping sign-out never revive the session", { timeout: 15000 }, async t => {
  const provider = identityProvider(t);
  const shop = await start(t, { auth: provider.auth });
  const shopper = await shop.signIn("me@example.com");
  const slow = shop.post(await shop.guest(), "shopper-login", { email: "slow@example.com", password: "secret1" });
  await sleep(60);
  const before = Array.from({ length: 5 }, () => shop.get(product, shopper.cookie));
  const logout = shop.post(shopper, "shopper-logout");
  await sleep(60);
  const after = Array.from({ length: 5 }, () => shop.get(product, shopper.cookie));
  await sleep(60);
  provider.release();
  await Promise.all([slow, logout, ...before, ...after]);
  assert.equal((await logout).status, 200);
  assert.equal((await shop.read("session", shopper.cookie)).user, null);
});

test("saving a deleted session is refused", { timeout: 15000 }, async () => {
  const store = await createSessionStore();
  const { sid, session } = await store.create(null, {});
  await store.delete(sid);
  await assert.rejects(store.set(sid, session), { code: "session_changed" });
  assert.equal(await store.get(sid), null);
});

test("public reads create no sessions and anonymous traffic cannot sign shoppers out", { timeout: 15000 }, async t => {
  const provider = identityProvider(t);
  const sessions = await createSessionStore({ max: 3 });
  const shop = await start(t, { sessions, auth: provider.auth });
  const shopper = await shop.signIn("me@example.com");
  for (const path of ["products", "products/products-1", "categories", "brands", "suggestions?keyword=shirt", "nope", "wishlist", "cart", "orders"]) {
    const response = await shop.get("/api/commerce/" + path);
    assert.equal(response.status, path === "nope" ? 404 : 200, path);
    assert.equal(cookieFrom(response), undefined, path);
  }
  const head = await fetch(shop.origin + "/shop/", { method: "HEAD" });
  assert.equal(head.status, 200);
  assert.equal(cookieFrom(head), undefined);
  for (let i = 0; i < 30; i++) assert.equal((await shop.get("/about/")).status && (await shop.get("/")).status, 200);
  assert.equal((await shop.read("session", shopper.cookie)).user.email, "me@example.com");
});

test("a pending sign-in does not delay other visitors or the same visitor's reads", { timeout: 15000 }, async t => {
  const provider = identityProvider(t);
  const shop = await start(t, { auth: provider.auth });
  const shopper = await shop.signIn("me@example.com");
  const visitor = await shop.guest();
  const login = shop.post(visitor, "shopper-login", { email: "slow@example.com", password: "secret1" });
  await sleep(60);
  const others = Promise.all([
    shop.get("/api/commerce/products"), shop.get("/"), shop.get("/cart/", visitor.cookie),
    shop.get(product, shopper.cookie), shop.post(shopper, "wishlist-add", { productId: "products-1" }),
    shop.post(await shop.guest(), "wishlist-add", { productId: "products-1" }),
  ]);
  const outcome = await Promise.race([others, sleep(3000, "blocked")]);
  provider.release();
  await login;
  assert.notEqual(outcome, "blocked");
  assert.deepEqual(outcome.map(r => r.status), Array(6).fill(200));
});

test("full profile storage never takes browsing down and refuses new profiles before registration", { timeout: 15000 }, async t => {
  const provider = identityProvider(t);
  const sessions = await createSessionStore({ max: 5, limits: { profiles: 5 } });
  for (let i = 0; i < 5; i++)
    await sessions.set(`shopper:firebase:${i}`, { expires: Date.now() + 1e9 });
  const shop = await start(t, { sessions, auth: provider.auth });
  for (const path of ["/", "/shop/", "/cart/", "/api/commerce/products"])
    assert.equal((await shop.get(path)).status, 200, path);
  const visitor = await shop.guest();
  assert.equal((await shop.post(visitor, "wishlist-add", { productId: "products-1" })).status, 200);
  const registration = await shop.post(visitor, "shopper-register", { name: "New", email: "new@example.com", password: "secret1" });
  assert.equal(registration.status, 503);
  assert.match((await registration.json()).error.message, /guest/);
  assert.deepEqual(provider.calls, []);
  assert.equal((await shop.read("wishlist", visitor.cookie)).length, 1);
});

test("a failed save leaves the cart unchanged and history never breaks a product page", { timeout: 15000 }, async t => {
  const store = await failingStore(t);
  const shop = await start(t, { sessions: store.sessions });
  const visitor = await shop.guest();
  await shop.post(visitor, "cart-add", { productId: noSize[0].id });
  await store.fail();
  t.mock.method(console, "error", () => {});
  assert.equal((await shop.post(visitor, "cart-add", { productId: noSize[1].id })).status, 500);
  assert.equal((await shop.read("cart", visitor.cookie)).items.length, 1);
  assert.equal((await shop.get(product, visitor.cookie)).status, 200);
  assert.deepEqual(await shop.read("recent", visitor.cookie), []);
  await store.recover();
  assert.equal((await shop.post(visitor, "cart-add", { productId: noSize[1].id })).status, 200);
  assert.equal((await shop.read("cart", visitor.cookie)).items.length, 2);
});

test("concurrent changes from several devices and voters are all kept", { timeout: 15000 }, async t => {
  const provider = identityProvider(t);
  const shop = await start(t, { auth: provider.auth });
  const devices = await Promise.all(Array.from({ length: 6 }, () => shop.signIn("me@example.com")));
  const results = await Promise.all(devices.map((device, i) => shop.post(device, "cart-add", { productId: noSize[i % 3].id })));
  assert.deepEqual(results.map(r => r.status), Array(6).fill(200));
  const cart = await shop.read("cart", devices[0].cookie);
  assert.equal(cart.items.reduce((sum, line) => sum + line.count, 0), 6);
  assert.equal((await shop.read("cart", devices[5].cookie)).version, cart.version);

  const review = { productId: "products-1", rating: 5, review: "A useful demo review." };
  assert.equal((await shop.post(devices[0], "shopper-review", review)).status, 200);
  const { items: [{ id: reviewId }] } = await shop.sessions.get("reviews:products-1");
  const voters = await Promise.all(Array.from({ length: 5 }, (_, i) => shop.signIn(`voter${i}@example.com`)));
  await Promise.all([
    ...voters.map(voter => shop.post(voter, "shopper-review-helpful", { productId: "products-1", reviewId })),
    ...voters.map(voter => shop.get(product, voter.cookie)),
  ]);
  assert.equal((await shop.sessions.get("reviews:products-1")).items[0].helpful.length, 5);
});

test("simultaneous sign-ins merge every guest cart into one profile", { timeout: 15000 }, async t => {
  const provider = identityProvider(t);
  const shop = await start(t, { auth: provider.auth });
  const guests = await Promise.all(Array.from({ length: 3 }, () => shop.guest()));
  await Promise.all(guests.map((guest, i) => shop.post(guest, "cart-add", { productId: noSize[i].id })));
  const devices = await Promise.all(guests.map(guest => shop.signIn("me@example.com", guest)));
  assert.equal((await shop.read("cart", devices[0].cookie)).items.length, 3);
});

test("malformed request targets receive 400", { timeout: 15000 }, async t => {
  const shop = await start(t);
  for (const target of ["//", "///", "http://["]) {
    const socket = connect(shop.port, "127.0.0.1");
    socket.write(`GET ${target} HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n`);
    let data = "";
    socket.on("data", chunk => { data += chunk; });
    await once(socket, "close");
    assert.match(data, /^HTTP\/1\.1 400 /, target);
  }
});

test("forms accept only listed origins, including both loopback names in development", { timeout: 15000 }, async t => {
  const local = await start(t);
  const visitor = await local.guest();
  const save = (shop, who, origin) => shop.post(who, "wishlist-add", { productId: "products-1" }, { origin }).then(r => r.status);
  assert.equal(await save(local, visitor, `http://localhost:${local.port}`), 200);
  assert.equal(await save(local, visitor, `http://127.0.0.1:${local.port}`), 200);
  assert.equal(await save(local, visitor, `http://localhost:${local.port + 1}`), 403);
  assert.equal(await save(local, visitor, "https://attacker.example"), 403);

  const hosted = await start(t, { config: { production: true, origin: "https://shop.example", alternateOrigins: ["https://preview.example"] } });
  const buyer = await hosted.guest();
  assert.equal(await save(hosted, buyer, "https://shop.example"), 200);
  assert.equal(await save(hosted, buyer, "https://preview.example"), 200);
  assert.equal(await save(hosted, buyer, `http://127.0.0.1:${hosted.port}`), 403);
});

test("production refuses to start without a public origin", { timeout: 15000 }, () => {
  assert.throws(() => commerceConfig({ NODE_ENV: "production" }), /APP_ORIGIN/);
  assert.throws(() => commerceConfig({ NODE_ENV: "production", APP_ORIGIN: "http://shop.example" }), /HTTPS/);
  assert.throws(() => commerceConfig({ NODE_ENV: "production", APP_ORIGIN: "https://shop.example", APP_ALTERNATE_ORIGINS: "https://a.example/path" }), /origin/);
  const config = commerceConfig({ NODE_ENV: "production", APP_ORIGIN: "https://shop.example", APP_ALTERNATE_ORIGINS: "https://a.example,https://b.example" });
  assert.deepEqual(config.alternateOrigins, ["https://a.example", "https://b.example"]);
  assert.doesNotThrow(() => commerceConfig({ NODE_ENV: "production", COMMERCE_ENABLED: "false" }));
  assert.doesNotThrow(() => commerceConfig({}));
});
