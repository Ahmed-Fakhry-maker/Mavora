import { layout } from "../src/templates/components.mjs";
import { infoPage } from "../src/templates/pages.mjs";
import { shell, e } from "../src/templates/commerce-ui.mjs";
import { shopListing, shopProduct } from "../src/templates/shop.mjs";
import { storefront } from "../src/templates/storefront.mjs";
import { accountPage } from "../src/templates/account.mjs";
import {
  cartPage,
  checkoutPage,
  ordersPage,
} from "../src/templates/checkout.mjs";
import {
  CommerceError,
  id,
  integer,
  product,
  taxonomy,
  collection,
  shopQuery,
} from "./commerce-models.mjs";
import { createCatalog } from "./reactbd.mjs";
import { guestShop } from "./guest-shop.mjs";
import { shopperService, emptyShopping } from "./shoppers.mjs";
import { createLocks } from "./locks.mjs";
import { createFirebaseAuth } from "./firebase-auth.mjs";
import { profilePage } from "../src/templates/discovery.mjs";
import {
  createSessionStore,
  cookieId,
  sessionCookie,
  requireCSRF,
} from "./session.mjs";
import { accountService } from "./account.mjs";
import { cartService } from "./cart.mjs";
import { orderService } from "./orders.mjs";
import { reviewService } from "./reviews.mjs";
import { resolve, sep } from "node:path";
import { randomBytes } from "node:crypto";

export function commerceConfig(env = process.env) {
  const production = env.NODE_ENV === "production";
  const enabled = (name) => env[name] === "true";
  const config = {
    enabled: env.COMMERCE_ENABLED !== "false",
    accountsEnabled: enabled("ROUTE_ACCOUNTS_ENABLED"),
    keywordSearchEnabled: enabled("ROUTE_KEYWORD_SEARCH_ENABLED"),
    cashEnabled: enabled("ROUTE_CASH_ORDERS_ENABLED"),
    onlineEnabled: enabled("ROUTE_ONLINE_CHECKOUT_ENABLED"),
    ordersEnabled: enabled("ROUTE_ORDER_HISTORY_ENABLED"),
    origin: env.APP_ORIGIN,
    // Extra exact origins for hosts that serve one deployment under several names.
    alternateOrigins: (env.APP_ALTERNATE_ORIGINS || "").split(",").map((value) => value.trim()).filter(Boolean),
    currency: env.CATALOG_CURRENCY || env.ROUTE_CURRENCY || null,
    production,
  };
  // Without it every form would be rejected, so fail at startup instead.
  if (production && config.enabled && !config.origin)
    throw new Error(
      "Production requires APP_ORIGIN, the exact public HTTPS origin without a trailing slash (for example https://shop.example).",
    );
  for (const origin of [config.origin, ...config.alternateOrigins].filter(Boolean)) {
    const u = URL.parse(origin);
    if (
      !u ||
      u.origin !== origin ||
      (production
        ? u.protocol !== "https:"
        : !["http:", "https:"].includes(u.protocol))
    )
      throw new Error(
        "APP_ORIGIN must be an application origin (HTTPS in production), without a trailing slash.",
      );
  }
  if (config.currency && !/^[A-Z]{3}$/.test(config.currency))
    throw new Error(
      "Use a three-letter currency code.",
    );
  if (config.currency)
    new Intl.NumberFormat("en", {
      style: "currency",
      currency: config.currency,
    });
  if (env.COMMERCE_SESSION_FILE) {
    const canonical = value => process.platform === "win32" ? resolve(value).toLowerCase() : resolve(value);
    const file = canonical(env.COMMERCE_SESSION_FILE);
    for (const root of ["dist", "public", "src"])
      if (file === canonical(root) || file.startsWith(canonical(root) + sep))
        throw new Error(
          "COMMERCE_SESSION_FILE must be outside served and browser-source directories.",
        );
  }
  if (
    production &&
    config.accountsEnabled &&
    (!config.origin ||
      !env.COMMERCE_SESSION_FILE ||
      !env.COMMERCE_SESSION_SECRET ||
      env.COMMERCE_SINGLE_INSTANCE !== "true")
  )
    throw new Error(
      "Production accounts require APP_ORIGIN, encrypted persistent sessions, and COMMERCE_SINGLE_INSTANCE=true. Use an injected shared store for multiple instances.",
    );
  if (
    (config.cashEnabled || config.onlineEnabled) &&
    (!config.accountsEnabled || !config.ordersEnabled || !config.currency)
  )
    throw new Error(
      "Checkout requires accounts, verified currency and order-history enablement.",
    );
  return config;
}
const actionFields = {
  "sign-in": ["email", "password", "next"],
  register: ["name", "email", "password", "rePassword", "phone", "next"],
  logout: [],
  "forgot-password": ["email"],
  "verify-reset": ["resetCode"],
  "reset-password": ["newPassword", "rePassword"],
  profile: ["name", "email", "phone"],
  "change-password": ["currentPassword", "password", "rePassword"],
  "wishlist-add": ["productId"],
  "wishlist-remove": ["productId"],
  "address-add": ["name", "details", "phone", "city"],
  "address-remove": ["addressId"],
  "demo-checkout": ["cartVersion"],
  "cart-add": ["productId","size"],
  "cart-quantity": ["productId", "count","size"],
  "cart-remove": ["productId","size"],
  "cart-clear": [],
  "cart-restore": ["undoToken"],
  "compare-add": ["productId"],
  "compare-remove": ["productId"],
  "recent-clear": [],
  "shopper-register": ["email", "username", "name", "password", "rePassword", "next"],
  "shopper-login": ["email", "username", "password", "next"],
  "shopper-logout": [],
  "shopper-review": ["productId", "rating", "review"],
  "shopper-review-delete": ["productId"],
  "shopper-review-helpful": ["productId", "reviewId"],
  "cart-coupon": ["couponName"],
  checkout: ["cartId", "cartVersion", "details", "phone", "city", "postalCode", "paymentMethod"],
  "order-cash": ["cartId", "cartVersion", "details", "phone", "city", "postalCode"],
  "order-online": ["cartId", "cartVersion", "details", "phone", "city"],
  "review-add": ["productId", "review", "rating"],
  "review-update": ["productId", "reviewId", "review", "rating"],
  "review-delete": ["productId", "reviewId"],
};
export function safeReturn(value, fallback = "/account/") {
  if (typeof value !== "string") return fallback;
  return /^\/(?:shop\/(?:(?:compare|finder|recent)\/|products\/(?:[a-f\d]{24}|(?:products|amazon|walmart)-\d+)\/)?|account\/(?:addresses\/|orders\/)?|wishlist\/|cart\/|checkout\/(?:return\/)?)?(?:\?[^\s#\\]*)?$/i.test(
    value,
  )
    ? value
    : fallback;
}
async function readBody(request, action) {
  const type = (request.headers["content-type"] || "").split(";")[0];
  if (!["application/json", "application/x-www-form-urlencoded"].includes(type))
    throw new CommerceError("Use JSON or an HTML form.", 415);
  const chunks = await new Promise((resolveBody, rejectBody) => {
    let length = 0;
    const buffers = [];
    const cleanup = () => {
      request.off("data", onData); request.off("end", onEnd);
      request.off("error", onError); request.off("aborted", onAborted);
    };
    const onData = chunk => {
      length += chunk.length;
      if (length > 16384) {
        cleanup(); request.resume();
        rejectBody(new CommerceError("The submitted form is too large.", 413));
      } else buffers.push(chunk);
    };
    const onEnd = () => { cleanup(); resolveBody(buffers); };
    const onError = () => { cleanup(); rejectBody(new CommerceError("The form could not be read.")); };
    const onAborted = onError;
    request.on("data", onData); request.on("end", onEnd);
    request.on("error", onError); request.on("aborted", onAborted);
  });
  const raw = Buffer.concat(chunks).toString("utf8");
  let body;
  try {
    if (type === "application/json") body = JSON.parse(raw);
    else {
      const params = new URLSearchParams(raw);
      for (const [key] of params)
        if (params.getAll(key).length > 1) throw new Error();
      body = Object.fromEntries(params);
    }
  } catch {
    throw new CommerceError("Malformed request body.");
  }
  if (!body || Array.isArray(body) || typeof body !== "object")
    throw new CommerceError("Invalid form details.");
  const accepted = new Set(["_csrf", "_return", ...actionFields[action]]);
  for (const [key, value] of Object.entries(body))
    if (!accepted.has(key) || !["string", "number"].includes(typeof value))
      throw new CommerceError("Unsupported form field.");
  return body;
}
export async function createCommerceHandler({
  // Only explicitly injected clients use the legacy account integration.
  client,
  catalog = client ? null : createCatalog(),
  config = client ? commerceConfig() : commerceConfig({
    NODE_ENV:process.env.NODE_ENV, APP_ORIGIN:process.env.APP_ORIGIN,
    COMMERCE_ENABLED:process.env.COMMERCE_ENABLED,
    COMMERCE_SESSION_FILE:process.env.COMMERCE_SESSION_FILE,
    CATALOG_CURRENCY: process.env.CATALOG_CURRENCY || "USD"
  }),
  sessions,
  firebaseAuth = createFirebaseAuth(),
} = {}) {
  sessions ||= await createSessionStore({
    file: process.env.COMMERCE_SESSION_FILE,
    secret: process.env.COMMERCE_SESSION_SECRET,
  });
  const shoppers = catalog && shopperService(sessions, firebaseAuth);
  const accounts = client && accountService(client),
    carts = client && cartService(client),
    reviews = client && reviewService(client);
  const shoppingLocks = createLocks();
  const locks = new Map(),
    limits = new Map(),
    cache = new Map();
  async function cached(key, fn) {
    const entry = cache.get(key);
    if (entry?.expires > Date.now()) return entry.value;
    const value = await fn();
    if (cache.size >= 120) cache.delete(cache.keys().next().value);
    cache.set(key, { value, expires: Date.now() + 60000 });
    return value;
  }
  const listing = (params) => {
    const q = shopQuery(params);
    if (q.has("keyword") && !config.keywordSearchEnabled) throw new CommerceError("Product keyword search is unavailable from the provider. Use category, brand and price filters.", 503, "feature_disabled");
    return cached(`products:${q}`, async () =>
      collection(
        await client.request("/api/v1/products", { query: q }),
        product,
      ),
    );
  };
  async function taxonomyList(kind) {
    return cached(kind, async () => {
      const first = collection(
        await client.request(`/api/v1/${kind}`, {
          query: { limit: 50, page: 1 },
        }),
        taxonomy,
      );
      if (first.pages > 10)
        throw new CommerceError(
          "Provider taxonomy exceeds the supported limit.",
          502,
        );
      const items = [...first.items];
      for (let page = 2; page <= first.pages; page++)
        items.push(
          ...collection(
            await client.request(`/api/v1/${kind}`, {
              query: { limit: 50, page },
            }),
            taxonomy,
          ).items,
        );
      return items;
    });
  }
  function rateLimit(request) {
    const now = Date.now(),
      key = request.socket.remoteAddress;
    for (const [k, v] of limits) if (v.expires < now) limits.delete(k);
    const entry = limits.get(key) || { count: 0, expires: now + 60000 };
    if (++entry.count > 40 || limits.size > 10000)
      throw new CommerceError(
        "Too many requests. Wait a minute before trying again.",
        429,
      );
    limits.set(key, entry);
  }
  return async function handleCommerce(request, response) {
    const url = URL.parse(request.url, "http://localhost");
    if (!url) {
      response.writeHead(400, {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "no-store",
      });
      response.end("Bad request");
      return true;
    }
    const path = url.pathname;
    // Provider deployments may append their own success/cancel paths to the base URL.
    const normalizedPath = path.replace(/\/{2,}/g, "/").replace(/\/$/, "");
    const paymentReturn = ["/allorders", "/checkout/return/allorders"].includes(normalizedPath);
    const paymentCancel = normalizedPath === "/checkout/return/cart";
    if (["GET", "HEAD"].includes(request.method) && (paymentReturn || paymentCancel || path === "/cart")) {
      response.writeHead(303, {
        Location: paymentReturn ? "/checkout/return/" : "/cart/",
        "Cache-Control": "no-store",
      });
      response.end();
      return true;
    }
    const infoType = { "/about/": "about", "/contact/": "contact", "/privacy/": "privacy" }[path];
    if (infoType && config.enabled && (catalog || config.accountsEnabled) && ["GET", "HEAD"].includes(request.method)) {
      const sessionId = cookieId(request);
      const current = sessionId ? await sessions.get(sessionId) : null;
      const user = catalog ? null : current?.user;
      if (user || catalog) {
        response.writeHead(200, {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
        });
        response.end(request.method === "HEAD" ? undefined : layout({ ...infoPage(infoType), user, demo: !!catalog, cartCount:current?.reactbd?.lines.reduce((sum,l)=>sum+l.count,0)??0 }));
        return true;
      }
    }
    const api = path.startsWith("/api/commerce/");
    const page =
      ["/", "/browse", "/browse/", "/shop", "/shop/", "/shop/compare/", "/shop/finder/", "/shop/recent/"].includes(path) ||
      path.startsWith("/shop/products/") ||
      path === "/account/" ||
      path.startsWith("/account/") ||
      ["/wishlist/", "/cart/", "/checkout/", "/checkout/return/"].includes(
        path,
      );
    if (!api && !page) return false;
    const active = path.startsWith("/account/")
      ? ["addresses", "orders"].includes(path.split("/")[2])
        ? path.split("/")[2]
        : "account"
      : path.split("/")[1] || "home";
    // Keep old bookmarks and query state on the single Shop listing route.
    if (["/browse", "/browse/", "/shop"].includes(path) && ["GET", "HEAD"].includes(request.method)) {
      response.writeHead(308, { Location: `/shop/${url.search}` });
      response.end();
      return true;
    }
    // A disabled integration serves the explicit static entry-page fallback.
    if (!config.enabled && ["/", "/shop/"].includes(path)) return false;
    response.setHeader("Cache-Control", "no-store");
    response.setHeader("X-Content-Type-Options", "nosniff");
    response.setHeader("Referrer-Policy", "same-origin");
    response.setHeader(
      "Content-Security-Policy",
      catalog
        ? "frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'; script-src 'self'; img-src 'self' https://images.pexels.com https://i.ibb.co https://fakestoreapi.com"
        : "frame-ancestors 'none'; base-uri 'self'; form-action 'self' https://checkout.stripe.com",
    );
    const json = (status, data) => {
      response.writeHead(status, {
        "Content-Type": "application/json; charset=utf-8",
      });
      response.end(JSON.stringify(data));
    };
    const html = (status, content, title = "Shop products", image) => {
      response.writeHead(status, {
        "Content-Type": "text/html; charset=utf-8",
      });
      response.end(
        layout({
          title,
          description: "Explore fashion, electronics, home and more with Mavora.",
          image,
          content,
          active,
          pageClass: "commerce",
          user: catalog ? session?.shopper : session?.user,
          demo: !!catalog,
          cartCount: session?.reactbd?.lines.reduce((n,l)=>n+l.count,0)??0,
        }),
      );
    };
    const redirect = (value) => {
      response.writeHead(303, { Location: value });
      response.end();
    };
    let sid = cookieId(request),
      session, checkoutSubmission, shopperSubmission;
    const wantsJSON =
      (request.headers.accept || "").includes("application/json") ||
      (api && request.method === "GET");
    const origin =
      config.origin || `http://127.0.0.1:${request.socket.localPort}`;
    const origins = config.origin
      ? [config.origin, ...(config.alternateOrigins || [])]
      : ["127.0.0.1", "localhost", "[::1]"].map((host) => `http://${host}:${request.socket.localPort}`);
    try {
      if (!config.enabled)
        throw new CommerceError(
          "The shop is disabled on this server.",
          503,
          "feature_disabled",
        );
      session = sid && (await sessions.get(sid));
      if(catalog){
        const reading = ["GET", "HEAD"].includes(request.method);
        if (!reading && (!api || request.method !== "POST"))
          throw new CommerceError("Unsupported shop method.", 405);
        const endpoint = api && path.slice("/api/commerce/".length);
        const stored = session;
        session = stored ? await shoppers.open(stored) : null;
        // Only pages with forms and the session endpoint need a stored session.
        // Other anonymous reads use an empty one that is never saved.
        if (!session && reading) {
          if (request.method === "GET" && (!api || endpoint === "session")) {
            const created = await sessions.create(sid);
            sid = created.sid;
            session = structuredClone(created.session);
            response.setHeader("Set-Cookie", sessionCookie(sid, config.production));
          } else session = { csrf: randomBytes(32).toString("hex") };
        }
        // Re-read the session under its lock; it may have been rotated or ended.
        const exclusive = (work) => {
          const currentSid = sid, { csrf } = session;
          return shoppingLocks.run(`session:${currentSid}`, async () => {
            const latest = await sessions.get(currentSid);
            if (latest?.csrf !== csrf)
              throw new CommerceError("Your session changed. Reload this page.", 409, "session_changed");
            return work(latest);
          });
        };
        const withProfile = (key, work) => key ? shoppingLocks.run(key, work) : work();
        // Browsing history is optional: it must never revive a session or break a page.
        const recordView = async (productId) => {
          if (request.method !== "GET") return;
          try {
            await exclusive((latest) => withProfile(latest.shopperKey, async () => {
              const copy = await shoppers.open(latest);
              copy.reactbd ??= emptyShopping();
              copy.reactbd.recent = [productId, ...(copy.reactbd.recent || []).filter((id) => id !== productId)].slice(0, 10);
              await sessions.commit([...(await shoppers.entries(copy)), [sid, copy]]);
            }));
          } catch (error) {
            if (!(error instanceof CommerceError))
              console.error("Browsing history was not saved.", error.code || error.name);
          }
        };
        const context = {
          catalog: catalog.read(), currency: config.currency || "USD", path, url, html, json, redirect, shoppers,
          durable: !!sessions.persistent, authProvider: firebaseAuth?.provider, authConfigured: firebaseAuth?.configured,
          next: safeReturn(url.searchParams.get("next")), recordView,
        };
        if (reading) {
          await guestShop({ ...context, session }).render();
          return true;
        }
        rateLimit(request);
        const action = endpoint;
        if (!Object.hasOwn(actionFields, action)) throw new CommerceError("Shop endpoint not found.", 404);
        const body = await readBody(request, action);
        requireCSRF(request, session, body, origins);
        const signingIn = ["shopper-register", "shopper-login"].includes(action);
        if (signingIn) shopperSubmission = body;
        if (locks.has(sid)) throw new CommerceError("Another change is in progress.", 409, "busy");
        locks.set(sid, true);
        const lockedSid = sid;
        try {
          const refuseSwitch = (current) => {
            if (current.shopper) throw new CommerceError("Sign out before switching profiles.");
          };
          if (signingIn) refuseSwitch(session);
          // The identity provider can be slow, so contact it before taking any lock.
          const verified = signingIn && await shoppers.verify(action, body);
          let destination;
          await exclusive((latest) => withProfile(verified ? verified.key : latest.shopperKey, async () => {
            const next = await shoppers.open(latest);
            const shopping = guestShop({ ...context, session: next });
            if (signingIn) {
              refuseSwitch(next);
              const { entries, session: member } = await verified.resolve(next.reactbd);
              ({ sid, session } = await sessions.create(sid, member, entries));
              destination = safeReturn(body.next);
            } else if (action === "shopper-logout") {
              ({ sid, session } = await sessions.create(sid, { reactbd: emptyShopping() }));
              destination = "/account/";
            } else if (action.startsWith("shopper-review")) {
              await shoppingLocks.run(`reviews:${body.productId}`, async () =>
                sessions.commit(await shoppers.review(action, body, next, context.catalog)));
              session = next;
              destination = `/shop/products/${body.productId}/`;
            } else {
              destination = shopping.change(action, body);
              await sessions.commit([...(await shoppers.entries(next)), [sid, next]]);
              session = next;
            }
          }));
          if (sid !== lockedSid) {
            session = structuredClone(session);
            response.setHeader("Set-Cookie", sessionCookie(sid, config.production));
          }
          const shop = guestShop({ ...context, session: structuredClone(session) });
          destination ||= safeReturn(body._return, action.startsWith("wishlist-") ? "/wishlist/" : action.startsWith("compare-") ? "/shop/compare/" : action === "recent-clear" ? "/shop/recent/" : "/cart/");
          if (wantsJSON) json(200, { redirect: destination, cartCount: shop.count(), compared: session.reactbd.compared || [], ...(["cart-quantity", "cart-remove", "cart-restore", "cart-clear"].includes(action) ? { cart: shop.cart(), cartHTML: shop.cartHTML() } : {}) });
          else redirect(destination);
        } finally { locks.delete(lockedSid); }
        return true;
      }
      const options = () => ({
        active,
        session,
        returnTo: path + url.search,
        accountsEnabled: config.accountsEnabled,
        keywordSearchEnabled: config.keywordSearchEnabled,
        currency: config.currency,
        cashEnabled: config.cashEnabled,
        onlineEnabled: config.onlineEnabled,
        ordersEnabled: config.ordersEnabled,
      });
      const orders = orderService(client, carts, {
        ...config,
        origin,
        checkoutStore: sessions,
      });
      const loggedIn = () => {
        if (!config.accountsEnabled)
          throw new CommerceError(
            "Accounts are disabled while provider checks are pending.",
            503,
            "feature_disabled",
          );
        if (!session?.user || !session.token)
          throw new CommerceError(
            "Sign in to access your shop account.",
            401,
            "unauthorized",
          );
      };
      if (api && request.method !== "GET") {
        const action = path.slice("/api/commerce/".length);
        if (action === "demo-checkout" || !Object.hasOwn(actionFields, action))
          throw new CommerceError("Shop endpoint not found.", 404);
        if (request.method !== "POST") {
          response.setHeader("Allow", "POST");
          throw new CommerceError("Use POST for this shop action.", 405);
        }
        if (!config.accountsEnabled)
          throw new CommerceError(
            "Accounts are disabled while provider checks are pending.",
            503,
            "feature_disabled",
          );
        rateLimit(request);
        const body = await readBody(request, action);
        requireCSRF(request, session, body, origins);
        if (action === "checkout") checkoutSubmission = body;
        if (locks.has(sid))
          throw new CommerceError(
            "Another change is in progress. Wait for it to finish, then reload.",
            409,
            "busy",
          );
        locks.set(sid, true);
        const lockedSid = sid;
        try {
          const publicActions = [
            "sign-in",
            "register",
            "forgot-password",
            "verify-reset",
            "reset-password",
          ];
          if (!publicActions.includes(action)) loggedIn();
          let destination = safeReturn(body._return);
          if (["sign-in", "register"].includes(action)) {
            const credentials = await accounts.authenticate(action, body);
            ({ sid, session } = await sessions.create(sid, credentials));
            response.setHeader(
              "Set-Cookie",
              sessionCookie(sid, config.production),
            );
            destination = safeReturn(body.next);
          } else if (action === "logout" || action === "change-password") {
            if (action === "change-password")
              await accounts.password(body, session);
            await sessions.delete(sid);
            session = null;
            response.setHeader(
              "Set-Cookie",
              sessionCookie(null, config.production),
            );
            destination = "/account/sign-in/";
          } else if (
            ["forgot-password", "verify-reset", "reset-password"].includes(
              action,
            )
          ) {
            await accounts.recover(action, body, session);
            destination = {
              "forgot-password": "/account/verify-reset/",
              "verify-reset": "/account/reset-password/",
              "reset-password": "/account/sign-in/",
            }[action];
          } else if (action === "profile")
            await accounts.profile(body, session);
          else if (action.startsWith("wishlist-"))
            await accounts.saveProduct(
              body.productId,
              action === "wishlist-remove",
              session,
            );
          else if (action === "address-add")
            await accounts.addAddress(body, session);
          else if (action === "address-remove")
            await accounts.removeAddress(body.addressId, session);
          else if (action.startsWith("cart-"))
            await carts.mutate(action, body, session);
          else if (action.startsWith("review-"))
            await reviews.mutate(action, body, session);
          else if (action.startsWith("order-") || action === "checkout") {
            let checkoutAction = action;
            if (action === "checkout") {
              if (!["cash", "online"].includes(body.paymentMethod))
                throw new CommerceError("Choose a payment method.");
              if (typeof body.cartVersion !== "string" || !/^[a-f\d]{64}$/.test(body.cartVersion))
                throw new CommerceError("Reload checkout to review your current cart.", 409, "cart_changed");
              checkoutAction = body.paymentMethod === "cash" ? "order-cash" : "order-online";
            }
            Object.defineProperty(session, "persist", {
              value: () => sessions.set(sid, session),
              configurable: true,
            });
            const result = await orders.checkout(checkoutAction, body, session);
            destination = result.redirect || "/account/orders/";
          }
          if (session) await sessions.set(sid, session);
          if (wantsJSON) json(200, { redirect: destination });
          else redirect(destination);
        } finally {
          locks.delete(lockedSid);
          if (session) await sessions.set(sid, session);
        }
        return true;
      }
      if (!["GET", "HEAD"].includes(request.method)) {
        response.setHeader("Allow", "GET, HEAD");
        throw new CommerceError("Use GET for this page.", 405);
      }
      if (api) {
        const endpoint = path.slice("/api/commerce/".length);
        if (endpoint === "products") json(200, await listing(url.searchParams));
        else if (/^products\/[a-f\d]{24}$/i.test(endpoint))
          json(
            200,
            product((await client.request(`/api/v1/${endpoint}`)).data),
          );
        else if (endpoint === "categories" || endpoint === "brands")
          json(200, { items: await taxonomyList(endpoint) });
        else if (/^products\/[a-f\d]{24}\/reviews$/i.test(endpoint))
          json(
            200,
            await reviews.list(
              endpoint.split("/")[1],
              url.searchParams.get("page") || 1,
            ),
          );
        else if (
          ["session", "wishlist", "addresses", "cart", "orders"].includes(
            endpoint,
          )
        ) {
          if (endpoint === "session") {
            if (!session) {
              ({ sid, session } = await sessions.create(sid));
              response.setHeader(
                "Set-Cookie",
                sessionCookie(sid, config.production),
              );
            }
            json(200, {
              user: session.user || null,
              csrf: session.csrf,
              accountsEnabled: config.accountsEnabled,
            });
          } else {
            loggedIn();
            json(
              200,
              endpoint === "wishlist"
                ? await accounts.wishlist(session)
                : endpoint === "addresses"
                  ? await accounts.addresses(session)
                  : endpoint === "cart"
                    ? await carts.get(session)
                    : await orders.history(session),
            );
            await sessions.set(sid, session);
          }
        } else throw new CommerceError("Shop endpoint not found.", 404);
        return true;
      }
      if (!session) {
        ({ sid, session } = await sessions.create(sid));
        response.setHeader("Set-Cookie", sessionCookie(sid, config.production));
      }
      if (path === "/") {
        const [categories, products] = await Promise.all([
          taxonomyList("categories"),
          listing(new URLSearchParams("limit=6")),
        ]);
        html(200, storefront({ categories, products, ...options() }), "A good find for every day", categories[0]?.image);
      } else if (path === "/shop/") {
        const [products, categories, brands] = await Promise.all([
          listing(url.searchParams),
          taxonomyList("categories"),
          taxonomyList("brands"),
        ]);
        html(
          200,
          shopListing({
            products,
            categories,
            brands,
            query: url.searchParams,
            pathname: path,
            ...options(),
          }),
          categories.find(c => c.id === url.searchParams.get("category"))?.name || "Shop products",
        );
      } else if (path.startsWith("/shop/products/")) {
        const match = path.match(/^\/shop\/products\/([a-f\d]{24})\/$/i);
        if (!match) throw new CommerceError("Product not found.", 404);
        const p = product(
          (await client.request(`/api/v1/products/${id(match[1])}`)).data,
        );
        const reviewPage = integer(
          url.searchParams.get("reviewsPage") || 1,
          "review page",
          1,
          10000,
        );
        let result, reviewsError;
        try {
          result = await reviews.list(p.id, reviewPage);
        } catch {
          reviewsError = true;
        }
        html(
          200,
          shopProduct({
            product: p,
            reviews: result,
            reviewsError,
            reviewPage,
            ...options(),
          }),
          p.title,
        );
      } else {
        let view =
          path === "/wishlist/"
            ? "wishlist"
            : path === "/account/"
              ? "profile"
              : path.split("/")[2];
        const publicViews = [
          "sign-in",
          "register",
          "forgot-password",
          "verify-reset",
          "reset-password",
        ];
        if (
          path.startsWith("/account/") &&
          path !== "/account/" &&
          !/^\/account\/(sign-in|register|forgot-password|verify-reset|reset-password|addresses|orders)\/$/.test(
            path,
          )
        )
          throw new CommerceError("Account page not found.", 404);
        if (!config.accountsEnabled)
          html(
            503,
            shell(
              "Shop accounts are unavailable",
              "Accounts and checkout are currently unavailable. You can keep browsing the collection.",
              '<a class="button" href="/shop/">Browse products</a>',
              options(),
            ),
          );
        else if (publicViews.includes(view) && path.startsWith("/account/")) {
          if (
            ["verify-reset", "reset-password"].includes(view) &&
            (!session.recovery ||
              session.recovery.expires < Date.now() ||
              (view === "reset-password" && !session.recovery.verified))
          )
            return (redirect("/account/forgot-password/"), true);
          html(
            200,
            accountPage({
              view,
              next: safeReturn(url.searchParams.get("next")),
              ...options(),
            }),
          );
        } else {
          loggedIn();
          if (path === "/cart/") {
            html(
              200,
              cartPage({ cart: await carts.get(session), ...options() }),
            );
            await sessions.set(sid, session);
          } else if (path === "/checkout/") {
            const currentCart = await carts.get(session);
            let addresses = [], addressesUnavailable = false;
            if (config.ordersEnabled && config.currency && (config.cashEnabled || config.onlineEnabled)) {
              try { addresses = await accounts.addresses(session); }
              catch (error) {
                if (error.status === 401) throw error;
                addressesUnavailable = true;
              }
            }
            const addressId = url.searchParams.get("addressId");
            const selectedAddress = addressId ? addresses.find(a => a.id === id(addressId)) : undefined;
            if (addressId && !selectedAddress && !addressesUnavailable)
              throw new CommerceError("Choose an address saved in your account.", 403);
            html(
              200,
              checkoutPage({
                cart: currentCart,
                addresses,
                selectedAddress,
                addressesUnavailable,
                ...options(),
              }),
            );
            await sessions.set(sid, session);
          } else if (["/account/orders/", "/checkout/return/"].includes(path)) {
            if (!config.ordersEnabled) {
              html(503, shell("Orders are unavailable", "Order history is currently unavailable. Contact the shop for help with an existing order.", '<a class="button" href="/contact/#orders">Get shopping help</a> <a class="text-link" href="/shop/">Browse products</a>', options()), "Your orders");
              return true;
            }
            html(
              200,
              ordersPage({
                orders: await orders.history(session),
                returning: path === "/checkout/return/",
                ...options(),
              }),
            );
          } else
            html(
              200,
              accountPage({
                view,
                addresses:
                  view === "addresses" ? await accounts.addresses(session) : [],
                wishlist:
                  view === "wishlist" ? await accounts.wishlist(session) : [],
                ...options(),
              }),
            );
        }
      }
    } catch (error) {
      if (response.headersSent) return true;
      const known = error instanceof CommerceError;
      const status = known ? error.status : 500;
      const message = known
        ? error.message
        : "The shop could not complete this request. Please try again later.";
      if (status === 401 && sid && !catalog) {
        await sessions.delete(sid);
        response.setHeader(
          "Set-Cookie",
          sessionCookie(null, config.production),
        );
      }
      if (wantsJSON)
        json(status, {
          error: { code: known ? error.code : "internal_error", message },
        });
      else if (catalog && session && shopperSubmission)
        html(status, profilePage({
          session, durable: !!sessions.persistent, authProvider: firebaseAuth?.provider,
          authConfigured: firebaseAuth?.configured,
          authView: path.endsWith("/shopper-register") ? "register" : "sign-in",
          next: safeReturn(shopperSubmission.next),
          notice: message, values: { email: shopperSubmission.email, name: shopperSubmission.name },
          serviceNotice: false, accountNavigation: false,
        }), path.endsWith("/shopper-register") ? "Create your account" : "Sign in");
      else if (status === 401 && request.method === "GET")
        redirect(
          `/account/sign-in/?next=${encodeURIComponent(safeReturn(path))}`,
        );
      else if (checkoutSubmission && session?.user && status !== 401) {
        try {
          html(status, checkoutPage({
            ...config, session, cart: await carts.get(session), values: checkoutSubmission,
            notice: message, active: "checkout",
          }), "Checkout");
        } catch {
          html(status, shell("Checkout could not be confirmed", message,
            '<a class="button" href="/account/orders/">Check your orders</a> <a class="text-link" href="/checkout/">Review checkout</a>',
            { session, accountsEnabled: config.accountsEnabled }), "Checkout");
        }
      } else
        html(
          status,
          shell(
            status === 404
              ? "Product or page unavailable"
              : "The shop needs a moment",
            message,
            `<a class="button" href="${e(safeReturn(path, "/shop/"))}">Return to this page</a> <a class="text-link" href="/shop/">Browse all products</a>`,
            { accountsEnabled: config.accountsEnabled, active, serviceNotice: !catalog },
          ),
        );
    }
    return true;
  };
}
