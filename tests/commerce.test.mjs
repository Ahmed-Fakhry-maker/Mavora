import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRouteClient } from "../scripts/route-api.mjs";
import {
  collection,
  product,
  shopQuery,
  imageURL,
  CommerceError,
} from "../scripts/commerce-models.mjs";
import { createSessionStore, sessionCookie } from "../scripts/session.mjs";
import { commerceConfig, safeReturn } from "../scripts/shop.mjs";
import { paymentURL } from "../scripts/orders.mjs";
import { startCommerceServer, ids } from "./helpers/commerce-server.mjs";

async function customer(t, config = {}) {
  const server = await startCommerceServer(config);
  t.after(server.close);
  let cookie = "",
    csrf = "";
  async function request(
    path,
    {
      body,
      method = body ? "POST" : "GET",
      origin = server.url,
      headers = {},
    } = {},
  ) {
    const response = await fetch(server.url + path, {
      method,
      redirect: "manual",
      headers: {
        Accept: "application/json",
        Cookie: cookie,
        ...(body ? { Origin: origin, "Content-Type": "application/json" } : {}),
        ...headers,
      },
      body: body ? JSON.stringify({ _csrf: csrf, ...body }) : undefined,
    });
    if (response.headers.get("set-cookie"))
      cookie = response.headers.get("set-cookie").split(";")[0];
    return response;
  }
  async function refresh() {
    const r = await request("/api/commerce/session");
    const s = await r.json();
    csrf = s.csrf;
    return s;
  }
  const act = (action, body = {}, options) =>
    request(`/api/commerce/${action}`, { body, ...options });
  async function login() {
    await refresh();
    const r = await act("sign-in", {
      email: "customer@example.test",
      password: "test-password",
    });
    assert.equal(r.status, 200);
    await refresh();
  }
  return { ...server, request, refresh, act, login, cookie: () => cookie };
}

test("Route normalization keeps string identities, escapes remote image origins and rejects malformed contracts", async () => {
  const fixture = JSON.parse(
    await readFile("tests/fixtures/route-public.json", "utf8"),
  );
  const result = collection(fixture, product);
  assert.equal(result.items[0].provider, "route");
  assert.equal(typeof result.items[0].id, "string");
  assert.equal(
    imageURL("https://example.test/tracking.png"),
    "/images/shop-unavailable.svg",
  );
  assert.equal(imageURL("javascript:alert(1)"), "/images/shop-unavailable.svg");
  assert.throws(
    () => product({ ...fixture.data[0], price: "149" }),
    CommerceError,
  );
  assert.throws(() => product({ ...fixture.data[0], _id: 1 }), CommerceError);
  assert.throws(() => collection({ data: [], metadata: {} }), CommerceError);
  const query = shopQuery(
    new URLSearchParams({
      keyword: "a & b",
      category: ids.product,
      min: "12.50",
      max: "20",
      page: "2",
      sort: "price",
    }),
  );
  assert.equal(query.get("category[in]"), ids.product);
  assert.equal(query.get("keyword"), "a & b");
  assert.equal(query.get("limit"), "12");
  for (const q of [
    "page=-1",
    "page=1&page=2",
    "other=1",
    "min=20&max=10",
    "sort=evil",
    "limit=51",
    "brand=1",
  ])
    assert.throws(() => shopQuery(new URLSearchParams(q)));
});

test("fixed Route client uses endpoint-specific auth, sanitizes errors, times out and never replays mutations", async () => {
  let calls = [];
  const client = createRouteClient({
    fetchImpl: async (url, options) => {
      calls.push({ url, ...options });
      return new Response('{"status":"success"}');
    },
  });
  await client.request("/api/v2/cart", {
    method: "POST",
    body: { productId: ids.product },
    token: "secret",
  });
  assert.equal(calls[0].headers.token, "secret");
  assert.equal(calls[0].headers.Authorization, "Bearer secret");
  await client.request("/api/v1/addresses", { token: "secret" });
  assert.equal(calls[1].headers.Authorization, undefined);
  await client.request("/api/v1/products");
  assert.equal(calls[2].headers.token, undefined);
  assert.throws(() => createRouteClient({ baseURL: "https://attacker.test" }));
  const failing = createRouteClient({
    fetchImpl: async () =>
      new Response('{"message":"password=secret address=private"}', {
        status: 400,
      }),
  });
  await assert.rejects(
    failing.request("/api/v2/cart", { method: "POST" }),
    (e) => !e.message.includes("secret") && e.status === 400,
  );
  let attempts = 0;
  const network = createRouteClient({
    fetchImpl: async () => {
      attempts++;
      throw new Error("private diagnostic");
    },
  });
  await assert.rejects(
    network.request("/api/v2/cart", { method: "POST" }),
    (e) => e.code === "unknown_outcome",
  );
  assert.equal(attempts, 1);
  const timeout = createRouteClient({
    timeout: 5,
    fetchImpl: (_, opts) =>
      new Promise((_, reject) => {
        const timer = setTimeout(() => reject(new Error("fallback")), 100);
        opts.signal.addEventListener("abort", () => {
          clearTimeout(timer);
          reject(new Error("timeout"));
        });
      }),
  });
  await assert.rejects(
    timeout.request("/api/v1/products"),
    (e) => e.code === "provider_unavailable",
  );
});

test("sessions expire, rotate, persist encrypted and set secure cookies", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "mavora-session-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  let now = 0;
  const file = join(directory, "sessions.json"),
    secret = "a".repeat(40);
  const store = await createSessionStore({
    file,
    secret,
    now: () => now,
    ttl: 100,
  });
  const first = await store.create(null, { token: "private-token" });
  const second = await store.create(first.sid, { token: "private-token" });
  assert.equal(await store.get(first.sid), null);
  assert.notEqual(first.session.csrf, second.session.csrf);
  assert.doesNotMatch(await readFile(file, "utf8"), /private-token|csrf/);
  const restored = await createSessionStore({ file, secret, now: () => now });
  assert.equal((await restored.get(second.sid)).token, "private-token");
  now = 101;
  assert.equal(await store.get(second.sid), null);
  assert.match(
    sessionCookie(second.sid, true),
    /HttpOnly; SameSite=Lax; Max-Age=28800; Secure/,
  );
  assert.throws(() =>
    commerceConfig({ NODE_ENV: "production", ROUTE_ACCOUNTS_ENABLED: "true" }),
  );
  assert.equal(safeReturn("//attacker.test/"), "/account/");
  assert.equal(safeReturn("/cart/"), "/cart/");
  assert.throws(() =>
    paymentURL("https://checkout.stripe.com.attacker.test/c/pay/123"),
  );
  assert.throws(() => paymentURL("https://user@checkout.stripe.com/c/pay/123"));
});

test("SSR catalog pagination, filters, errors and APIs remain separate from sample products", async (t) => {
  const c = await customer(t);
  const response = await fetch(c.url + "/shop/?page=2");
  const html = await response.text();
  assert.equal(response.status, 200);
  assert.match(html, /Page 2 of 2/);
  assert.match(html, /data-provider="route"/);
  assert.doesNotMatch(html, /data-add=|data-price-id=|private-test-token/);
  assert.match(html, /currency|EGP/);
  const listing = await c.request("/api/commerce/products?page=2");
  assert.equal((await listing.json()).items.length, 1);
  assert.equal((await c.request("/api/commerce/products?page=0")).status, 400);
  assert.equal((await c.request("/api/commerce/arbitrary-path")).status, 404);
  assert.equal(
    (await c.request("/api/commerce/cart-add", { method: "PUT", body: {} }))
      .status,
    405,
  );
  const detail = await fetch(`${c.url}/shop/products/${ids.product}/`);
  assert.match(await detail.text(), /Product details are supplied by the provider/);
  assert.equal((await c.request("/api/commerce/cart")).status, 401);
});

test("auth rotates sessions, rejects CSRF/origin/extra fields, keeps tokens server-side and logs out", async (t) => {
  const c = await customer(t);
  await c.refresh();
  const anonymous = c.cookie();
  assert.equal(
    (
      await c.act("sign-in", {
        email: "a@example.test",
        password: "test-password",
        _csrf: "wrong",
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await c.act(
        "sign-in",
        { email: "a@example.test", password: "test-password" },
        { origin: "https://attacker.test" },
      )
    ).status,
    403,
  );
  assert.equal(
    (
      await c.act("sign-in", {
        email: "a@example.test",
        password: "test-password",
        token: "injected",
      })
    ).status,
    400,
  );
  await c.login();
  assert.equal((await c.act("profile", { name: "x".repeat(20000) })).status, 413);
  assert.notEqual(c.cookie(), anonymous);
  const session = await c.refresh();
  assert.equal(session.user.id, ids.user);
  assert.equal(session.token, undefined);
  const personal = await c.request("/api/commerce/addresses");
  assert.equal(personal.headers.get("cache-control"), "no-store");
  assert.equal((await c.act("logout")).status, 200);
  assert.equal((await c.request("/api/commerce/cart")).status, 401);
});

test("unverified keyword search and account features stay unavailable by default", async t => {
  const c = await customer(t, { accountsEnabled: false, keywordSearchEnabled: false, currency: null });
  const page = await fetch(c.url + "/shop/"); const html = await page.text();
  assert.equal(page.status, 200); assert.match(html, /keyword search is currently unavailable/);
  assert.doesNotMatch(html, /name="keyword"/); assert.match(html, /currency unconfirmed/);
  assert.equal((await c.request("/api/commerce/products?keyword=Woman")).status, 503);
  assert.equal((await fetch(c.url + "/account/")).status, 503);
  assert.throws(() => commerceConfig({ COMMERCE_SESSION_FILE: "DIST/sessions.json" }));
});

test("recovery stages, profile, wishlist and address ownership use explicit provider endpoints", async (t) => {
  const c = await customer(t);
  await c.refresh();
  assert.equal(
    (
      await c.act("reset-password", {
        newPassword: "test-password",
        rePassword: "test-password",
      })
    ).status,
    400,
  );
  assert.equal(
    (await c.act("forgot-password", { email: "a@example.test" })).status,
    200,
  );
  assert.equal(
    (await c.act("verify-reset", { resetCode: "123456" })).status,
    200,
  );
  assert.equal(
    (
      await c.act("reset-password", {
        newPassword: "test-password",
        rePassword: "test-password",
      })
    ).status,
    200,
  );
  await c.login();
  assert.equal(
    (await c.act("wishlist-add", { productId: ids.product })).status,
    200,
  );
  assert.equal(
    (await (await c.request("/api/commerce/wishlist")).json()).length,
    1,
  );
  assert.equal(
    (await c.act("wishlist-remove", { productId: ids.product })).status,
    200,
  );
  assert.equal(
    (
      await c.act("address-add", {
        name: "Home",
        details: "Test street",
        phone: "01000000000",
        city: "Cairo",
      })
    ).status,
    200,
  );
  assert.equal(
    (await c.act("address-remove", { addressId: ids.stranger })).status,
    403,
  );
  assert.equal(c.state.addresses.length, 1);
  assert.equal(
    (await c.act("address-remove", { addressId: ids.address })).status,
    200,
  );
  assert.equal(
    (
      await c.act("profile", {
        name: "Updated",
        email: "new@example.test",
        phone: "01000000000",
      })
    ).status,
    200,
  );
  assert.equal((await c.refresh()).user.name, "Updated");
  assert.equal(
    (
      await c.act("change-password", {
        currentPassword: "test-password",
        password: "new-test-password",
        rePassword: "new-test-password",
      })
    ).status,
    200,
  );
  assert.equal((await c.request("/api/commerce/cart")).status, 401);
});

test("cart serializes concurrent changes, validates counts and reconciles uncertain additions", async (t) => {
  const c = await customer(t);
  await c.login();
  c.state.delay = 30;
  const responses = await Promise.all([
    c.act("cart-add", { productId: ids.product }),
    c.act("cart-add", { productId: ids.product }),
  ]);
  assert.deepEqual(responses.map((r) => r.status).sort(), [200, 409]);
  assert.equal(c.state.cart[0].count, 1);
  assert.equal(
    (await c.act("cart-quantity", { productId: ids.product, count: 0 })).status,
    400,
  );
  assert.equal(
    (await c.act("cart-quantity", { productId: ids.product, count: 3 })).status,
    200,
  );
  assert.equal(
    (await (await c.request("/api/commerce/cart")).json()).items[0].count,
    3,
  );
  assert.equal(
    (await c.act("cart-coupon", { couponName: "invalid" })).status,
    400,
  );
  assert.equal(
    (await c.act("cart-coupon", { couponName: "TEST" })).status,
    200,
  );
  assert.equal(
    (await (await c.request("/api/commerce/cart")).json()).discountedTotal,
    100,
  );
  c.state.unknownCart = true;
  assert.equal(
    (await c.act("cart-add", { productId: ids.product })).status,
    503,
  );
  assert.equal(
    (await c.act("cart-add", { productId: ids.product })).status,
    409,
  );
  assert.equal((await c.request("/api/commerce/cart")).status, 200);
  c.state.unknownCart = false;
  assert.equal(c.state.cart[0].count, 4);
  assert.equal(
    (await c.act("cart-remove", { productId: ids.product })).status,
    200,
  );
});

test("checkout gates, session-bound history, duplicate controls and authoritative payment status", async (t) => {
  const c = await customer(t);
  await c.login();
  await c.act("cart-add", { productId: ids.product });
  const shipping = {
    cartId: ids.cart,
    details: "Test street",
    phone: "01000000000",
    city: "Cairo",
    postalCode: "12345",
  };
  const result = await c.act("order-cash", shipping);
  assert.equal(result.status, 200);
  assert.equal((await c.act("order-cash", shipping)).status, 409);
  assert.equal(c.state.orders.length, 1);
  const history = await c.request("/api/commerce/orders");
  const orders = await history.json();
  assert.equal(orders[0].paid, false);
  assert.match(
    c.state.calls.find((call) => call.path.includes("/orders/user/")).path,
    new RegExp(ids.user),
  );
  assert.equal(
    (await c.request("/api/commerce/orders?userId=" + ids.stranger)).status,
    200,
  );
  c.state.foreignOrders = true;
  assert.equal((await c.request("/api/commerce/orders")).status, 502);
  const disabled = await customer(t, { cashEnabled: false });
  await disabled.login();
  await disabled.act("cart-add", { productId: ids.product });
  assert.equal((await disabled.act("order-cash", shipping)).status, 503);
  const uncertain = await customer(t);
  await uncertain.login();
  await uncertain.act("cart-add", { productId: ids.product });
  uncertain.state.unknownOrder = true;
  assert.equal((await uncertain.act("order-cash", shipping)).status, 503);
  assert.equal((await uncertain.act("order-cash", shipping)).status, 409);
  assert.equal(uncertain.state.orders.length, 1);
  const crossSession = await customer(t);
  await crossSession.login();
  await crossSession.act("cart-add", { productId: ids.product });
  crossSession.state.unknownOrder = true;
  await crossSession.act("order-cash", shipping);
  await crossSession.act("logout");
  await crossSession.login();
  crossSession.state.cartId = ids.cart; // Provider still exposes the submitted cart after a lost response.
  crossSession.state.cart = [
    { product: crossSession.state.products[0], price: 149, count: 1 },
  ];
  assert.equal((await crossSession.act("order-cash", shipping)).status, 409);
  assert.equal(crossSession.state.orders.length, 1);
});

test("online checkout constructs a configured return and review writes enforce ownership and escaping", async (t) => {
  const c = await customer(t);
  await c.login();
  await c.act("cart-add", { productId: ids.product });
  const online = await c.act("order-online", {
    cartId: ids.cart,
    details: "Test street",
    phone: "01000000000",
    city: "Cairo",
  });
  assert.equal(online.status, 200);
  assert.match(
    (await online.json()).redirect,
    /^https:\/\/checkout.stripe.com\/c\//,
  );
  const checkout = c.state.calls.find((call) =>
    call.path.includes("checkout-session"),
  );
  assert.equal(checkout.query.get("url"), c.url + "/checkout/return/");
  assert.equal(
    (
      await c.act("review-add", {
        productId: ids.product,
        review: '<script>alert("x")</script>',
        rating: 4,
      })
    ).status,
    200,
  );
  const page = await fetch(`${c.url}/shop/products/${ids.product}/`);
  const html = await page.text();
  assert.match(html, /&lt;script&gt;/);
  assert.doesNotMatch(html, /<script>alert/);
  c.state.reviews[0].user._id = ids.stranger;
  assert.equal(
    (
      await c.act("review-delete", {
        productId: ids.product,
        reviewId: ids.review,
      })
    ).status,
    403,
  );
  c.state.reviews[0].user._id = ids.user;
  assert.equal(
    (
      await c.act("review-update", {
        productId: ids.product,
        reviewId: ids.review,
        review: "Updated",
        rating: 5,
      })
    ).status,
    200,
  );
  assert.equal(
    (
      await c.act("review-delete", {
        productId: ids.product,
        reviewId: ids.review,
      })
    ).status,
    200,
  );
});
