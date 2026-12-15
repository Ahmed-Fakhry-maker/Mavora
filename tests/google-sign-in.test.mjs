import { test } from "node:test";
import assert from "node:assert/strict";
import { mockFirebase } from "./helpers/firebase-auth.mjs";
import { startCartServer } from "./helpers/cart-server.mjs";

const options = { timeout: 60000 };
const sam = { email: "sam@example.com", name: "Sam" };

async function start(t, settings) {
  const firebase = mockFirebase(settings);
  const shop = await startCartServer({ firebaseAuth: firebase.auth });
  t.after(() => shop.close());
  // A browser without JavaScript that keeps its cookies and does not follow redirects.
  function browser() {
    const jar = new Map();
    async function request(path, init = {}) {
      const cookie = [...jar].map(([name, value]) => `${name}=${value}`).join("; ");
      const response = await fetch(shop.origin + path, { redirect: "manual", ...init, headers: { ...init.headers, cookie } });
      for (const line of response.headers.getSetCookie()) {
        const [, name, value] = line.match(/^([^=]+)=([^;]*)/);
        if (/Max-Age=0/.test(line)) jar.delete(name); else jar.set(name, value);
      }
      return { status: response.status, location: response.headers.get("location"), cookies: response.headers.getSetCookie(), html: await response.text() };
    }
    const session = async () => JSON.parse((await request("/api/commerce/session")).html);
    const post = async (action, body = {}) => request(`/api/commerce/${action}`, {
      method: "POST", headers: { origin: shop.origin, "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ _csrf: (await session()).csrf, ...body }),
    });
    return {
      jar, request, post,
      user: async () => (await session()).user?.email ?? null,
      cartCount: async () => Number((await request("/cart/")).html.match(/data-cart-count>(\d+)/)[1]),
      async google(account, body) {
        const { location } = await post("shopper-google", body);
        return request(firebase.googleReply(location, account));
      },
    };
  }
  const called = (method) => firebase.calls.filter(({ url }) => url.includes(`accounts:${method}`));
  return { firebase, shop, browser, called };
}

test("a shopper signs in with Google, keeping the cart and the destination", options, async (t) => {
  const { firebase, shop, browser, called } = await start(t);
  const visitor = browser();
  for (const page of ["sign-in", "register"])
    assert.match((await visitor.request(`/account/${page}/?next=%2Fcheckout%2F`)).html, /action="\/api\/commerce\/shopper-google".*?name="next" value="\/checkout\/".*?Continue with Google/s);
  await visitor.post("cart-add", { productId: "products-2", size: "M" });
  const before = visitor.jar.get("mavora_session");
  const begin = await visitor.post("shopper-google", { next: "/checkout/" });
  assert.equal(begin.status, 303);
  assert.equal(new URL(begin.location).origin, "https://accounts.google.com");
  assert.match(begin.cookies.join(), /mavora_google=[\w-]+; Path=\/account\/google\/; HttpOnly; SameSite=Lax/);
  assert.equal(called("createAuthUri")[0].payload.continueUri, `${shop.origin}/account/google/`);
  const reply = firebase.googleReply(begin.location, sam);
  const done = await visitor.request(reply);
  assert.deepEqual([done.status, done.location], [303, "/checkout/"]);
  assert.equal(await visitor.user(), "sam@example.com");
  assert.equal(await visitor.cartCount(), 1);
  assert.notEqual(visitor.jar.get("mavora_session"), before, "the session is replaced");
  assert.equal(visitor.jar.has("mavora_google"), false);
  assert.match((await visitor.request("/account/")).html, /<h2>Sam<\/h2>/);
  assert.doesNotMatch(await shop.dump(), /test-only-(google|refresh|session)/);
  // Going back to the same address neither signs in again nor breaks the session.
  assert.equal((await visitor.request(reply)).location, "/account/");
  assert.equal(called("signInWithIdp").length, 1);
});

test("Google opens the account that already uses the address", options, async (t) => {
  const { firebase, browser } = await start(t);
  const visitor = browser();
  const account = { email: sam.email, password: "old-password" };
  await visitor.post("shopper-register", { ...account, name: "Sam", rePassword: account.password });
  firebase.users.get(sam.email).emailVerified = true;
  await visitor.post("shopper-login", account);
  await visitor.post("cart-add", { productId: "products-2", size: "M" });
  const other = browser();
  await other.google(sam);
  assert.equal(await other.cartCount(), 1);
  assert.equal(await visitor.user(), sam.email);
  assert.equal(firebase.users.size, 1);
});

test("a reply is refused outside the browser that started it", options, async (t) => {
  const { firebase, browser, called } = await start(t);
  const [attacker, victim] = [browser(), browser()];
  const reply = firebase.googleReply((await attacker.post("shopper-google")).location, { email: "attacker@example.com", name: "A" });
  for (const prepare of [() => {}, () => victim.post("shopper-google")]) {
    await prepare();
    const page = await victim.request(reply);
    assert.equal(page.status, 400);
    assert.match(page.html, /has expired or was already used/);
    assert.match(page.html, /Continue with Google/);
    assert.equal(await victim.user(), null);
  }
  victim.jar.set("mavora_google", "nonsense");
  assert.equal((await victim.request(reply)).status, 400);
  assert.equal(called("signInWithIdp").length, 0);
});

test("starting needs a form from the shop, and destinations stay inside it", options, async (t) => {
  const { browser, called } = await start(t);
  const visitor = browser();
  assert.equal((await visitor.post("shopper-google", { _csrf: "0".repeat(64) })).status, 403);
  assert.equal(called("createAuthUri").length, 0);
  assert.equal((await visitor.google(sam, { next: "https://example.com/" })).location, "/account/");
});

test("problems at Google or Firebase are explained and sign nobody in", options, async (t) => {
  const { firebase, browser } = await start(t);
  const log = t.mock.method(console, "error", () => {});
  const visitor = browser();
  const cancelled = await visitor.google(null);
  assert.equal(cancelled.status, 400);
  assert.match(cancelled.html, /Google sign-in was cancelled/);
  const unconfirmed = await visitor.google({ email: "new@example.com", name: "New", emailVerified: false });
  assert.equal(unconfirmed.status, 403);
  assert.match(unconfirmed.html, /Google has not confirmed this email address/);
  firebase.users.set("off@example.com", { localId: "uid-off", email: "off@example.com", disabled: true });
  const disabled = await visitor.google({ email: "off@example.com" });
  assert.equal(disabled.status, 403);
  assert.match(disabled.html, /has been disabled/);
  const { location } = await visitor.post("shopper-google");
  const unknown = await visitor.request(firebase.googleReply(location, sam).replace(/code=[^&]+/, "code=private-code"));
  assert.equal(unknown.status, 400);
  firebase.state.googleError = "OPERATION_NOT_ALLOWED : The identity provider configuration is not found.";
  const off = await visitor.post("shopper-google");
  assert.equal(off.status, 503);
  assert.match(off.html, /Google sign-in is currently unavailable/);
  assert.equal(await visitor.user(), null);
  assert.doesNotMatch(JSON.stringify(log.mock.calls.map((call) => call.arguments)), /private-code/);
});

test("a shopper without a password deletes the account through Google", options, async (t) => {
  const { firebase, browser, called } = await start(t);
  const visitor = browser();
  await visitor.google(sam);
  assert.match((await visitor.request("/account/")).html, /Confirm with Google and delete/);
  // Another Google account changes nothing and leaves nothing behind.
  const wrong = await visitor.post("shopper-delete-google");
  assert.equal(new URL(wrong.location).searchParams.get("login_hint"), sam.email);
  const refused = await visitor.request(firebase.googleReply(wrong.location, { email: "other@example.com", name: "Other" }));
  assert.equal(refused.status, 403);
  assert.deepEqual([...firebase.users.keys()], [sam.email]);
  assert.equal(await visitor.user(), sam.email);
  const { location } = await visitor.post("shopper-delete-google");
  assert.equal(called("delete").length, 1, "nothing is deleted before Google confirms");
  const done = await visitor.request(firebase.googleReply(location, sam));
  assert.equal(done.location, "/account/?deleted=1");
  assert.equal(firebase.users.size, 0);
  assert.equal(await visitor.user(), null);
  assert.equal((await visitor.post("shopper-delete-google")).status, 401);
});

test("Google sign-in stays hidden until it is turned on", options, async (t) => {
  const { browser, called } = await start(t, { google: false });
  const visitor = browser();
  assert.doesNotMatch((await visitor.request("/account/sign-in/")).html, /Google/);
  assert.equal((await visitor.post("shopper-google")).status, 503);
  assert.equal((await visitor.request("/account/google/?code=x&state=y")).status, 404);
  assert.equal(called("createAuthUri").length, 0);
});

test("attempts are limited per address", options, async (t) => {
  const { browser } = await start(t);
  const visitor = browser();
  const statuses = [];
  for (let i = 0; i < 41; i++) statuses.push((await visitor.post("shopper-google")).status);
  assert.deepEqual([statuses[39], statuses[40]], [303, 429]);
});
