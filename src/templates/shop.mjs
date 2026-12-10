import { e, field, form, hidden, price, shell, pager } from "./commerce-ui.mjs";
import { categoryNavigation, categoryPath } from "./categories.mjs";
import { icon } from "./components.mjs";
const productPrice = (value, currency) => `<span class="price-amount">${e(currency ? price(value, currency) : new Intl.NumberFormat("en", { maximumFractionDigits: 2 }).format(value))}</span>${currency ? "" : '<span class="price-note">currency unconfirmed</span>'}`;
export function shopCard(p, currency, headingLevel = 2) {
  return `<article class="product-card shop-card" data-provider="route"><a class="shop-card-image" href="/shop/products/${p.id}/" tabindex="-1" aria-hidden="true"><img src="${e(p.images[0])}" alt="" width="480" height="400" loading="lazy" data-shop-image><span class="shop-card-open">${icon("arrow")}</span></a><div class="product-info"><p class="product-brand">${e(p.brand?.name || p.category?.name || "Route")}</p><h${headingLevel} class="shop-card-title"><a href="/shop/products/${p.id}/">${e(p.title)}</a></h${headingLevel}><p class="shop-price">${productPrice(p.discountedPrice ?? p.price, currency)}</p><a class="detail-link" href="/shop/products/${p.id}/">View product ${icon("arrow")}</a></div></article>`;
}
export function shopListing({
  products,
  categories,
  brands,
  query,
  currency,
  keywordSearchEnabled = false,
  pathname = "/browse/",
  ...options
}) {
  const select = (key, label, items) =>
    `<label class="shop-field">${label}<select name="${key}" aria-label="${label}"><option value="">All ${key === "category" ? "categories" : "brands"}</option>${items.map((x) => `<option value="${x.id}"${query.get(key) === x.id ? " selected" : ""}>${e(x.name)}</option>`).join("")}</select></label>`;
  const sorts = [
    ["-createdAt", "Newest"],
    ["price", "Price: low to high"],
    ["-price", "Price: high to low"],
    ["title", "Product name"],
    ["-ratingsAverage", "Provider rating"],
  ];
  const keywordField = keywordSearchEnabled ? field("keyword", "Search products", { value: query.get("keyword"), required: false, type: "search" }) : "";
  const selectedCategory = categories.find(c => c.id === query.get("category"));
  const filterNames = ["category", "brand", "min", "max", "keyword"];
  const activeCount = filterNames.filter(key => query.get(key)).length;
  const chips = filterNames.filter(key => query.get(key)).map(key => {
    const q = new URLSearchParams(query);
    q.delete(key); q.delete("page");
    const label = key === "category" ? selectedCategory?.name || "Category" : key === "brand" ? brands.find(b => b.id === query.get(key))?.name || "Brand" : `${key === "min" ? "Min" : key === "max" ? "Max" : "Search"}: ${query.get(key)}`;
    return `<a class="filter-chip" href="${pathname}${q.size ? `?${e(q.toString())}` : ""}" aria-label="Remove ${e(label)} filter">${e(label)} ${icon("close")}</a>`;
  }).join("");
  const body = `${categoryNavigation(categories, query.get("category"))}<div class="shop-workspace"><aside class="shop-sidebar"><details class="filter-disclosure" open><summary>${icon("filter")} Filters${activeCount ? ` <span>${activeCount}</span>` : ""}<span class="filter-chevron">${icon("plus")}</span></summary><form action="${pathname}" method="get" class="shop-filters" role="search" aria-label="Route products">${keywordField}${select("category", "Category", categories)}${select("brand", "Brand", brands)}<fieldset class="price-fields"><legend>Price range</legend>${field("min", "Minimum price", { type: "number", min: 0, step: "0.01", value: query.get("min"), required: false })}${field("max", "Maximum price", { type: "number", min: 0, step: "0.01", value: query.get("max"), required: false })}</fieldset><label class="shop-field">Sort<select name="sort" aria-label="Sort">${sorts.map(([value, label]) => `<option value="${value}"${(query.get("sort") || "-createdAt") === value ? " selected" : ""}>${label}</option>`).join("")}</select></label><button class="button" type="submit">Apply filters ${icon("arrow")}</button><a class="text-link filter-clear" href="${pathname}">Clear filters</a>${!keywordSearchEnabled ? '<p class="filter-hint">Browse by category, brand or price. Product keyword search is currently unavailable.</p>' : ""}</form></details></aside><section class="shop-collection" aria-label="Product results"><div class="collection-toolbar"><p class="shop-results" role="status">${products.total} ${products.total === 1 ? "product" : "products"}<span> &middot; ${products.items.length} on this page</span></p><span class="collection-sort">${e(sorts.find(([v]) => v === (query.get("sort") || "-createdAt"))?.[1] || "Newest")}</span></div>${chips ? `<div class="filter-chips" aria-label="Applied filters">${chips}</div>` : ""}${products.items.length ? `<div class="shop-grid">${products.items.map(p => shopCard(p, currency)).join("")}</div>` : `<div class="shop-empty">${icon("search")}<h2>${selectedCategory ? `No products in ${e(selectedCategory.name)} right now` : "No products found"}</h2><p>Try removing a filter or choosing another category.</p><a class="button" href="${pathname}">Browse all products ${icon("arrow")}</a></div>`}${pager(products, pathname, query)}</section></div>`;
  return shell(
    selectedCategory ? selectedCategory.name : "The everyday collection.",
    selectedCategory ? `Explore ${selectedCategory.name} in the current collection. Filter by brand or price to find your way.` : "From fashion to electronics, explore the collection by category, brand and price.",
    body,
    { ...options, accountNavigation: false, pageType: "shop-listing" },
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
  const body = `<nav class="shop-breadcrumbs" aria-label="Breadcrumb"><a href="/">Home</a><span>/</span><a href="/browse/">All products</a>${p.category ? `<span>/</span><a href="${categoryPath(p.category)}">${e(p.category.name)}</a>` : ""}</nav><div class="shop-detail"><h1 class="shop-product-title">${e(p.title)}</h1><div class="shop-product-media"><img class="shop-main-image" src="${e(p.images[0])}" alt="${e(p.title)}" width="720" height="620" fetchpriority="high" data-shop-image><div class="shop-gallery">${p.images
    .slice(0, 8)
    .map(
      (src, index) =>
        `<a href="${e(src)}" data-gallery-view${index === 0 ? ' aria-current="true"' : ""} aria-label="View product image ${index + 1}"><img src="${e(src)}" alt="${e(p.title)} — view ${index + 1}" width="160" height="160" loading="lazy" data-shop-image></a>`,
    )
    .join(
      "",
    )}</div></div><div class="shop-product-copy"><p class="product-brand">${e(p.category?.name)}${p.brand ? ` / ${e(p.brand.name)}` : ""}</p><p class="shop-price">${productPrice(p.discountedPrice ?? p.price, currency)}</p>${p.discountedPrice != null ? `<p>Provider price before discount: ${e(price(p.price, currency))}</p>` : ""}<p>${p.quantity === null ? "Availability not supplied." : p.quantity > 0 ? "Provider reports stock available." : "Provider reports out of stock."}</p>${p.rating === null ? "" : `<p>Provider rating: ${e(p.rating)} / 5${p.ratingCount == null ? "" : ` (${p.ratingCount} ratings)`}</p>`}<section class="product-description-section"><h2>About this product</h2><p class="shop-description">${e(p.description || "No description provided.")}</p></section><p class="muted">Product details are supplied by the provider. Check the description, available options and delivery terms before ordering.</p>${p.quantity === 0 ? "" : `<div class="shop-actions">${actions}</div>`}${!options.accountsEnabled ? `<aside class="product-service-note"><h2>Shopping availability</h2><p>Accounts and checkout are currently unavailable. You can explore product details and keep browsing the collection.</p><a class="text-link" href="/contact/#orders">Shopping help ${icon("arrow")}</a></aside>` : ""}<a class="product-continue" href="${p.category ? categoryPath(p.category) : "/browse/"}">See more ${e(p.category?.name || "products")} ${icon("arrow")}</a></div></div><section class="shop-reviews"><h2>Reviews from Route</h2><p class="review-provenance">Reviews supplied by Route. Reviewer identities and purchases have not been verified by Mavora.</p>${reviewsError ? '<p class="shop-notice">Reviews are temporarily unavailable. Reload this page to try again.</p>' : reviews?.items.length ? reviews.items.map((r) => `<article class="shop-review"><h3>${e(r.name)}</h3><p>${r.rating} / 5</p><p>${e(r.review)}</p>${reviewControls(r)}</article>`).join("") : "<p>No reviews supplied for this page.</p>"}${reviews ? pager(reviews, back, new URLSearchParams(), "reviewsPage", "Review pages") : ""}${options.accountsEnabled && options.session?.user ? `<h3>Write a review</h3>${form("review-add", options.session.csrf, hidden("productId", p.id) + field("review", "Your review") + field("rating", "Rating (1–5)", { type: "number", min: 1, max: 5 }), "Submit review", { back })}` : ""}</section>`;
  return shell(
    p.title,
    "Product information supplied by Route.",
    body,
    { ...options, heading: false, accountNavigation: false, pageType: "shop-product", serviceNotice: false },
  );
}
