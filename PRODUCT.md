# Mavora

Mavora is an English-language retail storefront. The current user request is to use the new Route API and fit the website to its categories. This replaces the earlier laptop-focused main experience while preserving its tools in a device guide archive.

The confirmed redesign prioritizes shopping and retains Mavora blue. The main shopper path is home → Shop → category and filters → product results → product detail → category, with account, cart and checkout available when enabled. Homepage category links enter Shop with that category selected. The category directory, product gallery, help topics and unavailable-service states keep that path clear across screen sizes.

The primary pages are **Shop**, **About Mavora**, and **Help & contact**, in that order in the shared header and footer. All three remain visible on phones without JavaScript. The header provides cart and account access. The homepage introduces the broader collection through actual category photography, all returned categories and six Route products. Shop opens `/shop/`; legacy `/browse/` links redirect there with their query parameters intact.

## Current catalog

Use the categories returned by `/api/v1/categories`, including their IDs, names and approved image URLs. Do not hardcode category IDs, product counts or inventory. The current API taxonomy includes Music, Men's Fashion, Women's Fashion, SuperMarket, Baby & Toys, Home, Books, Beauty & Health, Mobiles and Electronics. Empty categories stay discoverable and display a clear empty state rather than unrelated products.

Shop supports category, brand and price filters, provider sorting and 12-product pages. Category links reset other filters and pagination; filter submissions reset pagination. Product pages link back to their own category. Native server-rendered links and forms work without JavaScript. Public data is cached for up to one minute in a bounded server cache. A provider error displays recovery options and never silently substitutes sample data.

Route records use string IDs tagged with `provider: "route"`. Prices, descriptions, images, stock and ratings come from Route. Currency stays unconfirmed unless the operator configures a verified currency. Keyword search defaults off because live provider matching was unreliable. Do not imply verified delivery, returns, discounts, specifications or purchase capabilities absent from provider responses and server configuration.

## Identity and implementation

Preserve Manrope, the existing blue accent, shared content edges, rounded controls and light/dark tokens. Category photography and product imagery must come from approved Route HTTPS URLs; failed or unapproved images use the local unavailable-image fallback. Use semantic HTML, native JavaScript modules and shared templates. Check narrow screens, contrast, keyboard focus, empty states and no-JavaScript navigation.

The live storefront requires the Node server. Static builds show explicit server-required entry pages. No domain, production hosting, analytics or direct contact destination has been configured.

## Accounts and purchasing

Accounts, registration, recovery, profile updates, wishlist, addresses, cart and reviews remain behind the existing accounts gate, default off. Order history, cash ordering and online checkout have separate gates, default off. Checkout also requires accounts, enabled order history and verified currency. No live authenticated contracts or purchases have been verified; injected mock tests do not establish those guarantees.

Use opaque HttpOnly session cookies, CSRF/origin validation and server-side upstream tokens. Production requires HTTPS, encrypted persistent sessions on a single-process persistent volume or an injected shared store. Unknown checkout outcomes remain blocked pending reconciliation. Tokens, passwords and private account data must never enter static files or browser storage.

## Device guide archive

Preserve 100 sample laptops, 100 sample phones, 12-card pagination, descriptions, galleries and comparison shortlists of up to three devices. `/sample-laptops/`, `/mobile-phones/`, `/browse/mobile-phones/`, `/compare/`, `/guides/`, `/sample-search/` and legacy `/search/` remain available. Device archive category navigation uses `/sample-laptops/`, keeping retail discovery at `/shop/`.

DummyJSON sample prices remain illustrative with unconfirmed currency. Additional historical records and imagery retain provenance from the laptop and GSMArena datasets, Apple Newsroom and Notebookcheck. Model families are not verified purchasable configurations. Do not mix these IDs, prices or specifications with Route records.

TechSpecs v5 search and complete specifications remain at `/devices/` and `/laptops/`. Credentials and requests stay server-side; responses are transient and account quotas apply. No retailer prices or product images are supplied by the current account. Shopping pages must not fetch the archived device catalog, refresh DummyJSON prices or display a saved sample shortlist.
