// Every page closes the way the home page opens: the name stands on a shelf,
// and a label for each department hangs below its letters.
const labels = [
  ["fashion", "Fashion"],
  ["home-garden", "Home &amp; Garden"],
  ["beauty-personal-care", "Beauty &amp; Personal Care"],
  ["electronics", "Electronics"],
  ["sports-outdoors", "Sports &amp; Outdoors"],
];
const links = (items, active) => items
  .map(([href, text, key]) => `<a href="${href}"${key && key === active ? ' aria-current="page"' : ""}>${text}</a>`)
  .join("");

export function footer({ demo = true, departments = [], active = "", primary }) {
  const count = (id) => departments.find((d) => d.id === id)?.count;
  const shelf = demo ? `<nav class="footer-departments" aria-label="Departments">${labels.map(([id, name]) => `<a class="footer-${id}" href="/shop/?category=${id}"><b>${name}</b>${count(id) ? `<small>${count(id)} products</small>` : ""}</a>`).join("")}</nav>` : "";
  const shopping = demo
    ? [["/wishlist/", "Wishlist", "wishlist"], ["/cart/", "Your cart", "cart"], ["/account/orders/", "Demo orders", "orders"]]
    : [["/#categories", "Explore categories"], ["/account/", "Your account", "account"], ["/wishlist/", "Wishlist", "wishlist"], ["/cart/", "Your cart", "cart"], ["/account/orders/", "Your orders", "orders"]];
  const tools = [["/shop/finder/", "Find your product"], ["/shop/compare/", "Compare products"], ["/shop/recent/", "Recently viewed"]];
  return `<footer class="site-footer"><div class="footer-window${demo ? "" : " footer-plain"}">
    <a class="footer-home" href="/"><span class="sr-only">Mavora home</span><svg viewBox="0 0 27.4 20.2" fill="none" aria-hidden="true"><path d="m1.6 19.7 6-18 6 12 6-12 6 18" stroke="currentColor" stroke-width="3.2" stroke-linejoin="round"/></svg></a>
    <span class="footer-word" aria-hidden="true">${[..."avora"].map((letter) => `<span>${letter}</span>`).join("")}</span>
    <p class="footer-line">A good find.<br>For every day.</p>${shelf}
  </div>
  <div class="footer-links"><div class="footer-about"><p>${demo ? "Demo catalog from ReactBD. Photography from Pexels and product suppliers." : "Product data and images from Route."}</p><p><span>© 2026 Mavora</span><a href="/privacy/">Privacy</a></p></div>
    <nav aria-label="Footer"><h2>Mavora</h2>${links(primary, active)}</nav>
    <div><h2>Shopping</h2>${links(shopping, active)}</div>${demo ? `<div><h2>Tools</h2>${links(tools, active)}</div>` : ""}
  </div></footer>`;
}
