import { card, picture, icon, amount, escapeHTML } from "./components.mjs";
import { paginateProducts, catalogStatus } from "../scripts/search.js";
import { paginationLinks } from "../scripts/pagination.js";

export const guides = [
  {
    slug: "choose-a-laptop",
    title: "Start with what you do.",
    category: "The buying checklist",
    minutes: 5,
    intro:
      "A laptop is easier to choose when you begin with the work it needs to do.",
    sections: [
      [
        "Write down your everyday tasks",
        "List the apps you use, how often you carry your laptop, and whether you work at a desk or away from a power outlet. Check the published system requirements for the software you depend on.",
      ],
      [
        "Set a complete budget",
        "Include the laptop, any required software, adapters and accessories. Compare the exact configuration, currency and total price from each retailer. Demonstration prices on Mavora are not purchase offers.",
      ],
      [
        "Check the exact configuration",
        "A model name can cover several configurations. Confirm the processor, memory, storage and display on the manufacturer’s specification sheet. Do not assume that two laptops with the same name have the same parts.",
      ],
      [
        "Try the everyday details",
        "If possible, try the keyboard and trackpad, check the ports you need, and look at the screen in lighting similar to your workspace. Confirm the retailer’s return terms before ordering.",
      ],
    ],
  },
  {
    slug: "understand-laptop-specs",
    title: "Make sense of the spec sheet.",
    category: "Laptop essentials",
    minutes: 4,
    intro:
      "Use the specification sheet to ask better questions about a particular configuration.",
    sections: [
      [
        "Processor and graphics",
        "Check the exact processor and graphics model against the requirements of your applications. Brand names alone cannot tell you how a configuration will perform. Look for independent testing of the same configuration and workload.",
      ],
      [
        "Memory and storage",
        "Check the memory requirements for your applications and the space your files need. Confirm whether memory or storage can be replaced or upgraded; this varies by model.",
      ],
      [
        "Display and connections",
        "Consider screen size, resolution and the connections your monitor and accessories require. If your work depends on color, check measured display coverage and accuracy for the exact panel.",
      ],
      [
        "Battery and portability",
        "Compare the laptop’s confirmed weight and charger size. Battery results depend on workload, brightness and settings, so read how each test was performed.",
      ],
    ],
  },
  {
    slug: "compare-laptops",
    title: "Build a useful shortlist.",
    category: "A clearer comparison",
    minutes: 3,
    intro:
      "Compare a few relevant options using the same information for each one.",
    sections: [
      [
        "Pick up to three candidates",
        "Browse the catalog and use Compare to add a laptop. Open your shortlist to see the products side by side. Mavora keeps the selection in your browser, and its comparison URL can be shared.",
      ],
      [
        "Look for missing information",
        "An unknown specification is a question to resolve before choosing. This demonstration catalog does not include verified configuration details. Mavora shows these as “Not provided” rather than filling them with assumptions.",
      ],
      [
        "Verify before you buy",
        "Use the manufacturer’s product information and a retailer’s current offer to confirm the exact configuration, price, currency, warranty and return terms. Mavora does not sell or accept payment for these laptops.",
      ],
    ],
  },
];

export function guideCards(limit = 3) {
  return `<div class="guide-grid">${guides
    .slice(0, limit)
    .map(
      (guide, index) =>
        `<a class="guide-card" href="/guides/${guide.slug}/"><div class="guide-art art-${index}" aria-hidden="true">${index === 0 ? `<div class="check-sheet"><span>${icon("check")} Your everyday apps</span><span>${icon("check")} Your budget</span><span>${icon("check")} Your next laptop</span></div>` : index === 1 ? '<div class="spec-art"><span>CPU</span><span>RAM</span><span>SSD</span><i></i><i></i><i></i></div>' : `<div class="compare-art">${icon("laptop")}${icon("compare")}${icon("laptop")}</div>`}</div><div class="guide-meta"><span>${guide.category}</span><span>${guide.minutes} min read</span></div><h3>${guide.title} ${icon("arrow")}</h3></a>`,
    )
    .join("")}</div>`;
}

export function home(products) {
  products = products.slice(0, 12);
  const hero = products.find((product) => product.id === 78);
  return `<section class="home-hero"><div class="wrap hero-grid"><div class="hero-copy" data-enter><h1>Find the laptop<br>for <span>your everyday.</span></h1><p>For the work you do. The things you make.<br class="desktop-break"> And everything in between.</p><div class="button-row"><a class="button" href="/laptops/">Browse laptops ${icon("arrow")}</a><a class="text-link" href="/guides/choose-a-laptop/">Find your starting point ${icon("arrow")}</a></div><div class="hero-note">${icon("compare")} Compare up to 3 laptops, side by side.</div></div><div class="hero-stage" data-enter>${picture(hero, { priority: true, className: "hero-laptop" })}<a class="hero-product" href="/laptops/${hero.slug}/"><span><small>In the collection</small><strong>Apple MacBook Pro 14</strong></span><span class="round-arrow">${icon("arrow")}</span></a><span class="stage-word" aria-hidden="true">Made for<br>your next.</span></div></div></section>
    <div class="brand-strip"><div class="wrap"><p>A closer look at the brands you know.</p><div class="brand-names"><a href="/sample-laptops/?brand=Apple">Apple</a><a href="/sample-laptops/?brand=Asus">ASUS</a><a href="/sample-laptops/?brand=Huawei">HUAWEI</a><a href="/sample-laptops/?brand=Lenovo">Lenovo</a><a href="/sample-laptops/?brand=Dell">DELL</a></div></div></div>
    <section class="section wrap"><div class="section-heading"><div><h2>Your next laptop starts here.</h2><p>Get to know the collection. Keep your favorites side by side.</p></div><a class="text-link" href="/laptops/">View all laptops ${icon("arrow")}</a></div><div class="product-grid">${products.map(card).join("")}</div><p class="data-note">12 featured laptops from a collection of 100. Demo prices are illustrative; currency and exact configurations are unconfirmed.</p></section>
    <section class="phone-invitation"><div class="wrap section-heading"><div><h2>Looking for your next phone?</h2><p>100 mobile phones. Browse 12 models at a time.</p></div><a class="button" href="/mobile-phones/">Browse mobile phones ${icon("arrow")}</a></div></section>
    <section class="compare-section"><div class="wrap compare-grid"><div><h2>Less tab switching.<br>More perspective.</h2><p>Put up to three laptops in one view. See what’s available, spot what’s missing, and keep your shortlist together.</p><a class="button button-light" href="/compare/">Compare laptops ${icon("arrow")}</a></div><div class="comparison-preview"><div class="preview-toolbar"><span>${icon("compare")} Your shortlist</span><span>2 of 3</span></div><div class="preview-products">${[products[0], products[4]].map((product) => `<div>${picture(product, { index: 1 })}<strong>${product.name}</strong><span>${product.brand}</span></div>`).join("")}</div><div class="preview-row"><span>Demo price</span><strong>${amount(products[0])}</strong><strong>${amount(products[4])}</strong></div><div class="preview-row"><span>Configuration</span><span>Not provided</span><span>Not provided</span></div><a href="/compare/?ids=78,82" class="preview-link">Open this comparison ${icon("arrow")}</a></div></div></section>
    <section class="section wrap"><div class="section-heading"><div><h2>A little knowledge goes a long way.</h2><p>Practical reading for a decision you’ll use every day.</p></div><a class="text-link" href="/guides/">All buying guides ${icon("arrow")}</a></div>${guideCards()}</section>`;
}

export function catalog(products, category = "laptops", catalogRoute = `/${category}/`, state = null) {
  const phones = category === "mobile-phones";
  const all = category === "all";
  const noun = all ? "devices" : phones ? "phones" : "laptops";
  const heading = all ? "Search laptops and phones." : phones ? "Mobile phones, with a little clarity." : "Laptops, with a little clarity.";
  const budgets = phones ? [300, 500, 1000] : [1000, 1500, 1800];
  const result = paginateProducts(products, state || {});
  const { matches, items } = result;
  const ids = new Set(items.map(product => product.id));
  const renderedCards = [...items, ...products.filter(product => !ids.has(product.id))]
    .map(product => ids.has(product.id) ? card(product) : card(product).replace('<article ', '<article hidden ')).join("");
  const selected = (key, value) => state?.[key] === String(value) ? " selected" : "";
  return `<section class="catalog-page wrap"><div class="page-heading"><div><h1>${heading}</h1><p>${phones ? "Compare familiar models, camera features and everyday designs." : "Find a familiar brand. Take a closer look. Build your shortlist."}</p></div><span class="collection-count">${products.length} ${noun} in the collection</span></div>
    <form class="catalog-toolbar" data-category="${category}" data-noun="${noun}" action="${catalogRoute}" method="get" role="search" aria-label="Filter collection"><div class="search-field"><label for="keyboard">Search ${noun}</label><div class="input-with-icon">${icon("search")}<input id="keyboard" name="q" type="search" value="${escapeHTML(state?.q || "")}" maxlength="200" placeholder="Start with a brand or model name" autocomplete="off"></div></div><div class="select-field"><label for="brand-filter">Brand</label><select id="brand-filter" name="brand"><option value="">All brands</option>${[...new Set(products.map(product => product.brand))]
      .map((brand) => `<option${selected("brand", brand)}>${escapeHTML(brand)}</option>`)
      .sort()
      .join(
        "",
      )}</select></div><div class="select-field"><label for="budget-filter">Demo price</label><select id="budget-filter" name="budget"><option value="">Any demo price</option>${budgets.map(value => `<option value="${value}"${selected("budget", value)}>Up to ${value.toLocaleString("en")}</option>`).join("")}</select></div><div class="select-field"><label for="sort-order">Sort by</label><select id="sort-order" name="sort"><option value="">Collection order</option>${[["price-asc", "Price: low to high"], ["price-desc", "Price: high to low"], ["name", "Name: A–Z"]].map(([value, label]) => `<option value="${value}"${selected("sort", value)}>${label}</option>`).join("")}</select></div><noscript><button class="button" type="submit">Apply filters</button><a class="text-link" href="${catalogRoute}">Reset filters</a></noscript></form>
    <div class="results-bar"><p id="catalog-status" role="status" aria-live="polite" tabindex="-1">${catalogStatus(result, noun)}</p><button class="text-button reset-filters" hidden>Reset filters ${icon("close")}</button></div>
    <div class="product-grid" id="laptop-list"${matches.length ? "" : " hidden"}>${renderedCards}</div><div class="empty-state" id="catalog-empty"${matches.length ? " hidden" : ""}>${icon("search")}<h2>No ${noun} found.</h2><p>Try a different name, or reset your filters to see the full collection.</p><button class="button" data-reset hidden>Reset filters ${icon("arrow")}</button><noscript><a class="button" href="${catalogRoute}">Reset filters</a></noscript></div>
    <nav class="catalog-pagination" aria-label="${noun === "devices" ? "Device" : phones ? "Phone" : "Laptop"} pages"${result.totalPages <= 1 ? " hidden" : ""}>${paginationLinks(result, state || {}, catalogRoute)}</nav>
    <div class="catalog-note"><p>About this collection</p><span>Real model names and model-specific descriptions, with demonstration prices rather than live offers. Prices have no confirmed currency. Some models are from earlier generations; check exact configurations and software support before buying. Cards marked “Illustrative image” use a reference photo rather than an exact model photo.</span><div class="api-status"><span data-api-status>Saved collection available offline.</span><button class="text-button" data-refresh hidden>Retry update</button></div></div></section>`;
}

export function productPage(product) {
  const category = product.category || "laptops";
  const categoryName = category === "mobile-phones" ? "Mobile phones" : "Laptops";
  return `<div class="wrap"><nav class="breadcrumbs" aria-label="Breadcrumb"><a href="/">Home</a><span>/</span><a href="${category === "laptops" ? "/sample-laptops/" : "/browse/mobile-phones/"}">${categoryName}</a><span>/</span><span aria-current="page">${escapeHTML(product.name)}</span></nav><section class="product-detail"><div class="product-gallery"><div class="detail-stage">${picture(product, { priority: true, className: "detail-image" })}</div><div class="gallery-thumbs" hidden>${product.images.map((image, index) => `<button data-image="${image.src}" data-alt="${escapeHTML(image.alt)}" aria-label="View ${index + 1} of ${escapeHTML(product.name)}" aria-pressed="${index === (product.coverIndex || 0)}">${picture(product, { index })}</button>`).join("")}</div></div><div class="detail-copy"><p class="product-brand">${product.brand}</p><h1>${escapeHTML(product.name)}</h1><p class="source-label">About this model</p><p class="lead">${escapeHTML(product.description)}</p><div class="detail-price"><strong data-price-id="${product.id}">${amount(product)}</strong><span>Demo price · currency unconfirmed</span></div><button class="button" data-add="${product.id}" aria-pressed="false" hidden>${icon("plus")}<span>Add to comparison</span></button><p class="detail-disclosure">A demonstration record, not a purchase offer. Exact specifications and current pricing need manufacturer or retailer confirmation.</p><a class="text-link" href="${product.modelSource || product.source}">View the model reference ${icon("arrow")}</a></div></section><section class="spec-section"><div><h2>The details matter.</h2><p>Descriptions identify the model family. Exact configuration details are not verified in this demo collection; check the manufacturer’s specification sheet.</p>${category === "laptops" ? `<a class="text-link" href="/guides/understand-laptop-specs/">Read the spec guide ${icon("arrow")}</a>` : `<a class="text-link" href="/mobile-phones/">Browse mobile phones ${icon("arrow")}</a>`}</div><dl class="spec-list">${Object.entries(
    product.specs,
  )
    .map(
      ([key, value]) =>
        `<div><dt>${key}</dt><dd>${escapeHTML(value || "Not provided")}</dd></div>`,
    )
    .join("")}</dl></section></div>`;
}

export const comparePage = `<section class="wrap compare-page"><div class="page-heading"><div><h1>A clearer comparison.</h1><p>Your shortlist, side by side. Up to three devices, one place.</p></div><a class="text-link" href="/laptops/">Add more devices ${icon("plus")}</a></div><div id="comparison-content"><div class="empty-state">${icon("compare")}<h2>Your shortlist starts with a device.</h2><p>Choose Compare on any laptop or phone to add it here. You can select up to three.</p><a class="button" href="/laptops/">Browse laptops ${icon("arrow")}</a></div></div><noscript><p>Enable JavaScript to create a comparison. You can read all product details in the <a href="/laptops/">laptop catalog</a>.</p></noscript></section>`;

export const guideHub = `<section class="section wrap guide-hub"><div class="page-heading"><div><h1>Know what to look for.</h1><p>Start with your needs. Understand the details. Choose with more context.</p></div></div>${guideCards()}</section>`;
export function guidePage(guide) {
  return `<div class="wrap"><nav class="breadcrumbs" aria-label="Breadcrumb"><a href="/">Home</a><span>/</span><a href="/guides/">Buying guides</a></nav><article class="article"><div class="article-header"><div class="guide-meta"><span>${guide.category}</span><span>${guide.minutes} min read</span></div><h1>${guide.title}</h1><p class="lead">${guide.intro}</p></div><div class="article-body">${guide.sections.map(([title, text]) => `<section><h2>${title}</h2><p>${text}</p></section>`).join("")}<a class="button" href="/laptops/">Browse laptops ${icon("arrow")}</a></div></article></div>`;
}
export function infoPage(type) {
  const info = {
    about: [
      "A good find for every day.",
      "Explore fashion, electronics, home essentials and more, all organized around the categories in our current collection.",
      "<h2>Start with what you need</h2><p>Browse the categories, narrow the collection by brand or price, and open a product for its description, images and available details. Every category and product comes from the Route catalog.</p><h2>A collection that follows the catalog</h2><p>The homepage and Browse page use the provider’s current categories. Some categories may have no products available. We show that clearly so you can explore another part of the collection.</p><h2>Check the details</h2><p>Product descriptions, stock information and ratings are supplied by the provider. Currency is shown only when confirmed. Account and checkout availability depends on which services are enabled.</p>",
    ],
    contact: [
      "A useful place to start.",
      "Find your way around the collection, products and your account.",
      "<h2>How do I find a product?</h2><p>Open <a href='/browse/'>Browse</a>, choose a category, then filter by brand or price. Change the sort order to compare prices or see the newest products. Clear filters to return to the full collection.</p><h2>Why is a category empty?</h2><p>Categories come directly from the catalog, and some currently contain no products. Choose another category or return to all products. Keyword search may be unavailable; category, brand and price filters remain available.</p><h2>Can I place an order?</h2><p>Account, cart and checkout services are available only when enabled. Product browsing remains available while those services are unavailable. Confirm the product details, currency and delivery terms before ordering. A payment return alone does not confirm a paid order.</p><h2>Need more help?</h2><p>A direct Mavora contact channel has not been configured. If a product is missing information, check the brand’s official information before making a decision.</p>",
    ],
    privacy: [
      "Your preferences stay with you.",
      "How Mavora handles your preferences, catalog requests and optional account data.",
      "<h2>Browser storage</h2><p>Mavora stores your theme preference and optional laptop shortlist in local storage on this browser. Shop accounts are optional and separate from these device preferences. Clear your shortlist with the Clear action, and remove site data through your browser settings to erase all saved preferences.</p><h2>Product requests</h2><p>The catalog requests public demonstration product data from DummyJSON. That service receives ordinary connection information, including your IP address. The locally saved collection remains available if the request fails. Product images and fonts are served with this site.</p><h2>Live device specifications</h2><p>When you submit a device search or open a configuration at /devices/, the Mavora server sends your search terms or product ID to TechSpecs. That provider receives the server’s connection information. Credentials stay on the server, and provider responses are not stored in a local catalog. The live view does not include product images or retailer offers.</p><h2>Search and sharing</h2><p>Search terms, filters and comparison IDs appear in page addresses. Anyone you share a link with can see those values. Hosting servers may record ordinary request logs under the hosting provider’s policy.</p><h2>Route shop and accounts</h2><p>Shop searches and selected product IDs are sent from the Mavora server to Route. Shop images load from ecommerce.routemisr.com, which receives ordinary browser connection information. Public catalog responses may be held in a bounded server cache for up to one minute. If accounts are enabled, registration, sign-in, password recovery, wishlist, address, review, cart and order information is sent to Route as needed for the action you submit. Passwords and reset codes are never placed in URLs or stored in the session. A necessary HttpOnly cookie identifies your server-side session, which expires after eight hours. Upstream tokens remain on the server. Production sessions use encrypted persistent storage; local development may use memory. Signing out removes the local session; it does not revoke the provider token. Payment destinations are checked before redirecting, and payment state comes from provider order history. The operator must confirm provider privacy guarantees before enabling order history or production purchases.</p><h2>No tracking or contact submissions configured</h2><p>This implementation has no analytics, advertising, tracking cookies or contact submissions. Before a public launch, the operator should update this page with its identity, contact details and hosting practices.</p>",
    ],
  }[type];
  const parts = [...info[2].matchAll(/<h2>(.*?)<\/h2>([\s\S]*?)(?=<h2>|$)/g)].map(([_, title, content], i) => ({ title, content, id: type === "contact" && i === 2 ? "orders" : `topic-${i + 1}` }));
  return {
    title: info[0],
    active: type,
    content: `<section class="wrap information-page"><header class="information-heading"><h1>${info[0]}</h1><p class="lead">${info[1]}</p></header><div class="information-layout"><nav class="information-nav" aria-label="On this page"><h2>${type === "contact" ? "Find an answer" : "On this page"}</h2>${parts.map(p => `<a href="#${p.id}">${p.title}</a>`).join("")}<a href="/browse/">Browse the collection ${icon("arrow")}</a>${type !== "contact" ? `<a href="/contact/">Get shopping help ${icon("arrow")}</a>` : ""}</nav><div class="information-body">${parts.map((p, i) => type === "contact" ? `<details class="help-answer" id="${p.id}"${i === 0 ? " open" : ""}><summary><h2>${p.title}</h2>${icon("disclosure")}</summary><div>${p.content}</div></details>` : `<section id="${p.id}"><h2>${p.title}</h2>${p.content}</section>`).join("")}<a class="button" href="/browse/">Browse products ${icon("arrow")}</a></div></div></section>`,
  };
}
