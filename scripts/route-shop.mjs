import { shell } from "../src/templates/commerce-ui.mjs";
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
import { createSessionStore, sessionCookie, requireCSRF } from "./session.mjs";
import { assertAllowed, rules } from "./limits.mjs";
import { accountService } from "./account.mjs";
import { cartService } from "./cart.mjs";
import { orderService } from "./orders.mjs";
import { reviewService } from "./reviews.mjs";
import { actionFields, readBody, safeReturn } from "./shop-forms.mjs";

// The previous Route integration, kept for explicitly injected clients and its
// regression tests only. shop.mjs loads this module only when it is given a
// Route client and no catalog, so the running shop never loads Route code.
// `req` is one request's state, shared with shop.mjs's error handling.
export async function createRouteShop({ client, config, sessions, locks, countHere }) {
  sessions ||= await createSessionStore({
    file: process.env.COMMERCE_SESSION_FILE,
    secret: process.env.COMMERCE_SESSION_SECRET,
  });
  const accounts = accountService(client),
    carts = cartService(client),
    reviews = reviewService(client);
  const cache = new Map();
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
  async function handle(req) {
    const { request, response, url, path, api, active, address, origin, origins, wantsJSON, html, json, redirect } = req;
    req.session = req.sid && (await sessions.get(req.sid));
    const options = () => ({
      active,
      session: req.session,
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
      if (!req.session?.user || !req.session.token)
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
      requireCSRF(request, req.session, body, origins);
      if (action === "checkout") req.checkoutSubmission = body;
      if (locks.has(req.sid))
        throw new CommerceError(
          "Another change is in progress. Wait for it to finish, then reload.",
          409,
          "busy",
        );
      locks.set(req.sid, true);
      const lockedSid = req.sid;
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
          ({ sid: req.sid, session: req.session } = await sessions.create(req.sid, credentials));
          response.setHeader(
            "Set-Cookie",
            sessionCookie(req.sid, config.production),
          );
          destination = safeReturn(body.next);
        } else if (action === "logout" || action === "change-password") {
          if (action === "change-password")
            await accounts.password(body, req.session);
          await sessions.delete(req.sid);
          req.session = null;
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
          await accounts.recover(action, body, req.session);
          destination = {
            "forgot-password": "/account/verify-reset/",
            "verify-reset": "/account/reset-password/",
            "reset-password": "/account/sign-in/",
          }[action];
        } else if (action === "profile")
          await accounts.profile(body, req.session);
        else if (action.startsWith("wishlist-"))
          await accounts.saveProduct(
            body.productId,
            action === "wishlist-remove",
            req.session,
          );
        else if (action === "address-add")
          await accounts.addAddress(body, req.session);
        else if (action === "address-remove")
          await accounts.removeAddress(body.addressId, req.session);
        else if (action.startsWith("cart-"))
          await carts.mutate(action, body, req.session);
        else if (action.startsWith("review-"))
          await reviews.mutate(action, body, req.session);
        else if (action.startsWith("order-") || action === "checkout") {
          let checkoutAction = action;
          if (action === "checkout") {
            if (!["cash", "online"].includes(body.paymentMethod))
              throw new CommerceError("Choose a payment method.");
            if (typeof body.cartVersion !== "string" || !/^[a-f\d]{64}$/.test(body.cartVersion))
              throw new CommerceError("Reload checkout to review your current cart.", 409, "cart_changed");
            checkoutAction = body.paymentMethod === "cash" ? "order-cash" : "order-online";
          }
          Object.defineProperty(req.session, "persist", {
            value: () => sessions.set(req.sid, req.session),
            configurable: true,
          });
          const result = await orders.checkout(checkoutAction, body, req.session);
          destination = result.redirect || "/account/orders/";
        }
        if (req.session) await sessions.set(req.sid, req.session);
        if (wantsJSON) json(200, { redirect: destination });
        else redirect(destination);
      } finally {
        locks.delete(lockedSid);
        if (req.session) await sessions.set(req.sid, req.session);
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
          if (!req.session) {
            ({ sid: req.sid, session: req.session } = await sessions.create(req.sid));
            response.setHeader(
              "Set-Cookie",
              sessionCookie(req.sid, config.production),
            );
          }
          json(200, {
            user: req.session.user || null,
            csrf: req.session.csrf,
            accountsEnabled: config.accountsEnabled,
          });
        } else {
          loggedIn();
          json(
            200,
            endpoint === "wishlist"
              ? await accounts.wishlist(req.session)
              : endpoint === "addresses"
                ? await accounts.addresses(req.session)
                : endpoint === "cart"
                  ? await carts.get(req.session)
                  : await orders.history(req.session),
          );
          await sessions.set(req.sid, req.session);
        }
      } else throw new CommerceError("Shop endpoint not found.", 404);
      return true;
    }
    if (!req.session) {
      ({ sid: req.sid, session: req.session } = await sessions.create(req.sid));
      response.setHeader("Set-Cookie", sessionCookie(req.sid, config.production));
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
          (!req.session.recovery ||
            req.session.recovery.expires < Date.now() ||
            (view === "reset-password" && !req.session.recovery.verified))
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
            cartPage({ cart: await carts.get(req.session), ...options() }),
          );
          await sessions.set(req.sid, req.session);
        } else if (path === "/checkout/") {
          const currentCart = await carts.get(req.session);
          let addresses = [], addressesUnavailable = false;
          if (config.ordersEnabled && config.currency && (config.cashEnabled || config.onlineEnabled)) {
            try { addresses = await accounts.addresses(req.session); }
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
          await sessions.set(req.sid, req.session);
        } else if (["/account/orders/", "/checkout/return/"].includes(path)) {
          if (!config.ordersEnabled) {
            html(503, shell("Orders are unavailable", "Order history is currently unavailable. Contact the shop for help with an existing order.", '<a class="button" href="/contact/#orders">Get shopping help</a> <a class="text-link" href="/shop/">Browse products</a>', options()), "Your orders");
            return true;
          }
          html(
            200,
            ordersPage({
              orders: await orders.history(req.session),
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
                view === "addresses" ? await accounts.addresses(req.session) : [],
              wishlist:
                view === "wishlist" ? await accounts.wishlist(req.session) : [],
              ...options(),
            }),
          );
      }
    }
  }
  // A refused request: without a valid sign-in, the stored session ends.
  async function refused(req, status) {
    if (status !== 401 || !req.sid) return;
    await sessions.delete(req.sid);
    req.response.setHeader(
      "Set-Cookie",
      sessionCookie(null, config.production),
    );
  }
  // A refused checkout shows its form again with the message. False when it is not one.
  async function checkoutRefused(req, status, message) {
    if (!req.checkoutSubmission || !req.session?.user || status === 401) return false;
    try {
      req.html(status, checkoutPage({
        ...config, session: req.session, cart: await carts.get(req.session), values: req.checkoutSubmission,
        notice: message, active: "checkout",
      }), "Checkout");
    } catch {
      req.html(status, shell("Checkout could not be confirmed", message,
        '<a class="button" href="/account/orders/">Check your orders</a> <a class="text-link" href="/checkout/">Review checkout</a>',
        { session: req.session, accountsEnabled: config.accountsEnabled }), "Checkout");
    }
    return true;
  }
  return { sessions, handle, refused, checkoutRefused };
}
