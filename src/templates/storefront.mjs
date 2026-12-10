import { escapeHTML as e, icon } from "./components.mjs";
import { categoryPath, categoryTiles } from "./categories.mjs";
import { shopCard } from "./shop.mjs";

export function storefront({ categories, products, currency }) {
  const preferred = ["Women's Fashion", "Electronics", "Home"];
  const featured = [...preferred.map(name => categories.find(c => c.name === name)), ...categories]
    .filter((c, i, all) => c && all.findIndex(x => x?.id === c.id) === i).slice(0, 3);
  return `<section class="store-hero"><div class="wrap">
    <div class="store-masthead" data-enter><h1>Everyday shopping.<br><span>More possibilities.</span></h1><div class="store-hero-copy"><p>Fashion, electronics, home and the little things in between. Find your way through ${categories.length} categories.</p><a class="button" href="/browse/">Browse all products ${icon("arrow")}</a></div></div>
    <div class="store-editorial" data-enter>${featured.map((c, i) => `<a class="store-feature" href="${categoryPath(c)}"><div class="store-feature-image"><img src="${e(c.image)}" alt="" width="720" height="580" ${i === 0 ? 'fetchpriority="high"' : 'loading="eager"'} data-shop-image></div><div class="store-feature-label"><h2>${e(c.name)}</h2><span class="round-arrow">${icon("arrow")}</span></div></a>`).join("")}</div>
    <div class="store-hero-bottom"><span>A good find for every day.</span><a href="#categories">Find your category ${icon("arrow")}</a></div>
  </div></section>
  <section class="store-section wrap" id="categories"><div class="section-heading"><div><h2>A place for every interest.</h2><p>Choose a category. Make it your own.</p></div><a class="text-link" href="/browse/">View all products ${icon("arrow")}</a></div>${categoryTiles(categories)}</section>
  <section class="store-section store-products"><div class="wrap"><div class="section-heading"><div><h2>Take a closer look.</h2><p>Products from the current collection.</p></div><a class="text-link" href="/browse/">Browse the collection ${icon("arrow")}</a></div>${products.items.length ? `<div class="shop-grid">${products.items.slice(0, 6).map(p => shopCard(p, currency, 3)).join("")}</div>` : '<div class="shop-empty"><h3>The collection is empty right now</h3><p>Try browsing the categories or check back soon.</p><a class="button" href="/browse/">Browse categories</a></div>'}</div></section>
  <section class="store-help wrap"><h2>A little direction<br>goes a long way.</h2><div><p>Looking for product information, account help or a way around the collection?</p><a class="text-link" href="/contact/">Find answers ${icon("arrow")}</a></div></section><script type="module" src="/scripts/commerce-api.js"></script>`;
}
