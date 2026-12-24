import { e, field, form, hidden, price, shell } from "./commerce-ui.mjs";
import { icon } from "./components.mjs";
import { categoryPath } from "./categories.mjs";
import { compareControl, productReviews } from "./product-tools.mjs";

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
// The heart on a card's photo. The name includes the product, since a page holds many.
function heart(p, session, back) {
  const saved = session.reactbd.saved.includes(p.id);
  return form(
    saved ? "wishlist-remove" : "wishlist-add",
    session.csrf,
    hidden("productId", p.id),
    saved ? `Remove ${p.title} from wishlist` : `Save ${p.title} to wishlist`,
    { back, className: "card-save", buttonIcon: "heart", iconOnly: true },
  );
}
function add(p, session, back, detail = false) {
  if (p.quantity === 0) return "<p>Out of stock</p>";
  if (p.sizes.length && !detail)
    return `<a class="button" href="/shop/products/${p.id}/">Choose size</a>`;
  const sizes = p.sizes.length
    ? `<fieldset class="catalog-sizes"><legend>Size</legend>${p.sizes.map((size) => `<label><input type="radio" required name="size" value="${e(size)}"${p.sizes.length === 1 ? " checked" : ""}><span>${e(size)}</span></label>`).join("")}</fieldset>`
    : "";
  return form(
    "cart-add",
    session.csrf,
    hidden("productId", p.id) + sizes,
    "Add to cart",
    { back, className: "shop-card-cart", buttonIcon: detail ? "bag" : "" },
  );
}
export function guestCard(p, currency, level, session, back) {
  const href = `/shop/products/${p.id}/`;
  const flag = p.representative || p.lifestyle
    ? `<span class="catalog-flag">${e(p.photoKind)}</span>`
    : p.discountedPrice != null ? `<span class="catalog-flag catalog-reduced">−${Math.round(100 * (1 - p.discountedPrice / p.price))}%</span>` : "";
  return `<article class="shop-card catalog-card" data-provider="reactbd">
    <div class="card-photo"><a class="shop-card-image${p.lifestyle ? " lifestyle" : ""}" href="${href}" tabindex="-1" aria-hidden="true"><img src="${e(p.images[0])}" alt="" width="480" height="480" loading="lazy" data-shop-image>${flag}</a>${back === "/wishlist/" ? "" : heart(p, session, back)}</div>
    <div class="product-info">
      <div class="card-price">${amount(p, currency)}${p.rating != null ? `<span class="card-rating"><span class="sr-only">Provider rating ${p.rating} out of 5</span><span aria-hidden="true">★ ${p.rating}</span></span>` : ""}</div>
      <h${level} class="shop-card-title"><a href="${href}" aria-label="${e(p.title)}">${e(p.title.length > 56 ? p.title.slice(0, 53).replace(/\s+\S*$/, "") + "…" : p.title)}</a></h${level}>
      <p class="product-brand">${e(p.brand?.name || p.category.name)}</p>
      <div class="shop-card-actions">${add(p, session, back)}${compareControl(p, session, back, true)}</div>
      ${back === "/wishlist/" ? save(p, session, back) : ""}
    </div></article>`;
}
export function guestProduct(p, currency, options) {
  const { session, related, returnTo, reviewItems = [] } = options;
  const body = `<nav class="shop-breadcrumbs" aria-label="Breadcrumb"><a href="/shop/">Shop</a><span>/</span><a href="${categoryPath(p.category)}">${e(p.category.name)}</a></nav>
  <div class="shop-detail catalog-detail"><h1 class="shop-product-title">${e(p.title)}</h1>
    <div class="shop-product-media">
      <a class="product-zoom" href="${e(p.images[0])}" data-product-zoom><img class="shop-main-image" src="${e(p.images[0])}" alt="${e(p.representative ? p.category.name : p.title)}" width="720" height="620" fetchpriority="high" data-shop-image><span>Enlarge photo</span></a>
      ${p.images.length > 1 ? `<div class="shop-gallery">${p.images.map((src, i) => `<a href="${e(src)}" data-gallery-view${i === 0 ? ' aria-current="true"' : ""} aria-label="View product image ${i + 1}"><img src="${e(src)}" alt="${e(p.title)} — view ${i + 1}" width="100" height="100" data-shop-image></a>`).join("")}</div>` : ""}
    </div>
    <div class="shop-product-copy">
      <p class="product-brand">${e([p.brand?.name, p.type || p.category.name].filter(Boolean).join(" / "))}</p>
      ${amount(p, currency)}
      <p>${[p.rating != null ? `Provider rating: ★ ${p.rating} / 5${p.ratingCount != null ? ` (${p.ratingCount} ratings)` : ""}` : "", p.quantity > 0 ? `${p.quantity} in stock` : p.quantity === 0 ? "Out of stock" : "Availability not supplied"].filter(Boolean).join(" · ")}</p>
      <p class="catalog-disclosure">Demo price. ${e(p.photoKind)}.${p.representative ? " A photo of this item is unavailable." : p.lifestyle ? " This photo illustrates a style; the exact item may differ." : ""}</p>
      <div class="catalog-actions">${add(p, session, returnTo, true)}${save(p, session, returnTo)}${compareControl(p, session, returnTo)}</div>
      ${p.sizes.length ? `<details class="size-guidance"><summary>Size guidance</summary><p>Available supplier sizes: ${e(p.sizes.join(", "))}. Measurements are not supplied. Check the size you usually wear before making a demo selection.</p></details>` : ""}
      ${p.description ? `<section class="product-description-section"><h2>About this product</h2><p class="shop-description">${e(p.description)}</p></section>` : ""}
      <dl class="product-attributes">${[["Brand", p.brand?.name], ["Category", p.category.name], ["Type", p.type], ["Data source", p.source]].filter(([, value]) => value).map(([name, value]) => `<div><dt>${name}</dt><dd>${e(value)}</dd></div>`).join("")}</dl>
      <a class="product-continue" href="${categoryPath(p.category)}">More in ${e(p.category.name)} ${icon("arrow")}</a>
    </div>
  </div>
  <dialog class="photo-dialog" aria-label="Enlarged product photo"><button class="button" type="button" data-close-zoom>Close photo</button><img src="${e(p.images[0])}" alt="${e(p.representative ? p.category.name : p.title)}" width="1000" height="1000" data-shop-image></dialog>
  ${productReviews(p, reviewItems, session, returnTo)}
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
  const undo = session.reactbd.undo?.expires > Date.now() ? `<div class="cart-undo" data-cart-undo data-undo-remaining="${session.reactbd.undo.expires - Date.now()}"><p>Item removed. Undo is available for one minute after removal.</p>${form("cart-restore", session.csrf, hidden("undoToken", session.reactbd.undo.id), "Undo removal", back)}</div>` : "";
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
  else if (!cart.items.length) body = undo + empty("Your cart is empty");
  else {
    const checkout = path === "/checkout/";
    const rows = cart.items
      .map((l) => {
        const keys = hidden("productId", l.productId) + hidden("size", l.size);
        return `<article class="shop-cart-row" data-cart-product="${e(l.productId)}" data-cart-size="${e(l.size)}"><img src="${e(l.image)}" alt="" width="120" height="120" data-shop-image><div>
        <h3><a href="/shop/products/${l.productId}/">${e(l.title)}</a></h3>
        <p>${l.size ? `Size ${e(l.size)} · ` : ""}${e(price(l.price, currency))} each</p>
        <p class="cart-line-total">Subtotal <strong data-cart-line-total>${e(price(Math.round(l.price * 100) * l.count / 100, currency))}</strong></p>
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
    body = `${checkout ? "" : undo}<div class="shop-split"><section><h2>${checkout ? "Order summary" : "Cart items"}</h2>${checkout ? summary(cart.items, currency) + '<a class="text-link" href="/cart/">Edit cart</a>' : rows + form("cart-clear", session.csrf, "", "Empty cart", { ...back, danger: true })}</section>
      <aside class="shop-summary"><h2>Total</h2><p class="shop-price" data-cart-total>${e(price(cart.total, currency))}</p><p>This is a demo store. No payment will be taken and no items will ship.</p>${action}</aside></div>`;
  }
  if (path === "/cart/") body = `<p class="cart-feedback" data-cart-feedback role="status" aria-live="polite" aria-atomic="true" tabindex="-1"></p><div data-cart-content>${body}</div>`;
  return shell(title, "", body, options);
}
