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
import { emptyShopping, profileEnded } from "./shoppers.mjs";
import { createMemoryStore } from "./memory-store.mjs";
import { openStore } from "./store.mjs";
import { createFirebaseAuth, emailAddress } from "./firebase-auth.mjs";
import { emailPage } from "../src/templates/auth.mjs";
import { legacyHeaders, secure, securityHeaders } from "./headers.mjs";
import { createSessionCheck } from "./session-check.mjs";
import { endGoogleCookie, googleAnswer, googleCookie, googlePath, readGoogleCookie } from "./google-sign-in.mjs";
import { assertAllowed, clientAddress, createLocalLimiter, rules, spend } from "./limits.mjs";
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
import { currentRequestId, errorFields, log, noteError, traced } from "./log.mjs";
import { health } from "./health.mjs";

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
  "shopper-google": ["next"],
  "shopper-logout": [],
  "shopper-logout-all": [],
  "shopper-delete": ["password"],
  "shopper-delete-google": [],
  "email-verify": ["oobCode"],
  "password-forgot": ["email"],
  "password-reset": ["oobCode", "password", "rePassword"],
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
// The form to show again, with its message, when one of these is refused.
const accountForms = {
  "shopper-register": "register", "shopper-login": "sign-in", "shopper-delete": "sign-in",
  "shopper-google": "sign-in", "shopper-delete-google": "sign-in",
  "email-verify": "confirm", "password-forgot": "forgot", "password-reset": "reset",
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
  catalog,
  config = client ? commerceConfig() : commerceConfig({
    NODE_ENV:process.env.NODE_ENV, APP_ORIGIN:process.env.APP_ORIGIN,
    COMMERCE_ENABLED:process.env.COMMERCE_ENABLED,
    COMMERCE_SESSION_FILE:process.env.COMMERCE_SESSION_FILE,
    CATALOG_CURRENCY: process.env.CATALOG_CURRENCY || "USD"
  }),
  // The active shop uses `store`; the legacy integration keeps its own sessions.
  sessions,
  firebaseAuth = createFirebaseAuth(),
  store,
  // Registers work that continues after the response, such as a catalog refresh.
  background,
} = {}) {
  if (catalog || !client) {
    store ||= sessions
      ? createMemoryStore({ sessions, auth: firebaseAuth })
      : await openStore({ auth: firebaseAuth });
    if (!catalog) {
      catalog = createCatalog({ cache: store.catalog, background });
      await catalog.warm();
    }
  } else sessions ||= await createSessionStore({
    file: process.env.COMMERCE_SESSION_FILE,
    secret: process.env.COMMERCE_SESSION_SECRET,
  });
  const accounts = client && accountService(client),
    carts = client && cartService(client),
    reviews = client && reviewService(client);
  // Every use of a stored session goes through this, so a disabled account is noticed.
  const openSession = catalog && createSessionCheck({ store, auth: firebaseAuth });
  // The password was right, but nobody has shown that they own the address yet.
  async function refuseUnconfirmed(email, idToken, continueUrl) {
    const refuse = (message, status = 403) => new CommerceError(`Confirm your email address before signing in. ${message}`, status, "email_unverified");
    const { allowed } = await store.consume(`verifyAccount:${email}`, rules.verifyAccount);
    if (!allowed) throw refuse("Use the link we already sent you, or try again in an hour to get another.");
    try { await firebaseAuth.sendVerification(idToken, continueUrl); }
    catch { throw refuse("The message with the link could not be sent right now. Try again in a few minutes.", 503); }
    throw refuse("We sent a new link to your inbox. Check your spam folder too.");
  }
  const locks = new Map(),
    countHere = createLocalLimiter(),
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
  // Only the legacy integration still counts its changes per server.
  const rateLimit = (address) => assertAllowed(countHere(`change:${address}`, rules.legacyChange));
  async function handleRequest(request, response) {
    secure(response, catalog ? securityHeaders : legacyHeaders);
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
    const address = clientAddress(request, config.proxy);
    if (catalog && path === "/api/health")
      return health({ request, response, store, catalog, visit: countHere(`request:${address}`, rules.request) });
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
      const visit = countHere(`request:${address}`, rules.request);
      if (!visit.allowed) {
        response.writeHead(429, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", "Retry-After": visit.retryAfter });
        response.end("Too many requests. Wait a minute before trying again.");
        return true;
      }
      const sessionId = cookieId(request);
      // The cart count is optional here, so an outage must not break the page.
      const current = !sessionId ? null : catalog
        ? await openSession(sessionId).catch(() => null)
        : await sessions.get(sessionId);
      const user = catalog ? current?.shopper : current?.user;
      if (user || catalog) {
        response.writeHead(200, {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "no-store",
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
      assertAllowed(countHere(`request:${address}`, rules.request));
      if(catalog){
        const reading = ["GET", "HEAD"].includes(request.method);
        if (!reading && (!api || request.method !== "POST"))
          throw new CommerceError("Unsupported shop method.", 405);
        const endpoint = api && path.slice("/api/commerce/".length);
        const publicData = api && /^(products(\/.*)?|suggestions|categories|brands)$/.test(endpoint);
        const browsing = publicData || (!api && (["/", "/shop/", "/shop/finder/"].includes(path) || path.startsWith("/shop/products/")));
        let storageDown = false;
        try {
          session = sid && !(reading && publicData) ? await openSession(sid) : null;
          // Only pages with forms and the session endpoint need a stored session.
          if (!session && request.method === "GET" && (!api || endpoint === "session")) {
            ({ sid, session } = await store.createGuest(sid));
            response.setHeader("Set-Cookie", sessionCookie(sid, config.production));
          }
        } catch (error) {
          // Products stay available without storage; personal pages and changes do not.
          if (!reading || !browsing || !["storage_unavailable", "busy", "auth_unavailable"].includes(error.code)) throw error;
          storageDown = true;
        }
        // Other anonymous reads use an empty session that is never saved.
        if (!session && reading) session = { csrf: store.csrf(sid) };
        // Browsing history is optional: it must never revive a session or break a page.
        const recordView = async (productId) => {
          if (request.method !== "GET" || storageDown) return;
          try {
            await store.change(sid, ({ reactbd }) => {
              reactbd.recent = [productId, ...(reactbd.recent || []).filter((id) => id !== productId)].slice(0, 10);
            });
          } catch (error) {
            if (!(error instanceof CommerceError))
              log("error", "Browsing history was not saved.", { error: errorFields(error) });
          }
        };
        const context = {
          catalog: catalog.read(), currency: config.currency || "USD", path, url, html, json, redirect,
          reviews: async (productId) => {
            if (storageDown) return null;
            try { return await store.reviews(productId); }
            catch (error) {
              if (error.code === "storage_unavailable") return null;
              throw error;
            }
          },
          notice: storageDown ? "Carts and accounts are temporarily unavailable. You can still browse products." : undefined,
          durable: store.persistent, authProvider: firebaseAuth?.provider, authConfigured: firebaseAuth?.configured, googleEnabled: !!firebaseAuth?.google,
          next: safeReturn(url.searchParams.get("next")), recordView,
        };
        const removeAccount = async (user) => {
          // Delete shopping first: if Firebase then fails, the shopper can sign in and
          // repeat it, while the other order could leave data nobody can reach.
          ({ sid, session } = await store.deleteShopper(sid, user.uid));
          response.appendHeader("Set-Cookie", sessionCookie(sid, config.production));
          try { await user.remove(); } catch (error) {
            log("error", "A Firebase account was not deleted.", { error: errorFields(error) });
            throw new CommerceError("Your shopping data, reviews and votes were deleted, but deleting the sign-in account was not confirmed. Sign in and delete it again to finish.", 503, "unknown_outcome");
          }
          return "/account/?deleted=1";
        };
        // Google sends the shopper back here after "Continue with Google".
        if (firebaseAuth?.google && path === googlePath && request.method === "GET") {
          const started = readGoogleCookie(request), next = safeReturn(started?.next);
          response.appendHeader("Set-Cookie", endGoogleCookie(config.production));
          shopperSubmission = { next }; // Problems are shown on the sign-in page.
          if (session.shopper && !started?.remove) {
            redirect(next);
            return true;
          }
          const host = origins.find((value) => new URL(value).host === request.headers.host) || origin;
          const answer = googleAnswer(started, url, host);
          await spend(store, [["googleAddress", address]]);
          if (started.remove) {
            if (!session.shopper) throw profileEnded();
            const user = await firebaseAuth.confirm(answer, "shopper-google");
            let destination;
            try { destination = await removeAccount(user); } catch (error) {
              // Choosing another Google account must not leave a new, empty one behind.
              if (error.code === "credentials" && user.isNew) await user.remove().catch(() => {});
              throw error;
            }
            redirect(destination);
            return true;
          }
          const verified = await store.verify("shopper-google", answer);
          if (!verified.emailVerified) throw new CommerceError("Google has not confirmed this email address. Confirm it with Google, then try again.", 403, "email_unverified");
          ({ sid, session } = await store.signIn(sid, verified));
          response.appendHeader("Set-Cookie", sessionCookie(sid, config.production));
          redirect(next);
          return true;
        }
        if (reading) {
          await guestShop({ ...context, session }).render();
          return true;
        }
        const action = endpoint;
        if (!Object.hasOwn(actionFields, action)) throw new CommerceError("Shop endpoint not found.", 404);
        const body = await readBody(request, action);
        requireCSRF(request, session, body, origins);
        const signingIn = ["shopper-register", "shopper-login"].includes(action);
        if (Object.hasOwn(accountForms, action)) shopperSubmission = body;
        const google = ["shopper-google", "shopper-delete-google"].includes(action);
        if (google && !firebaseAuth?.google) throw new CommerceError("Google sign-in is not available on this server.", 503, "feature_disabled");
        if (/^(password|email)-/.test(action) && !firebaseAuth?.configured)
          throw new CommerceError("Sign-in is not configured yet. Please try again later.", 503, "auth_not_configured");
        const resetEmail = action === "password-forgot" && emailAddress(body.email);
        if (locks.has(sid)) throw new CommerceError("Another change is in progress.", 409, "busy");
        locks.set(sid, true);
        const lockedSid = sid;
        try {
          if ((signingIn || action === "shopper-google") && session.shopper) throw new CommerceError("Sign out before switching profiles.");
          // Deleting an account checks its password, so it counts as a sign-in attempt.
          const account = signingIn ? body.email : action === "shopper-delete" && session.shopper?.email;
          await spend(store, action === "shopper-register" ? [["registerAddress", address]]
            : google ? [["googleAddress", address]]
            : resetEmail ? [["emailAddress", address], ["resetAccount", resetEmail.toLowerCase()]]
            : ["password-reset", "email-verify"].includes(action) ? [["resetAddress", address]]
            : account ? [["signInAddress", address], ["signInAccount", String(account).trim().toLowerCase().slice(0, 254)]]
            : [["change", sid]]);
          // The identity provider can be slow, so contact it before any lock or transaction.
          const verified = signingIn && await store.verify(action, body);
          let destination;
          if (signingIn && firebaseAuth?.sendVerification && !verified.emailVerified) {
            const confirmed = `${origin}/account/?verified=1`;
            if (action === "shopper-login") await refuseUnconfirmed(String(body.email).trim().toLowerCase(), verified.idToken, confirmed);
            // Registration succeeded, whatever happens to this message: signing in sends another.
            const sent = await firebaseAuth.sendVerification(verified.idToken, confirmed).then(() => true, () => false);
            const next = safeReturn(body.next);
            destination = `/account/sign-in/?emailed=${sent ? 1 : 0}${next === "/account/" ? "" : `&next=${encodeURIComponent(next)}`}`;
          } else if (signingIn) {
            ({ sid, session } = await store.signIn(sid, verified));
            destination = safeReturn(body.next);
          } else if (google) {
            const remove = action === "shopper-delete-google";
            if (remove && !session.shopper) throw profileEnded();
            // Return to the address this browser uses; its Origin was checked above.
            const { location, ...started } = await firebaseAuth.startGoogle(request.headers.origin + googlePath, remove && session.shopper.email);
            response.appendHeader("Set-Cookie", googleCookie({ ...started, remove, next: safeReturn(body.next) }, config.production));
            destination = location;
          } else if (action === "email-verify") {
            await firebaseAuth.confirmEmail(body.oobCode);
            destination = "/account/?verified=1";
          } else if (resetEmail) {
            // Reply first: waiting would reveal by its duration whether the account exists.
            const sending = firebaseAuth.sendReset(resetEmail, `${origin}/account/?reset=1`);
            background?.(sending);
            destination = "/account/forgot-password/?sent=1";
          } else if (action === "password-reset") {
            const email = await firebaseAuth.resetPassword(body);
            // Without this, Firebase's answer would still end them at their next check.
            await store.endAccount(email).catch((error) => log("error", "Sessions were not ended after a password reset.", { error: errorFields(error) }));
            session = await store.open(sid);
            if (!session) ({ sid, session } = await store.createGuest(sid));
            destination = "/account/?reset=1";
          } else if (action === "shopper-logout") {
            ({ sid, session } = await store.signOut(sid));
            destination = "/account/";
          } else if (action === "shopper-logout-all") {
            ({ sid, session } = await store.signOutEverywhere(sid));
            destination = "/account/?signedout=1";
          } else if (action === "shopper-delete") {
            if (!session.shopper) throw profileEnded();
            if (!firebaseAuth?.confirm) throw new CommerceError("Account deletion is not available on this server.", 503);
            const user = await firebaseAuth.confirm({ email: session.shopper.email, password: body.password });
            destination = await removeAccount(user);
          } else if (action.startsWith("shopper-review")) {
            session = await store.review(sid, action, body, context.catalog);
            destination = `/shop/products/${body.productId}/`;
          } else {
            // This edit may run twice after a database deadlock, always on fresh state.
            ({ session, result: destination } = await store.change(sid, (latest) =>
              guestShop({ ...context, session: latest }).change(action, body)));
          }
          if (sid !== lockedSid) response.setHeader("Set-Cookie", sessionCookie(sid, config.production));
          session.reactbd ??= emptyShopping();
          const shop = guestShop({ ...context, session: structuredClone(session) });
          destination ||= safeReturn(body._return, action.startsWith("wishlist-") ? "/wishlist/" : action.startsWith("compare-") ? "/shop/compare/" : action === "recent-clear" ? "/shop/recent/" : "/cart/");
          if (wantsJSON) json(200, { redirect: destination, cartCount: shop.count(), compared: session.reactbd.compared || [], ...(["cart-quantity", "cart-remove", "cart-restore", "cart-clear"].includes(action) ? { cart: shop.cart(), cartHTML: shop.cartHTML() } : {}) });
          else redirect(destination);
        } finally { locks.delete(lockedSid); }
        return true;
      }
      session = sid && (await sessions.get(sid));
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
        rateLimit(address);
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
      if (error.retryAfter) response.setHeader("Retry-After", error.retryAfter);
      const text = known
        ? error.message
        : "The shop could not complete this request. Please try again later.";
      // A reference the shopper can quote; it finds this request in the logs.
      const reference = status >= 500 ? currentRequestId() : null;
      if (reference) noteError(error);
      const message = reference && !wantsJSON ? `${text} Reference: ${reference}` : text;
      if (status === 401 && sid && !catalog) {
        await sessions.delete(sid);
        response.setHeader(
          "Set-Cookie",
          sessionCookie(null, config.production),
        );
      }
      if (wantsJSON)
        json(status, {
          error: { code: known ? error.code : "internal_error", message, ...(reference ? { requestId: reference } : {}) },
        });
      else if (catalog && session && /\/(password-|email-verify)/.test(path) && shopperSubmission) {
        const form = accountForms[path.slice("/api/commerce/".length)];
        const authView = known && error.code === "link_expired" ? "link" : form;
        const { title, content } = emailPage({ session, authView, confirming: form === "confirm", notice: authView === "link" ? "" : message, values: { email: shopperSubmission.email, oobCode: shopperSubmission.oobCode } });
        html(status, content, title);
      } else if (catalog && session && shopperSubmission)
        html(status, profilePage({
          session, durable: store.persistent, authProvider: firebaseAuth?.provider,
          authConfigured: firebaseAuth?.configured, googleEnabled: !!firebaseAuth?.google,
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
  }
  // Every request gets an ID, sent back as X-Request-Id and kept in its log lines.
  return function handleCommerce(request, response) {
    return traced(request, response, config.proxy, () => handleRequest(request, response));
  };
}
