import { test } from "node:test";
import assert from "node:assert/strict";
import { createFirebaseAuth } from "../scripts/firebase-auth.mjs";
import { startCartServer } from "./helpers/cart-server.mjs";
import { mockFirebase } from "./helpers/firebase-auth.mjs";

test("Firebase uses the password REST endpoints and accepts existing short passwords", async () => {
  const { auth, calls } = mockFirebase();
  const body = {
    email: " shopper@example.com ",
    password: "six123",
    name: "Shopper",
  };
  const identity = await auth.authenticate("shopper-register", body);
  assert.deepEqual(identity, {
    uid: "uid-1",
    email: "shopper@example.com",
    emailVerified: false,
    name: "Shopper",
    projectId: "test-only-project",
    refreshToken: "test-only-refresh-token-1",
    idToken: identity.idToken,
  });
  assert.equal(
    calls[0].url,
    "https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=test-only-key",
  );
  assert.deepEqual(calls[0].payload, {
    email: "shopper@example.com",
    password: "six123",
    displayName: "Shopper",
    returnSecureToken: true,
  });
  assert.equal(calls[0].options.redirect, "error");
  await auth.authenticate("shopper-login", body);
  assert.match(calls[1].url, /accounts:signInWithPassword/);
  assert.equal(calls[1].payload.displayName, undefined);
  await assert.rejects(
    auth.authenticate("shopper-login", { ...body, password: "wrong" }),
    { status: 401, code: "credentials" },
  );
  await assert.rejects(auth.authenticate("shopper-register", body), {
    status: 409,
  });
});

test("Firebase rejects missing configuration and invalid details before calling the API", async () => {
  await assert.rejects(
    createFirebaseAuth({ apiKey: "", projectId: "" }).authenticate(
      "shopper-login",
      {},
    ),
    { status: 503, code: "auth_not_configured" },
  );
  const { auth, calls } = mockFirebase();
  const body = { email: "valid@example.com", name: "Name", password: "six123" };
  for (const changes of [
    { email: "username" },
    { password: "" },
    { password: "x".repeat(129) },
  ])
    await assert.rejects(
      auth.authenticate("shopper-login", { ...body, ...changes }),
      { status: 400 },
    );
  for (const changes of [{ name: " " }, { password: "short" }])
    await assert.rejects(
      auth.authenticate("shopper-register", { ...body, ...changes }),
      { status: 400 },
    );
  assert.equal(calls.length, 0);
});

test("Firebase errors are safe and distinguish credentials, policy, disabled provider and rate limits", async () => {
  for (const [message, status, code] of [
    ["INVALID_PASSWORD", 401, "credentials"],
    ["EMAIL_NOT_FOUND", 401, "credentials"],
    ["USER_DISABLED", 403, "auth_error"],
    ["OPERATION_NOT_ALLOWED", 503, "auth_error"],
    ["TOO_MANY_ATTEMPTS_TRY_LATER", 429, "auth_error"],
    ["WEAK_PASSWORD : secret-value", 400, "auth_error"],
    ["PASSWORD_DOES_NOT_MEET_REQUIREMENTS", 400, "auth_error"],
    ["UNKNOWN_ERROR secret-value", 503, "auth_error"],
  ]) {
    const auth = createFirebaseAuth({
      apiKey: "test",
      projectId: "test",
      fetchImpl: async () =>
        Response.json({ error: { message } }, { status: 400 }),
    });
    await assert.rejects(
      auth.authenticate("shopper-login", {
        email: "a@example.com",
        password: "secret-value",
      }),
      (error) => {
        assert.equal(error.status, status, message);
        assert.equal(error.code, code);
        assert.doesNotMatch(error.message, /secret-value/);
        return true;
      },
    );
  }
  for (const fetchImpl of [
    async () => {
      throw new Error("offline");
    },
    async () => new Response("not json"),
  ]) {
    const auth = createFirebaseAuth({
      apiKey: "test",
      projectId: "test",
      fetchImpl,
    });
    await assert.rejects(
      auth.authenticate("shopper-register", {
        email: "a@example.com",
        name: "A",
        password: "six123",
      }),
      { status: 503, code: "unknown_outcome" },
    );
  }
  const auth = createFirebaseAuth({
    apiKey: "test",
    projectId: "test",
    fetchImpl: async () => Response.json({ email: "a@example.com" }),
  });
  await assert.rejects(
    auth.authenticate("shopper-login", {
      email: "a@example.com",
      password: "six123",
    }),
    { status: 502 },
  );
});

async function browser(shop) {
  let cookie, csrf;
  const get = (path) =>
    fetch(shop.origin + path, { headers: cookie ? { cookie } : {} });
  async function refresh() {
    const response = await get("/api/commerce/session");
    cookie = response.headers.get("set-cookie")?.split(";")[0] || cookie;
    csrf = (await response.json()).csrf;
  }
  await refresh();
  return {
    get,
    read: async (path) => (await get("/api/commerce/" + path)).json(),
    cookie: () => cookie,
    async post(action, data = {}, native = false) {
      const response = await fetch(shop.origin + "/api/commerce/" + action, {
        method: "POST",
        redirect: "manual",
        headers: {
          origin: shop.origin,
          cookie,
          accept: native ? "text/html" : "application/json",
          "content-type": "application/x-www-form-urlencoded",
        },
        body: new URLSearchParams({ _csrf: csrf, ...data }),
      });
      if (response.headers.has("set-cookie")) {
        cookie = response.headers.get("set-cookie").split(";")[0];
        await refresh();
      }
      return response;
    },
  };
}

test("Firebase registration/login rotate sessions, preserve shopping across browsers and keep credentials private", async (t) => {
  const firebase = mockFirebase();
  const shop = await startCartServer({ firebaseAuth: firebase.auth });
  t.after(() => shop.close());
  const a = await browser(shop),
    b = await browser(shop);
  const credentials = { email: "shopper@example.com", password: "six123" };
  const page = await (await a.get("/account/")).text();
  assert.match(page, /type="email"/);
  assert.doesNotMatch(page, /Choose a username|12–128/);
  assert.equal((await a.get("/account/sign-in/")).status, 200);
  assert.equal((await a.get("/account/register/")).status, 200);
  await a.post("cart-add", { productId: "products-1", size: "M" });
  await a.post("wishlist-add", { productId: "products-1" });
  assert.equal((await a.post("shopper-register", { ...credentials, name: "Shopper <safe>" })).status, 200);
  firebase.users.get(credentials.email).emailVerified = true;
  const guestCookie = a.cookie();
  const response = await a.post("shopper-login", credentials);
  assert.equal(response.status, 200);
  assert.notEqual(a.cookie(), guestCookie);
  assert.match(response.headers.get("set-cookie"), /HttpOnly; SameSite=Lax/);
  const old = await fetch(shop.origin + "/api/commerce/session", {
    headers: { cookie: guestCookie },
  });
  assert.equal((await old.json()).user, null);
  const session = await a.read("session");
  assert.deepEqual(session.user, {
    name: "Shopper <safe>",
    email: credentials.email,
  });
  assert.doesNotMatch(JSON.stringify(session), /idToken|refreshToken|six123/);
  assert.match(await (await a.get("/account/")).text(), /Shopper &lt;safe&gt;/);
  const stored = await shop.dump();
  assert.match(stored, /shopper@example\.com/);
  assert.doesNotMatch(stored, /password|six123|idToken|refreshToken|token-uid|test-only-refresh-token|"salt"|"hash"/);
  await b.post("cart-add", { productId: "products-1", size: "M" });
  await b.post("cart-add", { productId: "products-1", size: "M" });
  await b.post("wishlist-add", { productId: "products-2" });
  assert.equal((await b.post("shopper-login", credentials)).status, 200);
  assert.equal((await b.read("cart")).items[0].count, 1);
  assert.equal((await a.read("wishlist")).length, 2);
  const signedInCookie = a.cookie();
  assert.equal((await a.post("shopper-logout")).status, 200);
  assert.notEqual(a.cookie(), signedInCookie);
  assert.equal((await a.read("session")).user, null);
  assert.deepEqual(await a.read("wishlist"), []);
  assert.equal((await b.read("wishlist")).length, 2);
  const failed = await a.post(
    "shopper-login",
    { ...credentials, password: "wrong" },
    true,
  );
  assert.equal(failed.status, 401);
  const failedPage = await failed.text();
  assert.match(failedPage, /The email or password is incorrect/);
  assert.match(failedPage, /value="shopper@example.com"/);
  assert.doesNotMatch(failedPage, /value="wrong"/);
  assert.equal(
    (await a.post("shopper-register", { ...credentials, name: "Duplicate" }))
      .status,
    409,
  );
  assert.equal((await a.read("session")).user, null);
});

test("an unconfigured running storefront cannot fall back to local username accounts", async (t) => {
  const shop = await startCartServer({
    firebaseAuth: createFirebaseAuth({ apiKey: "", projectId: "" }),
  });
  t.after(() => shop.close());
  const a = await browser(shop);
  assert.equal((await a.read("session")).accountsEnabled, false);
  assert.equal(
    (
      await a.post("shopper-register", {
        username: "local",
        name: "Local",
        password: "long-local-password",
      })
    ).status,
    503,
  );
  assert.equal((await a.read("session")).user, null);
});

test("separate auth pages preserve safe destinations and reject mismatched signup passwords before Firebase", async (t) => {
  const firebase = mockFirebase();
  const shop = await startCartServer({ firebaseAuth: firebase.auth });
  t.after(() => shop.close());
  const a = await browser(shop);
  const login = await (await a.get("/account/sign-in/?next=%2Fcheckout%2F")).text();
  assert.match(login, /<title>Mavora \| Sign in<\/title>/);
  assert.match(login, /action="\/api\/commerce\/shopper-login"/);
  assert.doesNotMatch(login, /action="\/api\/commerce\/shopper-register"/);
  assert.match(login, /href="\/account\/register\/\?next=%2Fcheckout%2F"/);
  const signup = await (await a.get("/account/register/?next=%2Fcheckout%2F")).text();
  assert.match(signup, /name="rePassword"[^>]*required/);
  assert.doesNotMatch(signup, /action="\/api\/commerce\/shopper-login"/);
  const credentials = { name: "Shopper", email: "forms@example.com", password: "six123", next: "/checkout/" };
  const mismatch = await a.post("shopper-register", { ...credentials, rePassword: "different" }, true);
  assert.equal(mismatch.status, 400);
  const errorPage = await mismatch.text();
  assert.match(errorPage, /The passwords must match/);
  assert.match(errorPage, /action="\/api\/commerce\/shopper-register"/);
  assert.match(errorPage, /name="next" value="\/checkout\/"/);
  assert.match(errorPage, /value="forms@example.com"/);
  assert.doesNotMatch(errorPage, /value="six123"|value="different"/);
  assert.equal(firebase.calls.length, 0);
  assert.equal((await a.read("session")).user, null);
  const registered = await a.post("shopper-register", { ...credentials, rePassword: "six123" }, true);
  assert.equal(registered.status, 303);
  assert.equal(registered.headers.get("location"), "/account/sign-in/?emailed=1&next=%2Fcheckout%2F");
  assert.match(await (await a.get(registered.headers.get("location"))).text(), /name="next" value="\/checkout\/"/);
  firebase.users.get(credentials.email).emailVerified = true;
  const first = await a.post("shopper-login", { email: credentials.email, password: credentials.password, next: "/checkout/" }, true);
  assert.equal(first.headers.get("location"), "/checkout/");
  const alreadySignedIn = await fetch(shop.origin + "/account/sign-in/?next=%2Fwishlist%2F", { redirect: "manual", headers: { cookie: a.cookie() } });
  assert.equal(alreadySignedIn.status, 303);
  assert.equal(alreadySignedIn.headers.get("location"), "/wishlist/");
  await a.post("shopper-logout");
  for (const next of ["https://example.com/", "//example.com/", "/account/register/"]) {
    const externalPage = await (await a.get("/account/sign-in/?next=" + encodeURIComponent(next))).text();
    assert.match(externalPage, /name="next" value="\/account\/"/);
  }
  const signedIn = await a.post("shopper-login", { email: credentials.email, password: credentials.password, next: "https://example.com/" }, true);
  assert.equal(signedIn.status, 303);
  assert.equal(signedIn.headers.get("location"), "/account/");
});

test("account deletion confirms the password, then removes shopping data and the Firebase user", async (t) => {
  t.mock.method(console, "error", () => {});
  const firebase = mockFirebase();
  const shop = await startCartServer({ firebaseAuth: firebase.auth });
  t.after(() => shop.close());
  const a = await browser(shop), b = await browser(shop);
  const credentials = { email: "leaving@example.com", password: "six123" };
  assert.equal((await a.post("shopper-delete", { password: "six123" })).status, 401);
  assert.equal(firebase.calls.length, 0);
  await a.post("shopper-register", { ...credentials, name: "Leaving" });
  firebase.users.get(credentials.email).emailVerified = true;
  await a.post("shopper-login", credentials);
  await b.post("shopper-login", credentials);
  await a.post("wishlist-add", { productId: "products-1" });
  await a.post("shopper-review", { productId: "products-1", rating: 5, review: "A review to be deleted." });
  assert.match(await (await a.get("/account/")).text(), /action="\/api\/commerce\/shopper-delete"/);

  const wrong = await a.post("shopper-delete", { password: "wrong1" }, true);
  assert.equal(wrong.status, 401);
  const page = await wrong.text();
  assert.match(page, /password is incorrect/);
  assert.match(page, /Signed in as leaving@example\.com/);
  assert.equal((await a.read("wishlist")).length, 1);

  // If Firebase fails, local data is already gone and the shopper can finish later.
  firebase.state.failDelete = true;
  const before = a.cookie();
  const partial = await a.post("shopper-delete", { password: "six123" });
  assert.equal(partial.status, 503);
  const { error } = await partial.json();
  assert.equal(error.code, "unknown_outcome");
  assert.match(error.message, /Sign in/);
  assert.notEqual(a.cookie(), before);
  assert.equal((await a.read("session")).user, null);
  assert.equal((await b.read("session")).user, null);
  assert.ok(firebase.users.has(credentials.email));
  assert.doesNotMatch(await shop.dump(), /leaving@example\.com|A review to be deleted/);

  firebase.state.failDelete = false;
  await a.post("shopper-login", credentials);
  assert.deepEqual(await a.read("wishlist"), []);
  const done = await a.post("shopper-delete", { password: "six123" }, true);
  assert.equal(done.status, 303);
  assert.match(await (await a.get(done.headers.get("location"))).text(), /Your account and shopping data were deleted/);
  assert.equal(firebase.users.size, 0);
  assert.equal((await a.post("shopper-login", credentials)).status, 401);
});
