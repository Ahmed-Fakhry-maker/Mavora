import { browseNavigation } from "./browse.mjs";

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
    arrow: '<path d="M4 12h15m-6-6 6 6-6 6"/>',
    search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/>',
    compare: '<path d="M5 7h14M5 17h14M8 4 5 7l3 3m8 4 3 3-3 3"/>',
    moon: '<path d="M20.5 13A8.5 8.5 0 0 1 11 3.5 8.5 8.5 0 1 0 20.5 13Z"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    check: '<path d="m5 12 4 4L19 6"/>',
    close: '<path d="m6 6 12 12M6 18 18 6"/>',
    menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
    book: '<path d="M12 5v15M3 4c4-1 6 0 9 2 3-2 5-3 9-2v14c-4-1-6 0-9 2-3-2-5-3-9-2Z"/>',
    filter: '<path d="M4 6h16M7 12h10m-7 6h4"/>',
    laptop:
      '<rect x="5" y="4" width="14" height="12" rx="1"/><path d="m5 16-3 4h20l-3-4M9 20h6"/>',
  };
  return `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name] || paths.arrow}</svg>`;
};
export const logo = `<span class="brand-mark" aria-hidden="true"><svg viewBox="0 0 28 24" fill="none"><path d="m2 21 6-18 6 12 6-12 6 18" stroke="currentColor" stroke-width="3" stroke-linejoin="round"/></svg></span><span>Mavora<span class="brand-period">.</span></span>`;
export const amount = (product) =>
  new Intl.NumberFormat("en", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(product.priceAmount);
export const productPath = (product) => `/${product.category || "laptops"}/${product.slug}/`;
export function picture(
  product,
  { index = product.coverIndex || 0, priority = false, className = "", showNote = false } = {},
) {
  const image = product.images[index];
  return `<img class="${className}" src="${image.src}" alt="${escapeHTML(image.alt)}" width="${image.width}" height="${image.height}" ${priority ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async">${product.illustrativeImage && (showNote || className === "detail-image") ? '<span class="product-image-note">Illustrative image</span>' : ""}`;
}
export function card(product) {
  const label = product.category === "mobile-phones" ? "phone" : "laptop";
  return `<article class="product-card" data-product-id="${product.id}" data-brand="${escapeHTML(product.brand)}">
    <a class="product-image" href="${productPath(product)}" tabindex="-1" aria-hidden="true">${picture(product, { showNote: true })}</a>
    <div class="product-info"><span class="product-brand">${escapeHTML(product.brand)}</span><h3><a href="${productPath(product)}">${escapeHTML(product.name)}</a></h3><p class="product-description">${escapeHTML(product.description)}</p>
    <div class="product-price"><strong data-price-id="${product.id}">${amount(product)}</strong><span>Demo price · currency unconfirmed</span></div>
    <div class="product-actions"><a class="detail-link" href="${productPath(product)}">View ${label} ${icon("arrow")}</a><button class="compare-add" data-add="${product.id}" aria-label="Add ${escapeHTML(product.name)} to comparison" aria-pressed="false" hidden>${icon("plus")}<span>Compare</span></button></div></div>
  </article>`;
}
export function layout({
  title,
  description,
  content,
  active = "",
  pageClass = "",
  browseCategory = active === "mobile-phones" ? "mobile-phones" : "laptops",
  browseSection = ({ laptops: "configurations", "mobile-phones": "collection", devices: "specifications", guides: "guides", compare: "compare" })[active],
  image = "/images/laptops/78-1.webp",
}) {
  const inBrowse = Boolean(browseSection) || active === "browse";
  const primaryLinks = [
    ["/browse/", "Browse", "browse"],
    ["/about/", "About Mavora", "about"],
    ["/contact/", "Help & contact", "contact"],
  ].map(([url, text, key]) =>
    `<a href="${url}"${(key === "browse" ? inBrowse : active === key) ? ' aria-current="page"' : ""}>${text}</a>`,
  ).join("");
  return `<!doctype html><html lang="en" data-type="product" data-motion><head>
    <meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
    <title>${escapeHTML(title)} | Mavora</title><meta name="description" content="${escapeHTML(description)}">
    <meta name="page-type" content="product"><meta name="site-kind" content="tech"><meta name="theme-color" content="#f7f8fa">
    <meta property="og:title" content="${escapeHTML(title)} | Mavora"><meta property="og:description" content="${escapeHTML(description)}"><meta property="og:type" content="website"><meta property="og:image" content="${image}"><meta name="twitter:card" content="summary_large_image">
    <!-- Add an absolute canonical URL and social image URL after the deployment domain is confirmed. -->
    <link rel="icon" href="/favicon.svg" type="image/svg+xml"><link rel="preload" href="/fonts/manrope-variable.ttf" as="font" type="font/ttf" crossorigin>
    <link rel="stylesheet" href="/styles/site.css"><script src="/scripts/theme-init.js"></script><script type="module" src="/scripts/app.js"></script>
  </head><body class="${pageClass}"><a class="skip-link" href="#main">Skip to content</a>
    <header class="site-header"><div class="wrap header-inner"><a class="brand" href="/" aria-label="Mavora home">${logo}</a>
      <nav class="primary-nav" aria-label="Main">${primaryLinks}</nav>
      <div class="header-actions"><nav class="commerce-access" aria-label="Shop access"><a href="/shop/"${active === "shop" ? ' aria-current="page"' : ""}>Shop</a><a href="/account/"${active === "account" ? ' aria-current="page"' : ""}>Account</a></nav><button class="icon-button theme-toggle" aria-label="Switch to dark theme" hidden>${icon("moon")}</button><a class="text-link header-cta" href="/devices/?category=${browseCategory === "mobile-phones" ? "Smartphones" : "Laptops"}">Find device specs ${icon("arrow")}</a></div>
    </div></header>
    <main id="main" tabindex="-1">${inBrowse ? browseNavigation(browseCategory, browseSection) : ""}<div class="site-content">${content}</div></main>
    <footer class="site-footer"><div class="wrap"><div class="footer-top"><div><a class="brand" href="/" aria-label="Mavora home">${logo}</a><p>A little clarity.<br>A better device decision.</p></div><div class="footer-links"><nav class="footer-primary" aria-label="Footer"><h2>Mavora</h2>${primaryLinks}</nav><div><h2>Device tools</h2><a href="/laptops/">All laptops</a><a href="/mobile-phones/">Mobile phones</a><a href="/compare/">Compare devices</a><a href="/guides/">Buying guides</a><a href="/devices/">Find device specs</a><a href="/shop/">Route shop</a><a href="/account/">Shop account</a></div></div></div><div class="footer-bottom"><span>© 2026 Mavora</span><span>Sample device guide &amp; separate Route shop. Purchasing depends on server configuration.</span><a href="/privacy/">Privacy</a><a href="https://developer.techspecs.io/">Specs: TechSpecs ${icon("arrow")}</a><a href="https://dummyjson.com/docs/products">Sample data: DummyJSON ${icon("arrow")}</a><span>Shop data and images: Route. Additional model images: Apple Newsroom &amp; Notebookcheck</span></div></div></footer>
    <aside class="shortlist-bar" aria-label="Device shortlist" hidden><div class="shortlist-items"></div><div class="shortlist-actions"><button class="text-button" data-clear-shortlist>Clear</button><a class="button" data-compare-link href="/compare/">Compare <span data-compare-count>0</span> ${icon("arrow")}</a></div></aside><p class="toast" role="status" aria-live="polite" hidden></p>
  </body></html>`;
}
