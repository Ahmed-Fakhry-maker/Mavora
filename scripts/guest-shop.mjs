import { createHash, randomUUID } from "node:crypto";
import { CommerceError, integer } from "./commerce-models.mjs";
import { sellingPrice } from "./reactbd.mjs";
import { storefront } from "../src/templates/storefront.mjs";
import { shopListing, shopProduct } from "../src/templates/shop.mjs";
import { guestPage } from "../src/templates/guest.mjs";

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
      else state.lines.push({ productId, size, count });
      break;
    }
    case "cart-remove":
      state.lines = state.lines.filter((l) => l !== line);
      break;
    case "cart-clear":
      state.lines = [];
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
}) {
  const state = (session.reactbd ??= { lines: [], saved: [], orders: [] });
  const count = () => state.lines.reduce((sum, l) => sum + l.count, 0);
  const options = {
    session,
    currency,
    demo: true,
    returnTo: path + url.search,
    keywordSearchEnabled: true,
    serviceNotice: false,
    accountNavigation: false,
  };
  const saved = () =>
    state.saved.map((id) => catalog.index.get(id)).filter(Boolean);
  const api = path.slice("/api/commerce/".length);
  function render() {
    if (path.startsWith("/api/commerce/")) {
      switch (api) {
        case "products":
          return json(200, catalog.listing(url.searchParams));
        case "categories":
        case "brands":
          return json(200, { items: catalog[api] });
        case "session":
          return json(200, {
            csrf: session.csrf,
            user: null,
            accountsEnabled: false,
            demo: true,
            cartCount: count(),
          });
        case "wishlist":
          return json(200, saved());
        case "cart":
          return json(200, cartFor(catalog, state, currency));
        case "orders":
          return json(200, state.orders);
        default:
          if (api.startsWith("products/"))
            return json(200, catalog.get(api.slice(9)));
          throw new CommerceError("Shop endpoint not found.", 404);
      }
    }
    const { categories, brands } = catalog;
    if (path === "/") {
      const products = catalog.listing(new URLSearchParams("limit=6"));
      return html(
        200,
        storefront({ ...options, categories, products }),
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
      return html(
        200,
        shopProduct({ ...options, product, related }),
        product.title,
        product.images[0],
      );
    }
    if (path === "/account/" || path === "/checkout/return/")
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
  };
}
