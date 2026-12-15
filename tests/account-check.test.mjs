import { test } from "node:test";
import assert from "node:assert/strict";
import { mockFirebase } from "./helpers/firebase-auth.mjs";
import { startCartServer } from "./helpers/cart-server.mjs";
import { testStore } from "./helpers/stores.mjs";
import { createSessionCheck } from "../scripts/session-check.mjs";

const options = { timeout: 60000 };
const minutes = (n) => n * 60000;
const every = { every: minutes(5), hold: 30000 };
const account = (email) => ({ email, password: "six123" });

async function start(t) {
  const firebase = mockFirebase();
  const shop = await startCartServer({ firebaseAuth: firebase.auth });
  t.after(() => shop.close());
  // A signed-in shopper with one product in the cart.
  async function member(email) {
    const shopper = await shop.shopper();
    if (!firebase.users.has(email)) {
      assert.equal((await shopper.post("shopper-register", { ...account(email), name: "Someone" })).status, 200);
      firebase.users.get(email).emailVerified = true;
    }
    const response = await shopper.post("shopper-login", account(email));
    assert.equal(response.status, 200);
    const cookie = response.headers.get("set-cookie").split(";")[0];
    const get = (path) => fetch(shop.origin + path, { headers: { cookie } });
    const session = async () => (await get("/api/commerce/session")).json();
    const { csrf } = await session();
    const post = (name, body = {}) => fetch(`${shop.origin}/api/commerce/${name}`, {
      method: "POST", redirect: "manual", headers: { origin: shop.origin, cookie, accept: "application/json", "content-type": "application/json" },
      body: JSON.stringify({ _csrf: csrf, ...body }),
    });
    assert.equal((await post("cart-add", { productId: "products-2", size: "M" })).status, 200);
    return { get, session, post, user: async () => (await session()).user?.email ?? null };
  }
  const refreshes = () => firebase.calls.filter(({ url }) => url.includes("securetoken")).length;
  return { firebase, shop, member, refreshes };
}

test("a disabled user loses access within five minutes while others stay signed in", options, async (t) => {
  const { firebase, shop, member, refreshes } = await start(t);
  const [a, a2, b] = [await member("a@example.com"), await member("a@example.com"), await member("b@example.com")];
  firebase.users.get("a@example.com").disabled = true;
  await shop.ageChecks(minutes(4));
  assert.equal(await a.user(), "a@example.com");
  assert.equal(refreshes(), 0, "a recent confirmation is reused");
  await shop.ageChecks(minutes(1));
  // Every way in is checked: changes, pages, support pages and personal data.
  assert.equal((await a.post("cart-add", { productId: "products-1", size: "M" })).status, 403);
  assert.doesNotMatch(await (await a2.get("/account/")).text(), /a@example\.com/);
  assert.equal(await a.user(), null);
  assert.equal(await a2.user(), null);
  assert.equal(await b.user(), "b@example.com");
  assert.equal((await b.post("cart-add", { productId: "products-1", size: "M" })).status, 200);
  assert.equal(refreshes(), 3, "one check per session");
  firebase.users.get("a@example.com").disabled = false;
  const again = await member("a@example.com");
  assert.equal((await (await again.get("/api/commerce/cart")).json()).items.length, 1, "the cart is kept");
});

for (const [reason, change] of [
  ["a changed password", (users) => { users.get("a@example.com").password = "changed1"; }],
  ["a deleted Firebase user", (users) => { users.delete("a@example.com"); }],
  ["an address that is no longer confirmed", (users) => { users.get("a@example.com").emailVerified = false; }],
]) test(`${reason} ends the session at the next check`, options, async (t) => {
  const { firebase, shop, member } = await start(t);
  const a = await member("a@example.com");
  change(firebase.users);
  await shop.ageChecks(minutes(5));
  assert.equal(await a.user(), null);
});

test("a Firebase outage signs nobody out for 30 minutes, then pauses accounts without ending them", options, async (t) => {
  const { firebase, shop, member, refreshes } = await start(t);
  const logged = [];
  t.mock.method(console, "error", (...args) => logged.push(args.join(" ")));
  const a = await member("a@example.com");
  for (const [message, status] of [["QUOTA_EXCEEDED", 429], ["API key not valid. Please pass a valid API key.", 400], ["PROJECT_NUMBER_MISMATCH", 400], ["INTERNAL", 500]]) {
    Object.assign(firebase.state, { refreshError: message, refreshStatus: status });
    await shop.ageChecks(minutes(6));
    assert.equal(await a.user(), "a@example.com", message);
    const before = refreshes();
    assert.equal(await a.user(), "a@example.com");
    assert.equal(refreshes(), before, "the next attempt waits");
  }
  await shop.ageChecks(minutes(7));
  const paused = await a.get("/api/commerce/cart");
  assert.equal(paused.status, 503);
  assert.equal((await a.get("/shop/")).status, 200, "products stay available");
  assert.equal((await a.get("/about/")).status, 200);
  firebase.state.refreshError = null;
  await shop.ageChecks(0);
  assert.equal(await a.user(), "a@example.com", "the session survived");
  assert.equal((await (await a.get("/api/commerce/cart")).json()).items.length, 1);
  assert.doesNotMatch(logged.join("\n"), /refresh-token|example\.com|test-only-key/);
});

test("simultaneous requests share one check, and late ones wait for its answer", options, async (t) => {
  const { firebase, shop, member, refreshes } = await start(t);
  const a = await member("a@example.com");
  firebase.state.beforeRefresh = () => new Promise((resolve) => setTimeout(resolve, 300));
  await shop.ageChecks(minutes(5));
  assert.deepEqual(new Set(await Promise.all(Array.from({ length: 12 }, a.user))), new Set(["a@example.com"]));
  assert.equal(refreshes(), 1);
  // After a long absence nobody is let in before the account is confirmed.
  firebase.users.get("a@example.com").disabled = true;
  await shop.ageChecks(minutes(120));
  assert.deepEqual(new Set(await Promise.all(Array.from({ length: 12 }, a.user))), new Set([null]));
  assert.equal(refreshes(), 2);
});

test("support pages show who is signed in", options, async (t) => {
  const { shop, member } = await start(t);
  const a = await member("a@example.com");
  const label = async (get, path) => (await (await get(path)).text()).match(/aria-label="(Your profile|Sign in)"/)?.[1];
  const visitor = await shop.shopper();
  for (const path of ["/about/", "/contact/", "/privacy/"]) {
    assert.equal(await label(a.get, path), "Your profile", path);
    assert.equal(await label(visitor.get, path), "Sign in", path);
  }
});

test("the account page signs out every browser without JavaScript", options, async (t) => {
  const { member } = await start(t);
  const [a, a2, b] = [await member("a@example.com"), await member("a@example.com"), await member("b@example.com")];
  const page = await (await a.get("/account/")).text();
  const form = page.match(/<form method="post" action="\/api\/commerce\/shopper-logout-all".*?<\/form>/s)?.[0];
  assert.match(form, /Sign out everywhere/);
  const response = await a.post("shopper-logout-all");
  assert.equal(response.status, 200);
  const cookie = response.headers.get("set-cookie").split(";")[0];
  const { redirect } = await response.json();
  const after = await (await fetch(new URL(redirect, response.url), { headers: { cookie } })).text();
  assert.match(after, /signed out on every browser/);
  assert.equal(await a2.user(), null);
  assert.equal(await b.user(), "b@example.com");
});

test("refresh requests contain only the token, and only definite answers revoke", options, async () => {
  const { auth, calls, state, users } = mockFirebase();
  const { refreshToken } = await auth.authenticate("shopper-register", { ...account("a@example.com"), name: "A" });
  users.get("a@example.com").emailVerified = true;
  const result = await auth.refresh(refreshToken);
  assert.equal(result.emailVerified, true);
  assert.notEqual(result.refreshToken, refreshToken);
  const { url, options: request } = calls.at(-1);
  assert.equal(url, "https://securetoken.googleapis.com/v1/token?key=test-only-key");
  assert.equal(request.redirect, "error");
  assert.ok(request.signal);
  assert.deepEqual(Object.fromEntries(new URLSearchParams(request.body)), { grant_type: "refresh_token", refresh_token: refreshToken });
  for (const code of ["TOKEN_EXPIRED", "USER_DISABLED", "USER_NOT_FOUND", "INVALID_REFRESH_TOKEN"]) {
    state.refreshError = code;
    await assert.rejects(auth.refresh(refreshToken), { code: "session_revoked" });
  }
  for (const code of ["INVALID_GRANT_TYPE", "MISSING_REFRESH_TOKEN", "SOMETHING_NEW"]) {
    state.refreshError = code;
    await assert.rejects(auth.refresh(refreshToken), { code: "auth_unavailable" });
  }
});

test("stored tokens are unreadable without the session cookie", options, async (t) => {
  const { auth } = mockFirebase();
  const { store, dump, ageChecks } = await testStore(t, { auth });
  const guest = await store.createGuest();
  const { sid } = await store.signIn(guest.sid, await store.verify("shopper-register", { ...account("a@example.com"), name: "A" }));
  assert.equal((await store.open(sid)).emailVerified, false);
  assert.equal(await store.claimCheck(sid, every), null, "not due yet");
  await ageChecks(minutes(5));
  const claims = await Promise.all(Array.from({ length: 5 }, () => store.claimCheck(sid, every)));
  assert.deepEqual(claims.filter(Boolean), ["test-only-refresh-token-1"]);
  assert.doesNotMatch(await dump(), /test-only-refresh-token/);
  assert.equal(await store.finishCheck(sid, { refreshToken: "next-token", emailVerified: true }), true);
  const session = await store.open(sid);
  assert.ok(session.checkAge < minutes(1));
  assert.equal(session.emailVerified, true);
  await ageChecks(minutes(5));
  assert.equal(await store.claimCheck(sid, every), "next-token");
  // A check that finishes after sign-out must not revive the session.
  await store.signOut(sid);
  assert.equal(await store.finishCheck(sid, { refreshToken: "late", emailVerified: true }), false);
  assert.equal(await store.open(sid), null);
  await store.end(sid);
});

test("a stored session without a confirmed address ends at once", options, async (t) => {
  const { auth } = mockFirebase();
  const { store } = await testStore(t, { auth });
  const guest = await store.createGuest();
  const { sid } = await store.signIn(guest.sid, await store.verify("shopper-register", { ...account("a@example.com"), name: "A" }));
  assert.equal(await createSessionCheck({ store, auth })(sid), null);
  assert.equal(await store.open(sid), null);
});

test("sign-ins from before this release end once and keep the cart", options, async (t) => {
  const { auth } = mockFirebase();
  const old = { ...auth, refresh: undefined, authenticate: async (...args) => ({ ...await auth.authenticate(...args), refreshToken: undefined }) };
  const { store } = await testStore(t, { auth: old });
  const guest = await store.createGuest();
  const { sid } = await store.signIn(guest.sid, await store.verify("shopper-register", { ...account("a@example.com"), name: "A" }));
  const open = createSessionCheck({ store, auth });
  assert.equal(await open(sid), null);
  assert.equal(await store.open(sid), null);
  assert.ok(await open(guest.sid) === null && (await open((await store.createGuest()).sid)).csrf, "guests are unaffected");
});
