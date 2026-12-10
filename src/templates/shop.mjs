import { e, field, form, hidden, price, shell, pager } from "./commerce-ui.mjs";
export function shopCard(p, currency) {
  return `<article class="product-card shop-card" data-provider="route"><a class="shop-card-image" href="/shop/products/${p.id}/" tabindex="-1" aria-hidden="true"><img src="${e(p.images[0])}" alt="" width="480" height="400" loading="lazy" data-shop-image></a><div class="product-info"><p class="product-brand">${e(p.brand?.name || p.category?.name || "Route")}</p><h2 class="shop-card-title"><a href="/shop/products/${p.id}/">${e(p.title)}</a></h2><p class="shop-price">${e(price(p.discountedPrice ?? p.price, currency))}</p><a class="detail-link" href="/shop/products/${p.id}/">View product →</a></div></article>`;
}
export function shopListing({
  products,
  categories,
  brands,
  query,
  currency,
  keywordSearchEnabled = false,
  ...options
}) {
  const select = (key, label, items) =>
    `<label class="shop-field">${label}<select name="${key}"><option value="">All ${key === "category" ? "categories" : "brands"}</option>${items.map((x) => `<option value="${x.id}"${query.get(key) === x.id ? " selected" : ""}>${e(x.name)}</option>`).join("")}</select></label>`;
  const sorts = [
    ["-createdAt", "Newest"],
    ["price", "Price: low to high"],
    ["-price", "Price: high to low"],
    ["title", "Product name"],
    ["-ratingsAverage", "Provider rating"],
  ];
  const keywordField = keywordSearchEnabled ? field("keyword", "Search products", { value: query.get("keyword"), required: false, type: "search" }) : "";
  const body = `${!keywordSearchEnabled ? '<p class="shop-notice">Product keyword search is currently unavailable from the provider. Use categories, brands and price filters.</p>' : ""}<form action="/shop/" method="get" class="shop-filters" role="search" aria-label="Route products">${keywordField}${select("category", "Category", categories)}${select("brand", "Brand", brands)}${field("min", "Minimum price", { type: "number", min: 0, step: "0.01", value: query.get("min"), required: false })}${field("max", "Maximum price", { type: "number", min: 0, step: "0.01", value: query.get("max"), required: false })}<label class="shop-field">Sort<select name="sort">${sorts.map(([value, label]) => `<option value="${value}"${(query.get("sort") || "-createdAt") === value ? " selected" : ""}>${label}</option>`).join("")}</select></label><button class="button" type="submit">Apply filters</button><a class="text-link" href="/shop/">Clear filters</a></form><p class="shop-results">${products.total} provider results · ${products.items.length} on this page.${keywordSearchEnabled ? " Search uses the provider’s keyword matching." : ""}</p>${products.items.length ? `<div class="shop-grid">${products.items.map((p) => shopCard(p, currency)).join("")}</div>` : '<div class="shop-empty"><h2>No products on this page</h2><p>Try another category, clear filters or return to the first page.</p><a class="button" href="/shop/">Browse all products</a></div>'}${pager(products, "/shop/", query)}`;
  return shell(
    "Shop the Route collection",
    "Browse the products available from Route, with its own categories and prices. Device guides and sample comparisons remain separate.",
    body,
    options,
  );
}
export function shopProduct({
  product: p,
  reviews,
  reviewsError,
  reviewPage,
  currency,
  ...options
}) {
  const back = `/shop/products/${p.id}/`;
  const actions = options.accountsEnabled
    ? options.session?.user
      ? `${form("cart-add", options.session.csrf, hidden("productId", p.id), "Add to cart", { back: "/cart/" })}${form("wishlist-add", options.session.csrf, hidden("productId", p.id), "Save to wishlist", { back })}`
      : `<a class="button" href="/account/sign-in/?next=${encodeURIComponent(back)}">Sign in to save or add to cart</a>`
    : "";
  const reviewControls = (r) =>
    options.accountsEnabled && options.session?.user?.id === r.userId
      ? `<details><summary>Edit your review</summary>${form("review-update", options.session.csrf, hidden("reviewId", r.id) + hidden("productId", p.id) + field("review", "Review", { value: r.review }) + field("rating", "Rating (1–5)", { type: "number", min: 1, max: 5, value: r.rating }), "Save review", { back })}${form("review-delete", options.session.csrf, hidden("reviewId", r.id) + hidden("productId", p.id), "Delete review", { back, danger: true })}</details>`
      : "";
  const body = `<a class="text-link" href="/shop/">← All shop products</a><div class="shop-detail"><div><img class="shop-main-image" src="${e(p.images[0])}" alt="${e(p.title)}" width="720" height="620" fetchpriority="high" data-shop-image><div class="shop-gallery">${p.images
    .slice(1)
    .map(
      (src, index) =>
        `<a href="${e(src)}"><img src="${e(src)}" alt="${e(p.title)} — view ${index + 2}" width="160" height="160" loading="lazy" data-shop-image></a>`,
    )
    .join(
      "",
    )}</div></div><div class="shop-product-copy"><p>${e(p.category?.name)}${p.brand ? ` / ${e(p.brand.name)}` : ""}</p><p class="shop-price">${e(price(p.discountedPrice ?? p.price, currency))}</p>${p.discountedPrice != null ? `<p>Provider price before discount: ${e(price(p.price, currency))}</p>` : ""}<p>${p.quantity === null ? "Availability not supplied." : p.quantity > 0 ? "Provider reports stock available." : "Provider reports out of stock."}</p>${p.rating === null ? "" : `<p>Provider rating: ${e(p.rating)} / 5${p.ratingCount == null ? "" : ` (${p.ratingCount} ratings)`}</p>`}<p class="shop-description">${e(p.description || "No description provided.")}</p><p class="muted">Exact technical specifications are not supplied by this shop. Check the product information before ordering.</p>${p.quantity === 0 ? "" : `<div class="shop-actions">${actions}</div>`}</div></div><section class="shop-reviews"><h2>Customer reviews</h2>${reviewsError ? '<p class="shop-notice">Reviews are temporarily unavailable. Reload this page to try again.</p>' : reviews?.items.length ? reviews.items.map((r) => `<article class="shop-review"><h3>${e(r.name)}</h3><p>${r.rating} / 5</p><p>${e(r.review)}</p>${reviewControls(r)}</article>`).join("") : "<p>No reviews supplied for this page.</p>"}${reviews ? pager(reviews, back, new URLSearchParams(), "reviewsPage", "Review pages") : ""}${options.accountsEnabled && options.session?.user ? `<h3>Write a review</h3>${form("review-add", options.session.csrf, hidden("productId", p.id) + field("review", "Your review") + field("rating", "Rating (1–5)", { type: "number", min: 1, max: 5 }), "Submit review", { back })}` : ""}</section>`;
  return shell(
    p.title,
    "Product information supplied by Route.",
    body,
    options,
  );
}
