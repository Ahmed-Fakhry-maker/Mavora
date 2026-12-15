import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import raw from "../src/data/reactbd.json" with { type: "json" };
import { normalizeCatalog } from "../scripts/reactbd.mjs";
import { createCommerceHandler } from "../scripts/shop.mjs";
import { clientAddress, createLocalLimiter } from "../scripts/limits.mjs";
import { fakeAuth, testStore } from "./helpers/stores.mjs";

const options = { timeout: 60000 };
const catalog = normalizeCatalog(raw);
// Two servers over one store, as on a host with several instances.
async function start(t, { proxy } = {}) {
  const auth = fakeAuth();
  const { store } = await testStore(t, { auth });
  const bases = [];
  for (let i = 0; i < 2; i++) {
    const server = createServer(await createCommerceHandler({
      firebaseAuth: auth, catalog: { read: () => catalog }, store,
      config: { enabled: true, currency: "USD", origin: "https://shop.example", proxy },
    }));
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    t.after(() => { server.closeAllConnections(); server.close(); });
    bases.push(`http://127.0.0.1:${server.address().port}`);
  }
  let turn = 0;
  const base = () => bases[turn++ % 2];
  const from = (address) => address ? { "x-forwarded-for": address } : {};
  const get = (path, address, cookie) => fetch(base() + path, { headers: { ...from(address), ...(cookie ? { cookie } : {}) } });
  async function guest(address) {
    const response = await get("/api/commerce/session", address);
    return { cookie: response.headers.get("set-cookie").split(";")[0], csrf: (await response.json()).csrf };
  }
  const post = (who, action, body = {}, address, accept = "application/json") => fetch(base() + "/api/commerce/" + action, {
    method: "POST", redirect: "manual",
    headers: { origin: "https://shop.example", cookie: who.cookie, accept, "content-type": "application/json", ...from(address) },
    body: JSON.stringify({ _csrf: who.csrf, ...body }),
  });
  const signIn = async (email, address, accept) => post(await guest(address), "shopper-login", { email, password: "secret1" }, address, accept);
  return { get, guest, post, signIn };
}
async function assertLimited(response) {
  assert.equal(response.status, 429);
  const seconds = Number(response.headers.get("retry-after"));
  assert.ok(Number.isInteger(seconds) && seconds > 0, "Retry-After");
}

test("sign-in attempts are limited per client across servers, also behind a trusted proxy", options, async (t) => {
  const shop = await start(t, { proxy: "vercel" });
  for (let i = 0; i < 20; i++) assert.equal((await shop.signIn(`one${i}@example.com`, "192.0.2.1")).status, 200, `attempt ${i + 1}`);
  await assertLimited(await shop.signIn("one20@example.com", "192.0.2.1"));
  const page = await shop.signIn("one21@example.com", "192.0.2.1", "text/html");
  await assertLimited(page);
  assert.match(await page.text(), /Too many attempts/);
  assert.equal((await shop.signIn("other@example.com", "192.0.2.2")).status, 200, "another client is unaffected");
});

test("forwarded addresses are ignored without a trusted proxy", options, async (t) => {
  const shop = await start(t);
  for (let i = 0; i < 20; i++) assert.equal((await shop.signIn(`f${i}@example.com`, `198.51.100.${i}`)).status, 200);
  await assertLimited(await shop.signIn("last@example.com", "198.51.100.99"));
});

test("sign-in attempts on one account are limited from any number of clients", options, async (t) => {
  const shop = await start(t, { proxy: "vercel" });
  for (let i = 0; i < 30; i++) assert.equal((await shop.signIn(i % 2 ? "Me@example.com" : " me@example.com", `192.0.2.${i}`)).status, 200);
  await assertLimited(await shop.signIn("me@example.com", "192.0.2.200"));
  assert.equal((await shop.signIn("you@example.com", "192.0.2.200")).status, 200);
});

test("registration has its own smaller limit", options, async (t) => {
  const shop = await start(t, { proxy: "vercel" });
  const register = async (i) => shop.post(await shop.guest("192.0.2.1"), "shopper-register", { name: "A", email: `n${i}@example.com`, password: "secret1" }, "192.0.2.1");
  for (let i = 0; i < 10; i++) assert.equal((await register(i)).status, 200);
  await assertLimited(await register(10));
  assert.equal((await shop.signIn("n1@example.com", "192.0.2.1")).status, 200);
});

test("other changes are limited per session, not per shared address", options, async (t) => {
  const shop = await start(t, { proxy: "vercel" });
  const [busy, calm] = [await shop.guest("192.0.2.1"), await shop.guest("192.0.2.1")];
  for (let i = 0; i < 60; i++) assert.equal((await shop.post(busy, "wishlist-add", { productId: "products-1" }, "192.0.2.1")).status, 200, `change ${i + 1}`);
  await assertLimited(await shop.post(busy, "wishlist-add", { productId: "products-1" }, "192.0.2.1"));
  assert.equal((await shop.post(calm, "wishlist-add", { productId: "products-1" }, "192.0.2.1")).status, 200);
});

test("a flood of public reads is refused without affecting other clients", options, async (t) => {
  const shop = await start(t, { proxy: "vercel" });
  const flood = [];
  for (let i = 0; i < 16; i++)
    flood.push(...await Promise.all(Array.from({ length: 40 }, async () => {
      const response = await shop.get("/api/commerce/categories", "192.0.2.1");
      await response.arrayBuffer();
      return response;
    })));
  assert.equal(flood.filter((r) => r.status === 200).length, 600, "300 on each of the two servers");
  await assertLimited(flood.at(-1));
  assert.equal((await shop.get("/shop/", "192.0.2.1")).status, 429);
  assert.equal((await shop.get("/about/", "192.0.2.1")).status, 429);
  assert.equal((await shop.get("/shop/", "192.0.2.2")).status, 200);
});

test("a full limiter forgets the oldest clients instead of refusing everyone", () => {
  let now = 0;
  const take = createLocalLimiter({ max: 3, clock: () => now });
  const rule = { limit: 2, seconds: 60 };
  assert.deepEqual([take("a", rule).allowed, take("a", rule).allowed, take("a", rule).allowed], [true, true, false]);
  for (const key of ["b", "c", "d"]) assert.equal(take(key, rule).allowed, true, key);
  assert.equal(take("d", rule).allowed, true);
  assert.equal(take("d", rule).allowed, false);
  now = 45000;
  assert.equal(take("d", rule).retryAfter, 15);
  now = 60000;
  assert.equal(take("d", rule).allowed, true);
});

test("client addresses are normalized", () => {
  const request = (forwarded, remoteAddress = "10.0.0.1") => ({ headers: { "x-forwarded-for": forwarded }, socket: { remoteAddress } });
  assert.equal(clientAddress(request("192.0.2.1"), "vercel"), "192.0.2.1");
  assert.equal(clientAddress(request("192.0.2.1")), "10.0.0.1");
  for (const bad of [undefined, "", "unknown", "x".repeat(5000)]) assert.equal(clientAddress(request(bad), "vercel"), "10.0.0.1");
  assert.equal(clientAddress(request(undefined, "::ffff:192.0.2.9")), "192.0.2.9");
  // One household or server usually holds a whole /64, so its addresses count together.
  assert.equal(clientAddress(request("2001:db8:1:2:aaaa::1"), "vercel"), clientAddress(request("2001:0db8:1:2::bbbb"), "vercel"));
  assert.notEqual(clientAddress(request("2001:db8:1:2::1"), "vercel"), clientAddress(request("2001:db8:1:3::1"), "vercel"));
  assert.equal(clientAddress({ headers: {}, socket: {} }), "unknown");
});
