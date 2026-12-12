# Mavora

Mavora is a responsive demo store backed by [ReactBD Fake Store API](https://fakestoreapi.reactbd.com/). Run it with Node.js 22.12+ and npm.

```powershell
npm ci
npm run dev
```

Open the URL printed in the terminal, normally http://127.0.0.1:8765/. For a prebuilt server run `npm run build` and then `npm start` behind HTTPS. The shop uses server-rendered pages and native forms. Static hosting alone cannot run the catalog or cart.

## Catalog

The server fetches `categories`, `products`, `amazonproducts` and `walmartproducts` from https://fakestoreapi.noksha.dev/api. It starts from the bundled ReactBD snapshot in `src/data/reactbd.json` and refreshes in the background on demand every five minutes. A failed refresh preserves the last complete catalog and retries after a minute. The snapshot contains only public product and category data. No user or payment feeds are used.

Product IDs include their source, such as `products-1`, `amazon-1` and `walmart-101`. The provider uses inconsistent free-text categories. The rules in `scripts/reactbd.mjs` group products into the supplied hierarchy, adding kids’ clothing and jewelry. Each parent includes its descendants. Empty categories are hidden. Search, filtering and sorting use the combined catalog and the current selling price.

The public API lives under `/api/commerce/`. Use `products`, `products/<id>`, `categories` and `brands`. A sample query is `/api/commerce/products?category=electronics&keyword=canon&sort=price`. Other filters include `min`, `max`, `brand`, `page` and `limit` (1–50). The default is 12 products per page.

The cached photos in `public/images/catalog` come from the snapshot's Pexels and ImgBB links and the original Amazon image IDs via the Amazon media CDN. Some supplied photography is illustrative. Unusable photos receive a labeled category image. Verify rights, accuracy and currency before using assets or amounts commercially.

## Demo shopping

The cart, wishlist and last ten demo orders belong to an eight-hour server session. No account, real payment, shipping, or external writes are supported. Mavora validates sizes, quantities and checkout totals on the server. The previous Route integration is retained for explicitly injected clients and regression tests only. Old Route settings cannot activate it on the running site.

See `.env.example` for options. USD is a configurable display convention for the sample amounts, without conversion. For a different host, set `APP_ORIGIN` to the browser origin. Sessions are in memory by default. Optional encrypted file storage requires one server process and a private secret outside served folders.

## Verification

The first real-checkout backend milestone is available as isolated repository and service modules. See [checkout foundation](docs/checkout-foundation.md) for contracts, deployment requirements and remaining integration work. The running storefront still uses demo checkout.

- `npm test` runs catalog, session, server and legacy commerce tests.
- `npm run test:browser` uses Microsoft Edge through Playwright. Set `MAVORA_TEST_URL` to test a running server.
- `npm run check:catalog` checks the four live feeds and reports department totals.
