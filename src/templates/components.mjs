
export const escapeHTML = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (character) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        character
      ],
  );
export const icon = (name) => {
  const paths = {
    heart: '<path d="M20.5 4.8a5.4 5.4 0 0 0-7.6 0L12 5.7l-.9-.9a5.4 5.4 0 1 0-7.6 7.6L12 21l8.5-8.6a5.4 5.4 0 0 0 0-7.6Z"/>',
    arrow: '<path d="M4 12h15m-6-6 6 6-6 6"/>',
    search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/>',
    compare: '<path d="M5 7h14M5 17h14M8 4 5 7l3 3m8 4 3 3-3 3"/>',
    moon: '<path d="M20.5 13A8.5 8.5 0 0 1 11 3.5 8.5 8.5 0 1 0 20.5 13Z"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    disclosure: '<path class="disclosure-vertical" d="M12 5v14"/><path d="M5 12h14"/>',
    check: '<path d="m5 12 4 4L19 6"/>',
    close: '<path d="m6 6 12 12M6 18 18 6"/>',
    menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
    book: '<path d="M12 5v15M3 4c4-1 6 0 9 2 3-2 5-3 9-2v14c-4-1-6 0-9 2-3-2-5-3-9-2Z"/>',
    filter: '<path d="M4 6h16M7 12h10m-7 6h4"/>',
    laptop:
      '<rect x="5" y="4" width="14" height="12" rx="1"/><path d="m5 16-3 4h20l-3-4M9 20h6"/>',
    bag: '<path d="M5 7h14l1 14H4L5 7Z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/>',
    cart: '<path d="M3 3h2l3 12h11l2-8H6"/><circle cx="9" cy="20" r="1"/><circle cx="18" cy="20" r="1"/>',
    user: '<circle cx="12" cy="8" r="3.5"/><path d="M5 21v-2a7 7 0 0 1 14 0v2"/>',
  };
  return `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name] || paths.arrow}</svg>`;
};
export const logo = `<span class="brand-mark" aria-hidden="true"><svg viewBox="0 0 28 24" fill="none"><path pathLength="1" d="m2 21 6-18 6 12 6-12 6 18" stroke="currentColor" stroke-width="3" stroke-linejoin="round"/></svg></span><span class="brand-word" aria-hidden="true">${[..."avora"].map((letter, index) => `<span class="brand-letter" style="--letter:${index}">${letter}</span>`).join("")}<span class="brand-period">.</span></span>`;
// The drawn M and animated letters are decorative. Hidden text names the link, because
// an aria-label would not contain the visible "avora." text (WCAG 2.5.3).
const brandLink = `<a class="brand" href="/"><span class="sr-only">Mavora home</span>${logo}</a>`;
export function layout({
  title,
  description,
  content,
  active = "",
  pageClass = "",
  image = "/images/shop-unavailable.svg",
  user,
  demo=true,cartCount=0,
}) {
  const accountName = user?.name?.trim() || "Account";
  const accountLabel = demo ? (user ? "Your profile" : "Sign in") : accountName;
  const accountHref = demo && !user ? "/account/sign-in/" : "/account/";
  const primaryLinks = [
    ["/shop/", "Shop", "shop"],
    ["/about/", "About Mavora", "about"],
    ["/contact/", "Help & contact", "contact"],
  ].map(([url, text, key]) =>
    `<a href="${url}"${(active === key) ? ' aria-current="page"' : ""}>${text}</a>`,
  ).join("");
  return `<!doctype html><html lang="en" data-type="product" data-motion><head>
    <meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
    <title>${escapeHTML(title ? `Mavora | ${title}` : "Mavora")}</title><meta name="description" content="${escapeHTML(description)}">
    <meta name="page-type" content="product"><meta name="site-kind" content="other"><meta name="theme-color" content="#f8f7f3">
    <meta property="og:title" content="Mavora"><meta property="og:description" content="${escapeHTML(description)}"><meta property="og:type" content="website"><meta property="og:image" content="${escapeHTML(image)}"><meta name="twitter:card" content="summary_large_image">
    <!-- Add an absolute canonical URL and social image URL after the deployment domain is confirmed. -->
    <link rel="icon" href="/favicon.svg" type="image/svg+xml"><link rel="preload" href="/fonts/manrope-variable.ttf" as="font" type="font/ttf" crossorigin>
    <link rel="stylesheet" href="/styles/site.css"><link rel="stylesheet" href="/styles/experience.css"><link rel="stylesheet" href="/styles/catalog.css"><script src="/scripts/theme-init.js"></script><script type="module" src="/scripts/app.js"></script>
  </head><body class="${pageClass}"><a class="skip-link" href="#main">Skip to content</a>
    <header class="site-header"><div class="wrap header-inner">${brandLink}
      <nav class="primary-nav" aria-label="Main">${primaryLinks}</nav>
      <div class="header-actions"><nav class="commerce-access" aria-label="Shop access">${demo?`<a href="/wishlist/" aria-label="Wishlist"${active==="wishlist"?' aria-current="page"':""}>${icon("heart")}<span>Wishlist</span></a>`:""}<a href="/cart/" aria-label="Cart${demo ? ` ${cartCount} items` : ""}"${active === "cart" ? ' aria-current="page"' : ""}>${icon("bag")}<span>Cart</span> ${demo?`<b data-cart-count>${cartCount}</b>`:""}</a><a href="${accountHref}" aria-label="${escapeHTML(accountLabel)}" title="${escapeHTML(user ? accountName : accountLabel)}"${active === "account" ? ' aria-current="page"' : ""}>${icon("user")}<span>${escapeHTML(accountLabel)}</span></a></nav><button class="icon-button theme-toggle" aria-label="Switch to dark theme" hidden>${icon("moon")}</button></div>
    </div></header>
    <main id="main" tabindex="-1"><div class="site-content">${content}</div></main>
    <footer class="site-footer"><div class="wrap"><div class="footer-top"><div>${brandLink}<p>A good find.<br>For every day.</p></div><div class="footer-links"><nav class="footer-primary" aria-label="Footer"><h2>Mavora</h2>${primaryLinks}</nav><div><h2>Shopping</h2><a href="/#categories">Explore categories</a>${demo?"":'<a href="/account/">Your account</a>'}<a href="/wishlist/">Wishlist</a><a href="/cart/">Your cart</a><a href="/account/orders/">${demo?"Demo orders":"Your orders"}</a></div></div></div><div class="footer-bottom"><span>© 2026 Mavora</span><span>${demo?"Demo catalog from ReactBD · Photography from Pexels and product suppliers":"Product data and images from Route"}</span><a href="/privacy/">Privacy</a></div></div></footer>
  ${demo ? '<script type="module" src="/scripts/discovery.js"></script>' : ""}</body></html>`;
}
