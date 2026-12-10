import { normalizeQuery, selectProducts } from "./search.js";

export function initializeSiteSearch(products) {
  const root = document.querySelector("[data-site-search]");
  if (!root) return;
  const input = root.querySelector("input");
  const results = root.querySelector(".site-search-results");
  const list = results.querySelector("ul");
  const status = root.querySelector("[data-search-status]");
  const all = root.querySelector("[data-search-all]");
  const close = () => { results.hidden = true; };
  function render() {
    const query = normalizeQuery(input.value);
    if (!query) { close(); return; }
    const matches = selectProducts(products, { q: query, sort: "name" });
    list.replaceChildren(...matches.map((product) => {
      const item = document.createElement("li");
      const link = document.createElement("a");
      link.href = `/${product.category}/${product.slug}/`;
      const name = document.createElement("strong");
      name.textContent = product.name;
      const detail = document.createElement("span");
      detail.textContent = `${product.brand} · ${product.category === "laptops" ? "Laptop" : "Phone"}`;
      link.append(name, detail);
      item.append(link);
      return item;
    }));
    status.textContent = matches.length
      ? `${matches.length} matching ${matches.length === 1 ? "device" : "devices"}`
      : "No matching devices. Try the beginning of another name or brand.";
    all.href = `/sample-search/?${new URLSearchParams({ q: input.value })}`;
    all.hidden = !matches.length;
    results.hidden = false;
  }
  input.addEventListener("input", render);
  input.addEventListener("focus", render);
  root.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !results.hidden) {
      input.focus(); close(); event.preventDefault();
    } else if (["ArrowDown", "ArrowUp"].includes(event.key) && !results.hidden) {
      const links = [...list.querySelectorAll("a")];
      if (!links.length) return;
      const index = links.indexOf(document.activeElement);
      const next = event.key === "ArrowDown" ? index + 1 : index < 0 ? links.length - 1 : index - 1;
      (links[next] || input).focus();
      event.preventDefault();
    }
  });
  root.addEventListener("focusout", (event) => {
    if (!root.contains(event.relatedTarget)) close();
  });
  document.addEventListener("click", (event) => {
    if (!root.contains(event.target)) close();
  });
  // A visitor can start typing while the local catalog is still loading.
  if (document.activeElement === input) render();
}
