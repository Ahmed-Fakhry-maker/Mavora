import { escapeHTML as e, icon } from "./components.mjs";

export const categoryPath = (category) => `/browse/?category=${encodeURIComponent(category.id)}`;

export function categoryNavigation(categories, selected = "") {
  return `<nav class="store-categories" aria-label="Product categories"><a href="/browse/"${!selected ? ' aria-current="page"' : ""}>All products</a>${categories.map(c => `<a href="${categoryPath(c)}"${selected === c.id ? ' aria-current="page"' : ""}>${e(c.name)}</a>`).join("")}</nav>`;
}

export function categoryTiles(categories) {
  return `<div class="category-grid">${categories.map(c => `<a class="category-tile" href="${categoryPath(c)}"><div class="category-image"><img src="${e(c.image)}" alt="" width="160" height="160" loading="lazy" data-shop-image></div><span>${e(c.name)}</span>${icon("arrow")}</a>`).join("")}</div>`;
}
