# Mavora

A responsive retail storefront powered by the Route API, using Mavora’s existing Manrope typography, blue accent and light/dark themes.

## Run locally

Requires Node.js 22 or newer. Public product browsing needs no API credentials.

```powershell
npm install
npm run dev
```

Open the URL printed in the terminal (normally http://127.0.0.1:8765/). `npm run dev` watches templates, server code, styles, browser scripts, public assets and `.env.local`; changes automatically rebuild and restart the server. Refresh the page after the restart to see your edits. Development responses disable browser caching. If the port is already occupied, development reports an error instead of silently serving a second copy on another port. Stop the existing server or set `PORT` to use a different port.

The homepage retrieves the current Route categories and six featured products. **Shop** opens `/shop/` with all provider categories, category-specific headings, brand and price filters, sorting and 12 products per page. Category images and IDs come from the API; categories with no inventory show an empty state. Category links reset other filters and pagination. Forms, pagination and product breadcrumbs work without JavaScript. Legacy `/browse/` links redirect to `/shop/` and preserve filters, sorting and pagination.

Primary navigation is **Shop**, **About Mavora**, **Help & contact**. Account and cart links are in the header. About, Help and the footer describe the retail collection. Only Route API categories and products are published. The local laptop/phone archive, comparison, buying guides and separate TechSpecs tools are no longer served. Empty categories stay empty, and provider failures show an error rather than substitute inventory.

## Build and deploy

### Route shop

Open `/shop/` on the Node server for Route products, categories, brands, price filters, sorting, 12-product pages, details and paginated reviews. Keyword search is implemented but defaults off: the 10 December 2026 live API returned zero matches even for the exact known title `Woman Shawl`. The page explains this limitation. Enable `ROUTE_KEYWORD_SEARCH_ENABLED=true` only after verifying that provider keyword matching works. The API currently has a broader retail taxonomy: 56 products and an empty Mobiles category. Laptop inventory could not be established through the broken keyword endpoint. No local laptop or mobile inventory is added to the API catalog. Product responses do not identify currency: prices display **currency unconfirmed** until the operator verifies and sets `ROUTE_CURRENCY`.

See [the contract matrix and release gates](docs/route-api-contracts.md). No designated provider test account was supplied. Account, wishlist, addresses, recovery, v2 cart/coupons, review mutations, cash orders, online redirect/return and order-history implementations are tested against injected mocks. This does **not** verify live ownership, v2/v1 compatibility, provider idempotency, payment mode or purchase behavior.

Copy the commerce options in `.env.example` into your local environment. Public browsing defaults on. `ROUTE_ACCOUNTS_ENABLED` defaults off and gates sign-in/registration, password recovery, profile, wishlist, addresses, cart and review mutations. Enable it only in a designated test environment until live contracts and privacy checks pass. The additional gates `ROUTE_ORDER_HISTORY_ENABLED`, `ROUTE_CASH_ORDERS_ENABLED` and `ROUTE_ONLINE_CHECKOUT_ENABLED` each default off. Both checkout methods also require enabled accounts, enabled order history and verified currency. Do not enable online checkout until the v2-cart/v1-checkout flow and Stripe destination have been verified end to end. No real purchase is performed by ordinary tests.

All commerce forms use same-origin `/api/commerce/*` actions. Browsing, filters, pagination, authentication and customer forms also work without JavaScript. The browser sees an opaque HttpOnly session cookie and CSRF token; upstream credentials remain under `scripts/`. Mutations are serialized per session, with duplicate-submit protection. Cart mutations with unknown outcomes require a fresh cart read. An uncertain checkout stays blocked until operator reconciliation; 30-day user/cart claims also prevent resubmission after signing in again. These claims persist with the configured session store. A payment return alone never marks an order paid. This implementation does not claim upstream idempotency or token revocation.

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

### Static site

`npm run build` generates storefront fallback and support pages. The live catalog requires the Node server. Static hosting cannot retrieve products, authenticate or process purchases; configure HTTP 404 responses with `404.html`.

## Content and architecture

`scripts/shop.mjs` retrieves categories, brands and products through `scripts/route-api.mjs`. Category links and filters use API IDs. Homepage features use the API category order. Product names, images, descriptions, prices and availability come from Route; a local unavailable-image icon is shown when an approved product image cannot load.

`scripts/build.mjs` publishes shared styles, fonts, storefront scripts and support pages. It does not read or publish `src/data/products.json`, sample device images, sample pages or device API scripts. `scripts/serve.mjs` handles commerce routes and serves the built files with real 404s. Legacy laptop and phone page templates, handlers and navigation have been removed. Source datasets and data utilities remain for reference and isolated tests, outside the running application.

## Verification

```powershell
npm run build
npm test
npm run test:browser
```

Unit and HTTP tests cover the Route catalog, API failures, empty categories, accounts and checkout safeguards, and server behavior. Browser tests cover API category navigation with and without JavaScript, retired device routes, themes, help and accessibility. Legacy catalog data and API client unit tests exercise reference utilities only. Browser tests use installed Microsoft Edge.

See [the API contract matrix](docs/route-api-contracts.md) for integration limits and [the storefront update](docs/storefront-api-update.md) for historical verification notes.
