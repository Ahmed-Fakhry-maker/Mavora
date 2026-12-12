import { e, field, form, hidden, price, shell } from "./commerce-ui.mjs";
import { icon } from "./components.mjs";
import { categoryPath } from "./categories.mjs";

function amount(p, currency) {
  return `<p class="shop-price catalog-price"><span class="price-amount">${e(price(p.discountedPrice ?? p.price, currency))}</span>${p.discountedPrice != null ? `<del>${e(price(p.price, currency))}</del>` : ""}</p>`;
}
function save(p, session, back) {
  const saved = session.reactbd.saved.includes(p.id);
  return form(
    saved ? "wishlist-remove" : "wishlist-add",
    session.csrf,
    hidden("productId", p.id),
    saved ? "Remove from wishlist" : "Save to wishlist",
    { back, className: "catalog-save", buttonIcon: "heart" },
  );
}
function add(p, session, back, detail = false) {
  if (p.quantity === 0) return "<p>Out of stock</p>";
  if (p.sizes.length && !detail)
    return `<a class="button" href="/shop/products/${p.id}/">Choose size ${icon("arrow")}</a>`;
  const sizes = p.sizes.length
    ? `<fieldset class="catalog-sizes"><legend>Size</legend>${p.sizes.map((size) => `<label><input type="radio" required name="size" value="${e(size)}"${p.sizes.length === 1 ? " checked" : ""}><span>${e(size)}</span></label>`).join("")}</fieldset>`
    : "";
  return form(
    "cart-add",
    session.csrf,
    hidden("productId", p.id) + sizes,
    "Add to cart",
    { back, className: "shop-card-cart", buttonIcon: "bag" },
  );
}
export function guestCard(p, currency, level, session, back) {
  const href = `/shop/products/${p.id}/`;
  return `<article class="shop-card catalog-card" data-provider="reactbd">
    <a class="shop-card-image${p.lifestyle ? " lifestyle" : ""}" href="${href}" tabindex="-1" aria-hidden="true">
      <img src="${e(p.images[0])}" alt="" width="480" height="480" loading="lazy" data-shop-image>
      ${p.representative ? '<span class="catalog-flag">Category photo</span>' : p.discountedPrice != null ? `<span class="catalog-flag">−${Math.round(100 * (1 - p.discountedPrice / p.price))}%</span>` : ""}
    </a>
    <div class="product-info">
      <p class="product-brand">${e(p.brand?.name || p.category.name)}${p.rating != null ? `<span aria-label="${p.rating} out of 5">★ ${p.rating}</span>` : ""}</p>
      <h${level} class="shop-card-title"><a href="${href}" aria-label="${e(p.title)}">${e(p.title.length > 56 ? p.title.slice(0, 53).replace(/\s+\S*$/, "") + "…" : p.title)}</a></h${level}>
      ${amount(p, currency)}
      <div class="shop-card-actions">${add(p, session, back)}</div>
      ${back === "/wishlist/" ? save(p, session, back) : ""}
    </div></article>`;
}
export function guestProduct(p, currency, options) {
  const { session, related, returnTo } = options;
  const body = `<nav class="shop-breadcrumbs" aria-label="Breadcrumb"><a href="/shop/">Shop</a><span>/</span><a href="${categoryPath(p.category)}">${e(p.category.name)}</a></nav>
  <div class="shop-detail catalog-detail"><h1 class="shop-product-title">${e(p.title)}</h1>
    <div class="shop-product-media">
      <img class="shop-main-image" src="${e(p.images[0])}" alt="${e(p.representative ? p.category.name : p.title)}" width="720" height="620" fetchpriority="high" data-shop-image>
      ${p.representative ? "<p>Category photo. A photo of this item is unavailable.</p>" : ""}
    </div>
    <div class="shop-product-copy">
      <p class="product-brand">${e([p.brand?.name, p.type || p.category.name].filter(Boolean).join(" / "))}</p>
      ${amount(p, currency)}
      <p>${[p.rating != null ? `★ ${p.rating} / 5${p.ratingCount != null ? ` (${p.ratingCount} ratings)` : ""}` : "", p.quantity > 0 ? `${p.quantity} in stock` : ""].filter(Boolean).join(" · ")}</p>
      <div class="catalog-actions">${add(p, session, returnTo, true)}${save(p, session, returnTo)}</div>
      ${p.description ? `<section class="product-description-section"><h2>About this product</h2><p class="shop-description">${e(p.description)}</p></section>` : ""}
      <a class="product-continue" href="${categoryPath(p.category)}">More in ${e(p.category.name)} ${icon("arrow")}</a>
    </div>
  </div>
  ${related.length ? `<section class="catalog-related"><h2>Related products</h2><div class="shop-grid">${related.map((item) => guestCard(item, currency, 3, session, returnTo)).join("")}</div></section>` : ""}`;
  return shell(p.title, "", body, {
    ...options,
    heading: false,
    pageType: "shop-product",
  });
}
export function guestPage({
  title,
  path,
  cart,
  saved,
  orders,
  session,
  currency,
  ...options
}) {
  const browse = '<a class="button" href="/shop/">Browse products</a>';
  const summary = (items, code) =>
    items
      .map(
        (l) =>
          `<p>${e(l.title)}${l.size ? ` · ${e(l.size)}` : ""} × ${l.count} <strong>${e(price(l.price * l.count, code))}</strong></p>`,
      )
      .join("");
  const empty = (label) =>
    `<div class="shop-empty"><h2>${label}</h2>${browse}</div>`;
  const back = { back: "/cart/" };
  let body;
  if (path === "/wishlist/")
    body = saved.length
      ? `<div class="shop-grid">${saved.map((p) => guestCard(p, currency, 2, session, path)).join("")}</div>`
      : empty("Your wishlist is empty");
  else if (path === "/account/orders/")
    body = orders.length
      ? orders
          .map(
            (o) =>
              `<section class="shop-summary demo-order"><h2>Demo order · ${e(new Date(o.createdAt).toLocaleString("en"))}</h2>${summary(o.items, o.currency)}<p class="shop-price">${e(price(o.total, o.currency))}</p><p>No payment or delivery was requested.</p></section>`,
          )
          .join("") + browse
      : empty("No demo orders yet");
  else if (!cart.items.length) body = empty("Your cart is empty");
  else {
    const checkout = path === "/checkout/";
    const rows = cart.items
      .map((l) => {
        const keys = hidden("productId", l.productId) + hidden("size", l.size);
        return `<article class="shop-cart-row"><img src="${e(l.image)}" alt="" width="120" height="120" data-shop-image><div>
        <h3><a href="/shop/products/${l.productId}/">${e(l.title)}</a></h3>
        <p>${l.size ? `Size ${e(l.size)} · ` : ""}${e(price(l.price, currency))} each</p>
        ${l.available ? "" : "<p>This selection is unavailable. Update or remove it.</p>"}
        ${form("cart-quantity", session.csrf, keys + field("count", "Quantity", { type: "number", min: 1, max: 99, value: l.count }), "Update quantity", { ...back, className: "shop-inline" })}
        ${form("cart-remove", session.csrf, keys, "Remove item", { ...back, danger: true })}
      </div></article>`;
      })
      .join("");
    const action = cart.items.some((l) => !l.available)
      ? '<a href="/cart/">Review unavailable items</a>'
      : checkout
        ? form(
            "demo-checkout",
            session.csrf,
            hidden("cartVersion", cart.version),
            "Place demo order",
            { back: path },
          )
        : '<a class="button" href="/checkout/">Review demo order</a>';
    body = `<div class="shop-split"><section><h2>${checkout ? "Order summary" : "Cart items"}</h2>${checkout ? summary(cart.items, currency) + '<a class="text-link" href="/cart/">Edit cart</a>' : rows + form("cart-clear", session.csrf, "", "Empty cart", { ...back, danger: true })}</section>
      <aside class="shop-summary"><h2>Total</h2><p class="shop-price">${e(price(cart.total, currency))}</p><p>This is a demo store. No payment will be taken and no items will ship.</p>${action}</aside></div>`;
  }
  return shell(title, "", body, options);
}
