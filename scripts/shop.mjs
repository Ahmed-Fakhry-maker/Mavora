import { layout } from "../src/templates/components.mjs";
import { infoPage } from "../src/templates/pages.mjs";
import { shell, e } from "../src/templates/commerce-ui.mjs";
import { emailPage } from "../src/templates/auth.mjs";
import { profilePage } from "../src/templates/discovery.mjs";
import { CommerceError } from "./commerce-models.mjs";
import { createCatalog } from "./reactbd.mjs";
import { createMemoryStore } from "./memory-store.mjs";
import { openStore } from "./store.mjs";
import { createFirebaseAuth, emailAddress } from "./firebase-auth.mjs";
import { legacyHeaders, secure, securityHeaders } from "./headers.mjs";
import { createSessionCheck } from "./session-check.mjs";
import { assertAllowed, clientAddress, createLocalLimiter, rules, spend } from "./limits.mjs";
import { cookieId, sessionCookie, requireCSRF } from "./session.mjs";
import { resolve, sep } from "node:path";
import { currentRequestId, log, noteError, traced } from "./log.mjs";
import { health } from "./health.mjs";
import { accountForms, actionFields, readBody, safeReturn } from "./shop-forms.mjs";
import { accountActions, shopperAccounts } from "./shop-accounts.mjs";
import { shopping } from "./shop-shopping.mjs";
import { moderationPath, reviewModeration } from "./shop-moderation.mjs";

// Request handling for the shop: one request's sessions, form checks, limits,
// locks and errors. The running shop's work is in shop-accounts.mjs,
// shop-shopping.mjs and shop-moderation.mjs; the previous Route integration is in
// route-shop.mjs.
export { safeReturn };

export function commerceConfig(env = process.env) {
  const production = env.NODE_ENV === "production";
  const enabled = (name) => env[name] === "true";
  const listed = (env.REVIEW_MODERATORS || "").split(",").map((value) => value.trim().toLowerCase()).filter(Boolean);
  const moderators = listed.filter((value) => /^[^\s@]+@[^\s@]+$/.test(value));
  if (moderators.length < listed.length)
    log("warn", "REVIEW_MODERATORS has entries that are not email addresses.", { ignored: listed.length - moderators.length });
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
    // Addresses of the accounts that may moderate reviews.
    moderators,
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
export async function createCommerceHandler({
  // Only explicitly injected clients use the legacy account integration.
  client,
  catalog,
  config = client ? commerceConfig() : commerceConfig({
    NODE_ENV:process.env.NODE_ENV, APP_ORIGIN:process.env.APP_ORIGIN,
    COMMERCE_ENABLED:process.env.COMMERCE_ENABLED,
    COMMERCE_SESSION_FILE:process.env.COMMERCE_SESSION_FILE,
    CATALOG_CURRENCY: process.env.CATALOG_CURRENCY || "USD",
    REVIEW_MODERATORS: process.env.REVIEW_MODERATORS
  }),
  // The active shop uses `store`; the legacy integration keeps its own sessions.
  sessions,
  firebaseAuth = createFirebaseAuth(),
  store,
  // Registers work that continues after the response, such as a catalog refresh.
  background,
} = {}) {
  const locks = new Map(),
    countHere = createLocalLimiter();
  let legacy = null;
  if (catalog || !client) {
    store ||= sessions
      ? createMemoryStore({ sessions, auth: firebaseAuth })
      : await openStore({ auth: firebaseAuth });
    if (!catalog) {
      catalog = createCatalog({ cache: store.catalog, background });
      await catalog.warm();
    }
  } else {
    // Loaded only here, so the running shop never loads Route code.
    const { createRouteShop } = await import("./route-shop.mjs");
    legacy = await createRouteShop({ client, config, sessions, locks, countHere });
    sessions = legacy.sessions;
  }
  // Every use of a stored session goes through this, so a disabled account is noticed.
  const openSession = catalog && createSessionCheck({ store, auth: firebaseAuth });
  const accounts = catalog && shopperAccounts({ store, firebaseAuth, config, background });
  const moderation = catalog && reviewModeration({ store, catalog, config });
  const shop = catalog && shopping({ store, catalog, config, firebaseAuth, moderation });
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
        response.end(request.method === "HEAD" ? undefined : layout({ ...infoPage(infoType), user, demo: !!catalog, departments: catalog?.read().categories, cartCount:current?.reactbd?.lines.reduce((sum,l)=>sum+l.count,0)??0 }));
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
          user: catalog ? req.session?.shopper : req.session?.user,
          demo: !!catalog,
          departments: catalog?.read().categories,
          home: !!catalog && path === "/" && status === 200,
          cartCount: req.session?.reactbd?.lines.reduce((n,l)=>n+l.count,0)??0,
        }),
      );
    };
    const redirect = (value) => {
      response.writeHead(303, { Location: value });
      response.end();
    };
    const wantsJSON =
      (request.headers.accept || "").includes("application/json") ||
      (api && request.method === "GET");
    const origin =
      config.origin || `http://127.0.0.1:${request.socket.localPort}`;
    const origins = config.origin
      ? [config.origin, ...(config.alternateOrigins || [])]
      : ["127.0.0.1", "localhost", "[::1]"].map((host) => `http://${host}:${request.socket.localPort}`);
    // This request's state. The modules that do its work change its session and
    // cookie, and record what was submitted, so a refusal can show the form again.
    const req = {
      request, response, url, path, api, active, address, origin, origins, wantsJSON, html, json, redirect,
      sid: cookieId(request), session: undefined, shopperSubmission: undefined, checkoutSubmission: undefined,
    };
    try {
      if (!config.enabled)
        throw new CommerceError(
          "The shop is disabled on this server.",
          503,
          "feature_disabled",
        );
      assertAllowed(countHere(`request:${address}`, rules.request));
      if (!catalog) {
        await legacy.handle(req);
        return true;
      }
      const reading = ["GET", "HEAD"].includes(request.method);
      if (!reading && (!api || request.method !== "POST"))
        throw new CommerceError("Unsupported shop method.", 405);
      const endpoint = api && path.slice("/api/commerce/".length);
      const publicData = api && /^(products(\/.*)?|suggestions|categories|brands)$/.test(endpoint);
      const browsing = publicData || (!api && (["/", "/shop/", "/shop/finder/"].includes(path) || path.startsWith("/shop/products/")));
      let storageDown = false;
      try {
        req.session = req.sid && !(reading && publicData) ? await openSession(req.sid) : null;
        // Only pages with forms and the session endpoint need a stored session.
        if (!req.session && request.method === "GET" && (!api || endpoint === "session")) {
          ({ sid: req.sid, session: req.session } = await store.createGuest(req.sid));
          response.setHeader("Set-Cookie", sessionCookie(req.sid, config.production));
        }
      } catch (error) {
        // Products stay available without storage; personal pages and changes do not.
        if (!reading || !browsing || !["storage_unavailable", "busy", "auth_unavailable"].includes(error.code)) throw error;
        storageDown = true;
      }
      // Other anonymous reads use an empty session that is never saved.
      if (!req.session && reading) req.session = { csrf: store.csrf(req.sid) };
      const shared = shop.context(req, storageDown);
      if (accounts.isGoogleReturn(req)) return await accounts.googleReturn(req);
      if (reading) {
        if (path === moderationPath) await moderation.render(req);
        else await shop.render(req, shared);
        return true;
      }
      const action = endpoint;
      if (!Object.hasOwn(actionFields, action)) throw new CommerceError("Shop endpoint not found.", 404);
      const body = await readBody(request, action);
      requireCSRF(request, req.session, body, origins);
      const signingIn = ["shopper-register", "shopper-login"].includes(action);
      if (Object.hasOwn(accountForms, action)) req.shopperSubmission = body;
      const google = ["shopper-google", "shopper-delete-google"].includes(action);
      if (google && !firebaseAuth?.google) throw new CommerceError("Google sign-in is not available on this server.", 503, "feature_disabled");
      if (/^(password|email)-/.test(action) && !firebaseAuth?.configured)
        throw new CommerceError("Sign-in is not configured yet. Please try again later.", 503, "auth_not_configured");
      const resetEmail = action === "password-forgot" && emailAddress(body.email);
      if (locks.has(req.sid)) throw new CommerceError("Another change is in progress.", 409, "busy");
      locks.set(req.sid, true);
      const lockedSid = req.sid;
      try {
        if ((signingIn || action === "shopper-google") && req.session.shopper) throw new CommerceError("Sign out before switching profiles.");
        // Deleting an account checks its password, so it counts as a sign-in attempt.
        const account = signingIn ? body.email : action === "shopper-delete" && req.session.shopper?.email;
        await spend(store, action === "shopper-register" ? [["registerAddress", address]]
          : google ? [["googleAddress", address]]
          : resetEmail ? [["emailAddress", address], ["resetAccount", resetEmail.toLowerCase()]]
          : ["password-reset", "email-verify"].includes(action) ? [["resetAddress", address]]
          : account ? [["signInAddress", address], ["signInAccount", String(account).trim().toLowerCase().slice(0, 254)]]
          : [["change", req.sid]]);
        const destination = accountActions.has(action)
          ? await accounts.act(req, action, body, resetEmail)
          : action.startsWith("moderate-") ? await moderation.act(req, action, body)
          : await shop.change(req, shared, action, body);
        if (req.sid !== lockedSid) response.setHeader("Set-Cookie", sessionCookie(req.sid, config.production));
        shop.reply(req, shared, action, body, destination);
      } finally { locks.delete(lockedSid); }
      return true;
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
      if (legacy) await legacy.refused(req, status);
      const { session, shopperSubmission } = req;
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
      else if (!legacy || !(await legacy.checkoutRefused(req, status, message)))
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
