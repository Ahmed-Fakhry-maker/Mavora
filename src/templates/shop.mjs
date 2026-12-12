import { e, field, form, hidden, price, shell, pager } from "./commerce-ui.mjs";
import { categoryNavigation, categoryPath } from "./categories.mjs";
import { icon } from "./components.mjs";
import { guestCard,guestProduct } from "./guest.mjs";
import { customerReviews } from "./reviews.mjs";
import { shoppingTools } from "./discovery.mjs";
const productPrice = (value, currency) => `<span class="price-amount">${e(currency ? price(value, currency) : new Intl.NumberFormat("en", { maximumFractionDigits: 2 }).format(value))}</span>${currency ? "" : '<span class="price-note">currency unconfirmed</span>'}`;
export function shopCard(p, currency, headingLevel = 2, { demo,session, accountsEnabled = false, returnTo = "/shop/" } = {}) {
  if(demo)return guestCard(p,currency,headingLevel,session,returnTo);
  const back = `/shop/products/${p.id}/`;
  const cartAction = p.quantity === 0
    ? '<button class="button" type="button" disabled>Out of stock</button>'
    : !accountsEnabled
    ? `<button class="button" type="button" disabled title="Cart services are currently unavailable">${icon("cart")}Add to cart</button><p class="shop-card-availability">Cart currently unavailable</p>`
    : session?.user
      ? form("cart-add", session.csrf, hidden("productId", p.id), "Add to cart", { back: returnTo, className: "shop-card-cart", buttonIcon: "cart" })
      : `<a class="button" href="/account/sign-in/?next=${encodeURIComponent(back)}" title="Sign in to add this item to your cart">${icon("cart")}Add to cart</a>`;
  return `<article class="product-card shop-card" data-provider="route"><a class="shop-card-image" href="/shop/products/${p.id}/" tabindex="-1" aria-hidden="true"><img src="${e(p.images[0])}" alt="" width="480" height="400" loading="lazy" data-shop-image><span class="shop-card-open">${icon("arrow")}</span></a><div class="product-info"><p class="product-brand">${e(p.brand?.name || p.category?.name || "Route")}</p><h${headingLevel} class="shop-card-title"><a href="/shop/products/${p.id}/">${e(p.title)}</a></h${headingLevel}><p class="shop-price">${productPrice(p.discountedPrice ?? p.price, currency)}</p><a class="detail-link" href="/shop/products/${p.id}/">View product ${icon("arrow")}</a><div class="shop-card-actions">${cartAction}</div></div></article>`;
}
export function shopListing({
  products,
  categories,
  brands,
  query,
  currency,
  keywordSearchEnabled = false,
  pathname = "/shop/",
  ...options
}) {
  const select = (key, label, items) =>
    `<label class="shop-field">${label}<select name="${key}" aria-label="${label}"><option value="">${key === "category" ? "All categories" : key === "brand" ? "All brands" : "Any"}</option>${items.map((x) => `<option value="${e(x.id)}"${query.get(key) === x.id ? " selected" : ""}${x.count === 0 && query.get(key) !== x.id ? " disabled" : ""}>${x.parentId?"↳ ":""}${e(x.name)}${x.count != null ? ` (${x.count})`:""}</option>`).join("")}</select></label>`;
  const sorts = [
    ["-createdAt", options.demo?"Featured":"Newest"],
    ["price", "Price: low to high"],
    ["-price", "Price: high to low"],
    ["title", "Product name"],
    ["-ratingsAverage", "Top rated"],
  ];
  const keywordField = keywordSearchEnabled ? field("keyword", "Search products", { value: query.get("keyword"), required: false, type: "search" }) : "";
  const selectedCategory = categories.find(c => c.id === query.get("category"));
  const filterNames = ["category", "brand", "min", "max", "keyword", ...(options.demo ? ["size", "rating", "availability"] : [])];
  const activeCount = filterNames.filter(key => query.get(key)).length;
  const chips = filterNames.filter(key => query.get(key)).map(key => {
    const q = new URLSearchParams(query);
    q.delete(key); q.delete("page");
    const label = key === "category" ? selectedCategory?.name || "Category" : key === "brand" ? brands.find(b => b.id === query.get(key))?.name || "Brand" : `${({ min: "Min", max: "Max", keyword: "Search", size: "Size", rating: "Minimum stars", availability: "Availability" })[key]}: ${query.get(key)}`;
    return `<a class="filter-chip" href="${pathname}${q.size ? `?${e(q.toString())}` : ""}" aria-label="Remove ${e(label)} filter">${e(label)} ${icon("close")}</a>`;
  }).join("");
  const extraFilters = options.demo && products.facets ? select("size", "Size", products.facets.sizes) + select("rating", "Minimum rating", products.facets.ratings) + select("availability", "Availability", products.facets.availability) : "";
  const body = `${options.demo ? shoppingTools(options.session) : ""}${categoryNavigation(categories, query.get("category"))}
    <div class="shop-workspace"><aside class="shop-sidebar"><details class="filter-disclosure" open>
    <summary>${icon("filter")} Filters${activeCount ? ` <span>${activeCount}</span>` : ""}<span class="filter-chevron">${icon("plus")}</span></summary>
    <form action="${pathname}" method="get" class="shop-filters" role="search" aria-label="Search and filter products">
    ${keywordField}${select("category", "Category", categories)}${select("brand", "Brand", products.facets?.brands || brands)}${extraFilters}
    <fieldset class="price-fields"><legend>Price range</legend>${field("min", "Minimum price", { type: "number", min: 0, step: "0.01", value: query.get("min"), required: false })}${field("max", "Maximum price", { type: "number", min: 0, step: "0.01", value: query.get("max"), required: false })}</fieldset>
    <label class="shop-field">Sort<select name="sort" aria-label="Sort">${sorts.map(([value, label]) => `<option value="${value}"${(query.get("sort") || "-createdAt") === value ? " selected" : ""}>${label}</option>`).join("")}</select></label>
    <button class="button" type="submit">Apply filters ${icon("arrow")}</button><a class="text-link filter-clear" href="${pathname}">Clear filters</a>
    ${!keywordSearchEnabled ? '<p class="filter-hint">Browse by category, brand or price. Product keyword search is currently unavailable.</p>' : ""}</form></details></aside>
    <section class="shop-collection" aria-label="Product results"><div class="collection-toolbar"><p class="shop-results" role="status">${products.total} ${products.total === 1 ? "product" : "products"}<span> &middot; ${products.items.length} on this page</span></p><span class="collection-sort">${e(sorts.find(([v]) => v === (query.get("sort") || "-createdAt"))?.[1] || "Newest")}</span></div>
    ${options.demo ? '<p class="catalog-disclosure">Demo prices · Some photos illustrate a style or department.</p>' : ""}
    ${chips ? `<div class="filter-chips" aria-label="Applied filters">${chips}</div>` : ""}
    ${products.items.length ? `<div class="shop-grid">${products.items.map(p => shopCard(p, currency, 2, options)).join("")}</div>` : `<div class="shop-empty">${icon("search")}<h2>${selectedCategory ? `No products in ${e(selectedCategory.name)} right now` : "No products found"}</h2><p>Try removing a filter or choosing another category.</p><a class="button" href="${pathname}">Browse all products ${icon("arrow")}</a></div>`}
    ${pager(products, pathname, query)}</section></div>`;
  return shell(
    selectedCategory ? selectedCategory.name : options.demo?"Shop all products":"The everyday collection.",
    options.demo ? "" : selectedCategory ? `Explore ${selectedCategory.name} in the current collection. Filter by brand or price to find your way.` : "From fashion to electronics, explore the collection by category, brand and price.",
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
  if(options.demo)return guestProduct(p,currency,options);
  const back = `/shop/products/${p.id}/`;
  const actions = options.accountsEnabled
    ? options.session?.user
      ? `${form("cart-add", options.session.csrf, hidden("productId", p.id), "Add to cart", { back: options.returnTo || back })}${form("wishlist-add", options.session.csrf, hidden("productId", p.id), "Save to wishlist", { back })}`
      : `<a class="button" href="/account/sign-in/?next=${encodeURIComponent(back)}">Sign in to save or add to cart</a>`
    : "";
  const body = `<nav class="shop-breadcrumbs" aria-label="Breadcrumb"><a href="/">Home</a><span>/</span><a href="/shop/">All products</a>${p.category ? `<span>/</span><a href="${categoryPath(p.category)}">${e(p.category.name)}</a>` : ""}</nav><div class="shop-detail"><h1 class="shop-product-title">${e(p.title)}</h1><div class="shop-product-media"><img class="shop-main-image" src="${e(p.images[0])}" alt="${e(p.title)}" width="720" height="620" fetchpriority="high" data-shop-image><div class="shop-gallery">${p.images
    .slice(0, 8)
    .map(
      (src, index) =>
        `<a href="${e(src)}" data-gallery-view${index === 0 ? ' aria-current="true"' : ""} aria-label="View product image ${index + 1}"><img src="${e(src)}" alt="${e(p.title)} — view ${index + 1}" width="160" height="160" loading="lazy" data-shop-image></a>`,
    )
    .join(
      "",
    )}</div></div><div class="shop-product-copy"><p class="product-brand">${e(p.category?.name)}${p.brand ? ` / ${e(p.brand.name)}` : ""}</p><p class="shop-price">${productPrice(p.discountedPrice ?? p.price, currency)}</p>${p.discountedPrice != null ? `<p>Provider price before discount: ${e(price(p.price, currency))}</p>` : ""}<p>${p.quantity === null ? "Availability not supplied." : p.quantity > 0 ? "Provider reports stock available." : "Provider reports out of stock."}</p>${p.rating === null ? "" : `<p>Provider rating: ${e(p.rating)} / 5${p.ratingCount == null ? "" : ` (${p.ratingCount} ratings)`}</p>`}<section class="product-description-section"><h2>About this product</h2><p class="shop-description">${e(p.description || "No description provided.")}</p></section><p class="muted">Product details are supplied by the provider. Check the description, available options and delivery terms before ordering.</p>${p.quantity === 0 ? "" : `<div class="shop-actions">${actions}</div>`}${!options.accountsEnabled ? `<aside class="product-service-note"><h2>Shopping availability</h2><p>Accounts and checkout are currently unavailable. You can explore product details and keep browsing the collection.</p><a class="text-link" href="/contact/#orders">Shopping help ${icon("arrow")}</a></aside>` : ""}<a class="product-continue" href="${p.category ? categoryPath(p.category) : "/shop/"}">See more ${e(p.category?.name || "products")} ${icon("arrow")}</a></div></div>${customerReviews({ product: p, reviews, reviewsError, reviewPage, ...options })}`;
  return shell(
    p.title,
    "Product information supplied by Route.",
    body,
    { ...options, heading: false, accountNavigation: false, pageType: "shop-product", serviceNotice: false },
  );
}
