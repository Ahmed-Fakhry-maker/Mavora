import { escapeHTML as e, icon } from "./components.mjs";
import { price } from "./commerce-ui.mjs";
import { categoryPath, categoryTiles } from "./categories.mjs";
import { guestCard } from "./guest.mjs";
import { sellingPrice } from "../../scripts/reactbd.mjs";

// The products on the shelf: catalog id, cut-out, its size and a short name.
const shelf = [
  ["amazon-3", "jacket", 481, 536, "Mens Cotton Jacket"],
  ["walmart-101", "camera", 377, 300, "Canon EOS Rebel T100"],
  ["amazon-1", "backpack", 354, 508, "Foldsack No. 1 Backpack"],
  ["walmart-114", "cream", 269, 220, "Revitalift cream"],
  ["walmart-106", "headphones", 273, 392, "Beats Solo3"],
  ["walmart-102", "drone", 532, 260, "DJI Air"],
];
const words = ["jackets", "dresses", "headphones", "shoes", "backpacks", "skincare"];
const budgets = ["50", "100", "250", "500"];
const orders = [["price", "lowest price"], ["-ratingsAverage", "highest rating"], ["-createdAt", "best match"]];
const wall = ["fashion", "electronics", "beauty-personal-care", "home-garden", "sports-outdoors"];
const questions = [["topic-1", "How do I find a product?"], ["topic-2", "How do I save a product?"], ["orders", "Can I place an order?"]];

// What the home page needs from the catalog, resolved once per request.
export function windowData(catalog) {
  const matches = (keyword, limit) => catalog.listing(new URLSearchParams({ keyword, max: "100", sort: "price", limit }));
  const choices = words.filter((word) => catalog.listing(new URLSearchParams({ keyword: word, limit: "1" })).total);
  return {
    shelf: shelf.map(([id, ...rest]) => [catalog.index.get(id), ...rest]).filter(([product]) => product),
    choices,
    matches: choices.length ? matches(choices[0], "4") : null,
  };
}

function shopWindow({ window, currency, products, departments }) {
  const items = window.shelf.map(([p, file, width, height, name]) => `<a class="window-${file}" href="/shop/products/${p.id}/"><img src="/images/window/${file}.webp" alt="" width="${width}" height="${height}" fetchpriority="high"><span class="window-label"><b>${e(price(sellingPrice(p), currency))}</b><small>${name}</small></span></a>`).join("");
  return `<section class="shop-window" aria-labelledby="window-title"><div class="window-stage">
    <h1 id="window-title">A good find. <br>For every day.</h1>${items}
    <a class="button window-button" href="/shop/">${icon("arrow")}Shop all products</a>
    <p class="window-total"><b>${products.total} products</b><small>in ${departments.length} departments</small></p>
  </div></section>`;
}

function departmentWall(departments) {
  // The wall is drawn for these five departments; any other set gets the plain list.
  const known = wall.map((id) => departments.find((d) => d.id === id));
  if (known.some((d) => !d) || departments.length !== wall.length) return categoryTiles(departments);
  return `<div class="department-wall">${known.map((d) => `<a class="department-tile wall-${d.id}" href="${categoryPath(d)}"><img src="${d.id === "fashion" ? "/images/catalog/products-22.jpg" : e(d.image)}" alt="" width="800" height="800" loading="lazy" data-shop-image><span class="department-label"><span><b>${e(d.name)}</b><small>${d.count} products</small></span>${icon("arrow")}</span></a>`).join("")}</div>`;
}

export const matchRow = (p, currency) => `<li><a href="/shop/products/${p.id}/"><img src="${e(p.images[0])}" alt="" width="48" height="48" loading="lazy" data-shop-image><span><b>${e(p.title)}</b><small>${e(p.category.name)}</small></span><strong>${e(price(sellingPrice(p), currency))}</strong></a></li>`;

function finder({ window, departments, currency }) {
  if (!window.matches) return "";
  const choice = (name, label, options, selected) => `<label><span class="sr-only">${label}</span><select name="${name}">${options.map(([value, text]) => `<option value="${e(value)}"${value === selected ? " selected" : ""}>${e(text)}</option>`).join("")}</select></label>`;
  const { items, total } = window.matches;
  return `<section class="home-finder" aria-labelledby="finder-title"><div class="wrap">
    <form action="/shop/finder/" method="get" data-finder><h2 class="sr-only" id="finder-title">Find your product</h2>
      <p class="finder-sentence"><span>I’m looking for ${choice("keyword", "Product", window.choices.map((w) => [w, w]), window.choices[0])}</span> <span>in ${choice("category", "Department", [["", "any department"], ...departments.map((d) => [d.id, d.name])], "")}</span> <span>for up to ${choice("max", "Highest price", budgets.map((b) => [b, currency ? price(Number(b), currency).replace(/\.00$/, "") : b]), "100")}</span> <span>with the ${choice("sort", "Order", orders, "price")} first</span></p>
      <button class="button" type="submit">${icon("search")}Find matching products</button></form>
    <div class="finder-matches" data-matches${currency ? ` data-currency="${e(currency)}"` : ""}><p role="status"><b data-match-count>${total} matching ${total === 1 ? "product" : "products"}</b></p><ul>${items.map((p) => matchRow(p, currency)).join("")}</ul></div>
  </div></section>`;
}

export function homePage(options) {
  const { products, categories, currency, session } = options;
  const departments = categories.filter((c) => !c.parentId);
  const view = { ...options, departments };
  return `${shopWindow(view)}
  <section class="home-section wrap" id="categories"><div class="section-heading"><h2>Shop by department</h2></div>${departmentWall(departments)}</section>
  <section class="home-section wrap"><div class="section-heading"><h2>Featured products</h2><a class="text-link" href="/shop/">Shop the collection ${icon("arrow")}</a></div><div class="shop-grid">${products.items.map((p) => guestCard(p, currency, 3, session, options.returnTo)).join("")}</div></section>
  ${finder(view)}
  <section class="home-section home-help wrap"><div><h2>Shopping help</h2><p>Learn how to save items, choose a size and try demo checkout.</p></div><div>${questions.map(([id, text]) => `<a href="/contact/#${id}"><span>${text}</span>${icon("arrow")}</a>`).join("")}</div></section><script type="module" src="/scripts/commerce-api.js"></script>`;
}
