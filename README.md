# Mavora

A responsive laptop discovery and buying-guide website, rebranded using the [rebranding report](docs/rebranding-report.md). The user confirmed Mavora, English and the clear technology visual direction.

## Run locally

Requires Node.js 22 or newer. The sample catalog needs no production dependencies or API credentials. Live device specifications require a TechSpecs API ID/key pair in `.env.local`, as described below.

```powershell
npm install
npm run dev
```

Open the URL printed in the terminal (normally [Mavora](http://127.0.0.1:8765/)). If port 8765 is busy, the server tries the next available port, up to 8785. To require a specific port in PowerShell, set `$env:PORT = "9000"` before running `npm run dev`; an occupied explicit port reports an error. The server builds on startup. Run `npm run build` after source edits to update the running preview.

Every page shares the header and footer. Search and category navigation appear on Browse-related pages. Choose **Browse** to open `/browse/` with 100 laptop records, displayed 12 per page. **Laptops** and **Mobile phones** each open their 100-product collection across 9 pages; the section links stay in the same order everywhere. **Live laptop specs** opens the separate TechSpecs workspace at `/laptops/`. Existing page URLs remain available, and phone shortlists retain their comparison context.

**Search all devices** responds to typing and searches all 200 sample records. It returns every match whose model name, brand or brand-plus-model starts with the input, ignoring case and repeated whitespace. Results support Arrow Up/Down, Tab and Escape. Submit to open `/search/`, with filters, sorting, reloadable URLs and the same prefix matching. The Node server also renders these search results without JavaScript; static hosting requires JavaScript to apply query filters. Sample catalog searches use the same matcher. Live specification searches remain explicit API requests; each provider page is filtered by prefix, with page-specific counts and provider pagination retained. No whole-provider-catalog completeness is implied.

**Primary navigation:** Browse, About Mavora, and Help & contact appear in that order in the header and footer on every page. All three stay visible on mobile and work without JavaScript. Category tabs and device tools are secondary links within Browse. Current-page indicators cover both the static pages and server-rendered device/search pages. Restart `npm run dev` after changing server-side templates; rebuilding alone only updates generated files.

## Build and deploy

### Route shop

Open `/shop/` on the Node server for Route products, categories, brands, price filters, sorting, 12-product pages, details and paginated reviews. Keyword search is implemented but defaults off: the 10 December 2026 live API returned zero matches even for the exact known title `Woman Shawl`. The page explains this limitation. Enable `ROUTE_KEYWORD_SEARCH_ENABLED=true` only after verifying that provider keyword matching works. The API currently has a broader retail taxonomy: 56 products and an empty Mobiles category. Laptop inventory could not be established through the broken keyword endpoint. The sample device catalogs and TechSpecs remain separate. Product responses do not identify currency: prices display **currency unconfirmed** until the operator verifies and sets `ROUTE_CURRENCY`.

See [the contract matrix and release gates](docs/route-api-contracts.md). No designated provider test account was supplied. Account, wishlist, addresses, recovery, v2 cart/coupons, review mutations, cash orders, online redirect/return and order-history implementations are tested against injected mocks. This does **not** verify live ownership, v2/v1 compatibility, provider idempotency, payment mode or purchase behavior.

Copy the commerce options in `.env.example` into your local environment. Public browsing defaults on. `ROUTE_ACCOUNTS_ENABLED` defaults off and gates sign-in/registration, password recovery, profile, wishlist, addresses, cart and review mutations. Enable it only in a designated test environment until live contracts and privacy checks pass. The additional gates `ROUTE_ORDER_HISTORY_ENABLED`, `ROUTE_CASH_ORDERS_ENABLED` and `ROUTE_ONLINE_CHECKOUT_ENABLED` each default off. Both checkout methods also require enabled accounts, enabled order history and verified currency. Do not enable online checkout until the v2-cart/v1-checkout flow and Stripe destination have been verified end to end. No real purchase is performed by ordinary tests.

All commerce forms use same-origin `/api/commerce/*` actions. Browsing, filters, pagination, authentication and customer forms also work without JavaScript. The browser sees an opaque HttpOnly session cookie and CSRF token; upstream credentials remain under `scripts/`. Comparison remains browser-local and never becomes an account wishlist. Mutations are serialized per session, with duplicate-submit protection. Cart mutations with unknown outcomes require a fresh cart read. An uncertain checkout stays blocked until operator reconciliation; 30-day user/cart claims also prevent resubmission after signing in again. These claims persist with the configured session store. A payment return alone never marks an order paid. This implementation does not claim upstream idempotency or token revocation.

For a production Node server:

```powershell
npm run build
# Set environment through your host's secret/configuration manager:
# APP_ORIGIN=https://your-verified-host (no trailing slash)
# HOST=0.0.0.0 and PORT as required by the host
npm start
```

`npm start` serves prebuilt files and does not rebuild. Production accounts require an HTTPS `APP_ORIGIN`, `COMMERCE_SESSION_FILE` outside served directories on a persistent volume, a private `COMMERCE_SESSION_SECRET` of at least 32 characters, and `COMMERCE_SINGLE_INSTANCE=true`. The built-in AES-GCM encrypted file store supports **one Node process**. Multiple instances require a shared session store injected into `createCommerceHandler`; do not point several processes at one file. Memory sessions are for development only. Keep secrets, persistent files and backups outside `dist/`, `src/` and `public/`. Terminate TLS at the host, use restrictive volume permissions, and set an appropriate origin and host binding. Client IP rate limits use the socket address; a reverse proxy may aggregate clients.

`npm run check:route` performs a small bounded set of **read-only** live checks. `npm run check:route -- --write-fixtures` explicitly refreshes the sanitized public product fixture. Normal unit/browser tests use mocks and do not need Route accounts or payments. Public catalog cache entries are capped at 120 with a one-minute TTL; personal responses use `Cache-Control: no-store`. Shop images are restricted to the approved Route HTTPS origin, with a local unavailable-image fallback.

Static-only deployments show explanatory fallback pages at shop/account/cart/checkout entry routes. They cannot authenticate, send provider mutations or process purchases. Unknown product URLs use the host's normal 404.

### TechSpecs connection setup

The server-side client in `scripts/techspecs.mjs` supports TechSpecs v5 device search and product details. Copy `.env.example` to `.env.local` and supply **both** `TECHSPECS_API_ID` and `TECHSPECS_API_KEY` from TechSpecs Profile → API Keys. The local environment file is ignored by Git and is never copied into the static site.

Run `npm run check:techspecs` to make one laptop search request, or `npm run check:techspecs -- "iPhone 14" Smartphones` for one phone search. This check does not download a catalog or persist provider responses. It reports errors without printing credentials or upstream error bodies.

**Live integration:** open `/devices/` on the Node server, or choose **Find device specs** in the header. Search laptops or phones, navigate result pages, and open an exact configuration to read its specifications. Both category searches and a laptop specification record were verified against the live API. Search responses require a minimum page size of 10. The current account returns no product images; the live view displays device information without substituting unrelated photos. No retailer prices are supplied by this view.

**Tabbed laptops:** `/laptops/` is the main laptop workspace. It retrieves 20 configurations per page, with optional name search. The tested account response exposed 1,000 configurations across 50 pages. Each laptop is a keyboard-accessible tab whose full specification record loads on the same page. **Retrieve all specifications on this page** loads the current page sequentially, skips records already displayed, and stops at the first provider error or quota limit. It can resume without re-requesting successful tabs. **Stop retrieval** stops after the current request. No complete-catalog download or disk cache is created. Live verification retrieved all 20 records on page one, including 114 fields in the first record.

Full laptop records retain every returned field, including empty values, arrays, booleans, metadata and top-level scalar fields. Empty values display as �Not provided.� Missing listing names use a real model name or manufacturer part number from the detail record when available. The older demonstration grid is at `/sample-laptops/`; its detail pages and comparison remain available. Without JavaScript, laptop tab links render the selected specification record through the server.

Requests run on the server and responses use `Cache-Control: no-store`. Search terms are sent to TechSpecs. No provider catalog is downloaded or saved into the repository. Search is submitted explicitly, rather than calling the provider on every keystroke. Opening a record or another results page makes a new API call, subject to the account quota. The original sample collections and their comparison tool remain separately labeled demonstration content; TechSpecs configuration IDs are never matched to DummyJSON IDs.

Reference: [search](https://techspecs.readme.io/reference/search-products), [product details](https://techspecs.readme.io/reference/product-detail), [account setup and data-use conditions](https://techspecs.readme.io/reference/getting-started-with-your-api-1). TechSpecs provides launch prices rather than current retailer offers. Product image access depends on the account plan. API credentials require a server-side integration when deploying; they must never be added to a static browser bundle.

### Static site

```powershell
npm run build
```

The live `/laptops/` and `/devices/` views require the Node server and server-side TechSpecs credentials. A static-only deployment of `dist/` serves the sample catalog and disabled live-search pages explaining that requirement. Configure its not-found response to serve `404.html` with HTTP 404. Keep directory index URLs and the generated legacy `19- DynamicPage.html` entry for existing links. Hosting and a domain have not been configured.

## Included experience

- Branded home page with 12 laptops, a laptop catalog and a mobile phones catalog with 100 records each and 12 cards per page, 200 detail pages, device comparison, three buying guides, About, Help and Privacy.
- Instant case-insensitive prefix search across the sample catalog, brand and demo-price filters, sorting, result counts, reset and empty states.
- Filter URLs with reload and browser history support.
- A saved shortlist of up to three laptops or phones, shareable comparison URLs and a differences-only view.
- Light/dark themes, system preference and a saved override.
- Local product images and a self-hosted Manrope variable font.
- Generated product content that remains readable without JavaScript.
- Real laptop and phone configuration search and specification pages at `/devices/`, using TechSpecs from the Node server.
- Demo-price refresh for the separate sample collections, with timeout, retry and saved-data fallback.

## Content and architecture

`src/data/products.json` is the normalized build input. It records stable IDs, category, slugs, model descriptions, image dimensions and provenance, source URLs, retrieval date and explicit unknown specifications. `src/data/products-api.json` and `src/data/phones-api.json` retain the DummyJSON source snapshots. `scripts/import-catalog.mjs` refreshes the original laptop records while preserving the added models and authored descriptions. `scripts/expand-catalog.mjs` reproduces the expanded collection and optimized images using public sources; it requires network access and installed Edge. `src/data/model-references.json` links phone descriptions to manufacturer specifications or model references.

`src/templates/` contains shared components and pages. `src/styles/site.css` defines the visual system. Native modules in `src/scripts/` provide API validation, search, URL state, themes and comparison. `scripts/build.mjs` validates data and generates the sample pages and explicit static-host shop fallbacks, including both collections, compatibility and 404 entries. `scripts/serve.mjs` serves generated files from `dist/`, handles live laptop and device routes, and returns real 404s.

The price-update APIs are `https://dummyjson.com/products/category/laptops?limit=12` and `https://dummyjson.com/products/category/smartphones?limit=0`. Each collection requests its own category; comparison requests both. Only validated updates for known IDs whose original source is the matching DummyJSON record are used. The seven additional laptop prices are illustrative and cannot be overwritten by an unrelated API ID. Failed requests leave the saved collection usable. Local storage holds only theme and shortlist preferences (shop credentials stay server-side); unavailable storage does not prevent use.

This is a demonstration buying guide with real model names and model-specific descriptions. Prices are demo values with unconfirmed currency, rather than live retailer offers. Exact configurations are unverified; missing specifications remain “Not provided.” Many products are earlier-generation devices. Additional laptop images come from Apple Newsroom and Notebookcheck, with original URLs recorded in `public/images/provenance.json`; review publication permissions before public launch. Reviews, stock, discounts and checkout are excluded from the sample guide. The separate Route shop uses provider records, with authenticated and purchase features gated as described above.

Before a real public catalog launch, supply verified configurations and currency, review prices and image permissions, configure a domain and contact destination, and update hosting/privacy details. Canonical and absolute social URLs depend on the deployment domain.

## Verification

```powershell
npm test
npm run test:browser
npm run capture
```

Browser tests and captures use installed Microsoft Edge through Playwright. Adjust `channel` in `playwright.config.mjs` and `scripts/capture.mjs` for another installed Chromium browser.

Unit and HTTP tests cover TechSpecs credentials, query validation, response mapping, error redaction, quota failures, non-cached responses, collection size, distinct models, multiple models per brand, local images, filtering/sorting, URL state, selection bounds, publication validation, API failures and server behavior. Browser scenarios cover the live device form, synthetic specification records, quota recovery, responsive light/dark themes, both sample collections, phone search and filters, cross-category comparisons, galleries, navigation, persistence, JavaScript-disabled content, blocked storage, recovery, all public links, loaded images and accessibility. The route matrix checks widths 320, 390, 768, 1024 and 1440; axe checks WCAG A/AA rules at its mobile scan width.

See [implementation and verification notes](docs/rebranding-implementation.md), [design system](DESIGN.md), and [screenshots](docs/verification/). The original proposal remains unchanged for historical context.

### Catalog pagination and imported records

Each category has 9 pages: 12 cards on pages 1–8 and 4 on page 9. Numbered links, Previous and Next keep each category in its own URL. Search, filters and sorting apply before pagination and reset to page 1. Browser history and reload preserve the current page; shortlists persist across pages. Both category catalogs and `/search/` paginate without JavaScript on the Node server. Static hosting requires JavaScript for query-based navigation.

The expanded records come from [the laptop dataset](https://github.com/alexeygrigorev/datasets/blob/master/laptops.csv) and [the historical GSMArena dataset](https://github.com/foykes/gsm-arena-dataset). Imported prices are historical demo values with unconfirmed currency. Additional laptop photos are labeled illustrative references; added phone images come from the phone dataset. Source URLs are retained on each record and image. `python scripts/expand-to-100.py` reproduces the expansion with network access.
