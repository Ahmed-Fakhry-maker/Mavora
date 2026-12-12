import { escapeHTML as e, icon } from "./components.mjs";

export const categoryPath = (category) =>
  `/shop/?category=${encodeURIComponent(category.id)}`;

export function categoryNavigation(categories, selected = "") {
  const selectedNode = categories.find((c) => c.id === selected);
  const roots = categories.filter((c) => !c.parentId);
  let parent = selectedNode;
  while (parent?.parentId)
    parent = categories.find((c) => c.id === parent.parentId);
  const nested = parent
    ? categories.filter(
        (c) =>
          c.parentId === parent.id ||
          c.parentId === selected ||
          (c.parentId === selectedNode?.parentId && c.parentId),
      )
    : [];
  return `<nav class="store-categories" aria-label="Product categories"><a href="/shop/"${!selected ? ' aria-current="page"' : ""}>All products</a>${roots.map((c) => `<a href="${categoryPath(c)}"${parent?.id === c.id ? ' aria-current="page"' : ""}>${e(c.name)}</a>`).join("")}</nav>${nested.length ? `<nav class="catalog-subnav" aria-label="Subcategories">${nested.map((c) => `<a href="${categoryPath(c)}"${selected === c.id ? ' aria-current="page"' : ""}>${e(c.name)} <small>${c.count}</small></a>`).join("")}</nav>` : ""}`;
}

export function categoryTiles(categories) {
  return `<div class="category-grid">${categories.map((c) => `<a class="category-tile" href="${categoryPath(c)}"><div class="category-image"><img src="${e(c.image)}" alt="" width="160" height="160" loading="lazy" data-shop-image></div><span>${e(c.name)}${c.count ? `<small>${c.count} products</small>` : ""}</span>${icon("arrow")}</a>`).join("")}</div>`;
}
