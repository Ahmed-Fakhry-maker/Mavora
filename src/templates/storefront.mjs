import { escapeHTML as e, icon } from "./components.mjs";
import { categoryPath, categoryTiles } from "./categories.mjs";
import { shopCard } from "./shop.mjs";
import { shoppingTools } from "./discovery.mjs";

export function storefront({ categories, products, currency, ...options }) {
  const roots = categories.filter((c) => !c.parentId);
  const featured = options.demo
    ? ["fashion", "electronics", "sports-outdoors"]
        .map((id) => roots.find((c) => c.id === id))
        .filter(Boolean)
    : roots.slice(0, 3);
  return `<section class="store-hero${options.demo ? " catalog-hero" : ""}"><div class="wrap">
    <div class="store-masthead" data-enter><div class="store-hero-heading"><p class="store-eyebrow">The everyday department store</p><h1>${options.demo ? "Fashion, tech &amp; <br><span>outdoor gear.</span>" : "Everyday shopping.<br><span>More possibilities.</span>"}</h1></div><div class="store-hero-copy">${options.demo ? `<p>A good find starts here. Explore something for your every day.</p><div><label for="catalog-query">Search products</label><form class="catalog-search" action="/shop/" method="get" role="search"><input type="search" id="catalog-query" name="keyword" aria-label="Search products" maxlength="100" placeholder="Try headphones or jackets"><button type="submit" aria-label="Search">${icon("search")}</button></form></div>` : `<p>Explore the current collection. Find your way through ${categories.length} categories.</p>`}<a class="button" href="/shop/">Shop all products ${icon("arrow")}</a></div></div>
    <div class="store-editorial" data-enter>${featured.map((c, i) => `<a class="store-feature" href="${categoryPath(c)}"><div class="store-feature-image"><img src="${e(c.image)}" alt="" width="720" height="580" ${i === 0 ? 'fetchpriority="high"' : 'loading="eager"'} data-shop-image></div><div class="store-feature-label"><h2>${e(c.name)}</h2><span class="round-arrow">${icon("arrow")}</span></div></a>`).join("")}</div>
    <div class="store-hero-bottom"><span>${options.demo ? `${products.total} products · ${roots.length} departments` : "A good find for every day."}</span><a href="#categories">Find your category ${icon("arrow")}</a></div>
  </div></section>
  ${options.demo ? `<div class="wrap">${shoppingTools(options.session)}</div>` : ""}
  <section class="store-section wrap" id="categories"><div class="section-heading"><div><h2>Shop by department</h2></div><a class="text-link" href="/shop/">View all products ${icon("arrow")}</a></div>${categoryTiles(roots)}</section>
  <section class="store-section store-products"><div class="wrap"><div class="section-heading"><div><h2>Featured products</h2></div><a class="text-link" href="/shop/">Shop the collection ${icon("arrow")}</a></div>${
    products.items.length
      ? `<div class="shop-grid">${products.items
          .slice(0, 6)
          .map((p) => shopCard(p, currency, 3, options))
          .join("")}</div>`
      : '<div class="shop-empty"><h3>The collection is empty right now</h3><p>Try browsing the categories or check back soon.</p><a class="button" href="/shop/">Browse categories</a></div>'
  }</div></section>
  <section class="store-help wrap"><h2>Shopping help</h2><div><p>Learn how to save items, choose a size and try demo checkout.</p><a class="text-link" href="/contact/">Find answers ${icon("arrow")}</a></div></section><script type="module" src="/scripts/commerce-api.js"></script>`;
}
