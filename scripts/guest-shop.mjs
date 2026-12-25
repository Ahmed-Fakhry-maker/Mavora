import { createHash, randomUUID } from "node:crypto";
import { CommerceError, cartFull, cartLineLimit, integer } from "./commerce-models.mjs";
import { sellingPrice } from "./reactbd.mjs";
import { homePage, windowData } from "../src/templates/window.mjs";
import { shopListing, shopProduct } from "../src/templates/shop.mjs";
import { guestPage } from "../src/templates/guest.mjs";
import { emailPage } from "../src/templates/auth.mjs";
import { comparePage, finderPage, profilePage, recentSection } from "../src/templates/discovery.mjs";

const conflict = () => {
  throw new CommerceError(
    "Your cart has changed. Review it before continuing.",
    409,
    "cart_changed",
  );
};
function checkStock(product, count) {
  if (product.quantity != null && count > product.quantity)
    throw new CommerceError(
      "There aren’t enough items in stock for that quantity.",
      409,
      "stock_limit",
    );
}
function cartFor(catalog, state, currency) {
  const items = state.lines.map((line) => {
    const p = catalog.index.get(line.productId);
    const requested = state.lines.reduce(
      (sum, l) => sum + (l.productId === line.productId ? l.count : 0),
      0,
    );
    const available =
      !!p &&
      (p.quantity == null || p.quantity >= requested) &&
      (p.sizes.length ? p.sizes.includes(line.size) : !line.size);
    return {
      ...line,
      available: !!available,
      title: p?.title || "Unavailable item",
      image: p?.images[0] || "/images/shop-unavailable.svg",
      price: p ? sellingPrice(p) : 0,
    };
  });
  const total =
    items.reduce((sum, l) => sum + Math.round(l.price * 100) * l.count, 0) /
    100;
  const version = createHash("sha256")
    .update(JSON.stringify([currency, items]))
    .digest("hex");
  return { items, total, version };
}
function change(action, body, state, catalog, currency) {
  const { productId, size = "" } = body;
  const line = state.lines.find(
    (l) => l.productId === productId && l.size === size,
  );
  switch (action) {
    case "wishlist-add":
      catalog.get(productId);
      if (state.saved.length >= 100 && !state.saved.includes(productId))
        throw new CommerceError("Your wishlist holds up to 100 products.");
      if (!state.saved.includes(productId)) state.saved.push(productId);
      break;
    case "wishlist-remove":
      state.saved = state.saved.filter((id) => id !== productId);
      break;
    case "cart-quantity":
    case "cart-add": {
      const p = catalog.get(productId);
      if (p.sizes.length ? !p.sizes.includes(size) : size !== "")
        throw new CommerceError("Choose an available size.");
      if (!line && action === "cart-quantity") conflict();
      const count = integer(
        action === "cart-add" ? (line?.count ?? 0) + 1 : body.count,
        "quantity",
        1,
        99,
      );
      checkStock(
        p,
        count +
          state.lines.reduce(
            (n, l) =>
              n + (l !== line && l.productId === productId ? l.count : 0),
            0,
          ),
      );
      if (line) line.count = count;
      else if (state.lines.length >= cartLineLimit) throw cartFull();
      else state.lines.push({ productId, size, count });
      break;
    }
    case "cart-remove":
      if (!line) conflict();
      state.undo = { id: randomUUID(), line: { ...line }, expires: Date.now() + 60000 };
      state.lines = state.lines.filter((l) => l !== line);
      break;
    case "cart-restore": {
      if (!state.undo || state.undo.expires < Date.now())
        throw new CommerceError("The undo period has ended.");
      if (typeof body.undoToken !== "string" || !state.undo.id || body.undoToken !== state.undo.id) conflict();
      const restored = state.undo.line;
      const p = catalog.get(restored.productId);
      if (p.sizes.length ? !p.sizes.includes(restored.size) : restored.size !== "") conflict();
      if (state.lines.some(l => l.productId === restored.productId && l.size === restored.size)) conflict();
      if (state.lines.length >= cartLineLimit) throw cartFull();
      checkStock(p, restored.count + state.lines.reduce((n, l) => n + (l.productId === p.id ? l.count : 0), 0));
      state.lines.push(restored);
      delete state.undo;
      break;
    }
    case "compare-add":
      catalog.get(productId);
      if (!state.compared.includes(productId)) {
        if (state.compared.length >= 3) throw new CommerceError("Compare up to three products. Remove one to add another.");
        state.compared.push(productId);
      }
      break;
    case "compare-remove":
      state.compared = state.compared.filter(id => id !== productId);
      break;
    case "recent-clear":
      state.recent = [];
      break;
    case "cart-clear":
      state.lines = [];
      delete state.undo;
      break;
    case "demo-checkout": {
      const cart = cartFor(catalog, state, currency);
      if (
        !cart.items.length ||
        cart.version !== body.cartVersion ||
        cart.items.some((l) => !l.available)
      )
        conflict();
      for (const { productId } of cart.items)
        checkStock(
          catalog.get(productId),
          cart.items.reduce(
            (n, l) => n + (l.productId === productId ? l.count : 0),
            0,
          ),
        );
      state.orders.unshift({
        id: randomUUID(),
        createdAt: new Date().toISOString(),
        currency,
        items: cart.items,
        total: cart.total,
      });
      state.orders = state.orders.slice(0, 10);
      state.lines = [];
      delete state.undo;
      return "/account/orders/";
    }
    default:
      throw new CommerceError(
        "This service is not available for the demo store.",
        404,
      );
  }
}

export function guestShop({
  catalog,
  session,
  currency,
  path,
  url,
  html,
  json,
  redirect,
  reviews = async () => [],
  notice,
  durable = false,
  authProvider,
  authConfigured,
  googleEnabled = false,
  next,
  recordView = async () => {},
  // For moderators, how many reported reviews wait for a decision; otherwise null.
  waitingReviews = async () => null,
}) {
  const state = (session.reactbd ??= { lines: [], saved: [], orders: [] });
  state.compared ??= [];
  state.recent ??= [];
  const count = () => state.lines.reduce((sum, l) => sum + l.count, 0);
  const options = {
    session,
    currency,
    demo: true,
    returnTo: path + url.search,
    keywordSearchEnabled: true,
    serviceNotice: false,
    accountNavigation: false,
    notice,
    durable,
    authProvider,
    authConfigured,
    googleEnabled,
    next,
    authView: path === "/account/register/" ? "register" : "sign-in",
  };
  const saved = () =>
    state.saved.map((id) => catalog.index.get(id)).filter(Boolean);
  const api = path.slice("/api/commerce/".length);
  const resolve = ids => ids.map(id => catalog.index.get(id)).filter(Boolean);
  async function render() {
    if (path.startsWith("/api/commerce/")) {
      switch (api) {
        case "products":
          return json(200, catalog.listing(url.searchParams));
        case "suggestions":
          if ([...url.searchParams.keys()].some(k => k !== "keyword") || url.searchParams.getAll("keyword").length > 1)
            throw new CommerceError("Unsupported search parameter.");
          if ((url.searchParams.get("keyword") || "").length > 100) throw new CommerceError("Search is too long.");
          return json(200, catalog.suggestions(url.searchParams.get("keyword")));
        case "categories":
        case "brands":
          return json(200, { items: catalog[api] });
        case "session":
          return json(200, {
            csrf: session.csrf,
            user: session.shopper || null,
            accountsEnabled: authProvider === "firebase" ? authConfigured : true,
            authProvider: authProvider || "local",
            demo: true,
            cartCount: count(),
          });
        case "wishlist":
          return json(200, saved());
        case "cart":
          return json(200, cartFor(catalog, state, currency));
        case "orders":
          return json(200, state.orders);
        case "compare":
          return json(200, resolve(state.compared));
        case "recent":
          return json(200, resolve(state.recent));
        default:
          if (api.startsWith("products/"))
            return json(200, catalog.get(api.slice(9)));
          throw new CommerceError("Shop endpoint not found.", 404);
      }
    }
    const { categories, brands } = catalog;
    if (path === "/") {
      const products = catalog.listing(new URLSearchParams("limit=8"));
      return html(
        200,
        (notice ? `<div class="wrap"><p class="shop-notice" role="status">${notice}</p></div>` : "") + homePage({ ...options, categories, products, window: windowData(catalog) }) + recentSection(resolve(state.recent).slice(0, 4), options),
        "Fashion, electronics and home",
        products.items[0]?.images[0],
      );
    }
    if (path === "/shop/") {
      const query = url.searchParams;
      const products = catalog.listing(query);
      return html(
        200,
        shopListing({ ...options, products, query, categories, brands }),
        categories.find((c) => c.id === query.get("category"))?.name ||
          "Shop all products",
      );
    }
    if (path === "/shop/compare/")
      return html(200, comparePage(resolve(state.compared), options), "Compare products");
    if (path === "/shop/finder/")
      return html(200, finderPage(catalog, url.searchParams, options), "Find your product");
    if (path === "/shop/recent/")
      return html(200, recentSection(resolve(state.recent), options, true), "Recently viewed");
    if (path.startsWith("/shop/products/")) {
      const product = catalog.get(
        path.match(/^\/shop\/products\/([^/]+)\/$/)?.[1],
      );
      const related = [...catalog.index.values()]
        .filter(
          (p) =>
            p.id !== product.id &&
            p.categories.at(-1) === product.categories.at(-1) &&
            !p.representative,
        )
        .sort(
          (a, b) =>
            Number(b.category.id === product.category.id) -
            Number(a.category.id === product.category.id),
        )
        .slice(0, 3);
      const previous = resolve(state.recent).filter(p => p.id !== product.id).slice(0, 3);
      await recordView(product.id);
      const reviewItems = await reviews(product.id);
      return html(
        200,
        shopProduct({ ...options, product, related, reviewItems }) + recentSection(previous, options),
        product.title,
        product.images[0],
      );
    }
    if (["/account/", "/account/sign-in/", "/account/register/"].includes(path)) {
      if (session.shopper && path !== "/account/") return redirect(next || "/account/");
      const done = !session.shopper && (
        url.searchParams.get("deleted") === "1" ? "Your account and shopping data were deleted."
        : url.searchParams.get("reset") === "1" ? "Your password was changed. Sign in with your new password."
        : url.searchParams.get("emailed") === "1" ? "We sent you a link to confirm your email address. Open it, then sign in. It can take a few minutes; check your spam folder too."
        : url.searchParams.get("emailed") === "0" ? "Your account was created, but the message to confirm your email address could not be sent. Sign in in a few minutes to get a new link."
        : url.searchParams.get("signedout") === "1" ? "You are signed out on every browser. Your cart and wishlist are kept for your next visit." : "");
      const news = done || (url.searchParams.get("verified") === "1" ? `Your email address is confirmed.${session.shopper ? "" : " Sign in to continue."}` : "");
      return html(200, profilePage({ ...options, notice: news || notice, waitingReviews: await waitingReviews() }), session.shopper ? "Your shopper profile" : path === "/account/register/" ? "Create your account" : "Sign in");
    }
    if (authProvider === "firebase" && ["/account/forgot-password/", "/account/action/"].includes(path)) {
      // Firebase sends every email link to one address, with these parameters.
      const mode = url.searchParams.get("mode"), oobCode = url.searchParams.get("oobCode") || "";
      const authView = path !== "/account/action/" ? "forgot"
        : !/^[\w-]{1,1024}$/.test(oobCode) ? "link"
        // Opening a link changes nothing, because mail scanners open them too.
        : { resetPassword: "reset", verifyEmail: "confirm" }[mode] || "link";
      const { title, content } = emailPage({ ...options, authView, sent: url.searchParams.get("sent") === "1", values: { oobCode } });
      return html(authView === "link" ? 400 : 200, content, title);
    }
    if (path === "/checkout/return/")
      return redirect("/account/orders/");
    const title = {
      "/wishlist/": "Wishlist",
      "/cart/": "Your cart",
      "/checkout/": "Review demo order",
      "/account/orders/": "Demo orders",
    }[path];
    if (!title)
      throw new CommerceError("This page is no longer available.", 404);
    html(
      200,
      guestPage({
        ...options,
        title,
        path,
        cart: cartFor(catalog, state, currency),
        saved: saved(),
        orders: state.orders,
      }),
      title,
    );
  }
  return {
    render,
    count,
    change: (action, body) => change(action, body, state, catalog, currency),
    cart: () => cartFor(catalog, state, currency),
    cartHTML: () => guestPage({ ...options, title: "Your cart", path: "/cart/", cart: cartFor(catalog, state, currency), saved: saved(), orders: state.orders }),
  };
}
