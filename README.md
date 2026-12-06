# Mavora

A responsive laptop discovery and buying-guide website, rebranded using the [rebranding report](docs/rebranding-report.md). The user confirmed Mavora, English and the clear technology visual direction.

## Run locally

Requires Node.js 22 or newer. No production dependencies or API credentials are needed.

```powershell
npm install
npm run dev
```

Open the URL printed in the terminal (normally [Mavora](http://127.0.0.1:8765/)). If port 8765 is busy, the server tries the next available port, up to 8785. To require a specific port in PowerShell, set `$env:PORT = "9000"` before running `npm run dev`; an occupied explicit port reports an error. The server builds on startup. Run `npm run build` after source edits to update the running preview.

## Build and deploy

```powershell
npm run build
```

Deploy the contents of `dist/` to a static host. Configure its not-found response to serve `404.html` with HTTP 404. Keep directory index URLs and the generated legacy `19- DynamicPage.html` entry for existing links. Hosting and a domain have not been configured.

## Included experience

- Branded home page with 12 laptops, a laptop catalog and a mobile phones catalog with 12 models each, 24 detail pages, device comparison, three buying guides, About, Help and Privacy.
- Case-insensitive search, brand and demo-price filters, sorting, result counts, reset and empty states.
- Filter URLs with reload and browser history support.
- A saved shortlist of up to three laptops or phones, shareable comparison URLs and a differences-only view.
- Light/dark themes, system preference and a saved override.
- Local product images and a self-hosted Manrope variable font.
- Generated product content that remains readable without JavaScript.
- Demo-price refresh from the existing API, with timeout, retry and saved-data fallback.

## Content and architecture

`src/data/products.json` is the normalized build input. It records stable IDs, category, slugs, model descriptions, image dimensions and provenance, source URLs, retrieval date and explicit unknown specifications. `src/data/products-api.json` and `src/data/phones-api.json` retain the DummyJSON source snapshots. `scripts/import-catalog.mjs` refreshes the original laptop records while preserving the added models and authored descriptions. `scripts/expand-catalog.mjs` reproduces the expanded collection and optimized images using public sources; it requires network access and installed Edge. `src/data/model-references.json` links phone descriptions to manufacturer specifications or model references.

`src/templates/` contains shared components and pages. `src/styles/site.css` defines the visual system. Native modules in `src/scripts/` provide API validation, search, URL state, themes and comparison. `scripts/build.mjs` validates data and generates 37 HTML files, including both collections, compatibility and 404 entries. `scripts/serve.mjs` serves only `dist/` and returns real 404s.

The price-update APIs are `https://dummyjson.com/products/category/laptops?limit=12` and `https://dummyjson.com/products/category/smartphones?limit=0`. Each collection requests its own category; comparison requests both. Only validated updates for known IDs whose original source is the matching DummyJSON record are used. The seven additional laptop prices are illustrative and cannot be overwritten by an unrelated API ID. Failed requests leave the saved collection usable. Local storage holds only theme and shortlist preferences; unavailable storage does not prevent use.

This is a demonstration buying guide with real model names and model-specific descriptions. Prices are demo values with unconfirmed currency, rather than live retailer offers. Exact configurations are unverified; missing specifications remain “Not provided.” Many products are earlier-generation devices. Additional laptop images come from Apple Newsroom and Notebookcheck, with original URLs recorded in `public/images/provenance.json`; review publication permissions before public launch. Reviews, stock, discounts and checkout are excluded.

Before a real public catalog launch, supply verified configurations and currency, review prices and image permissions, configure a domain and contact destination, and update hosting/privacy details. Canonical and absolute social URLs depend on the deployment domain.

## Verification

```powershell
npm test
npm run test:browser
npm run capture
```

Browser tests and captures use installed Microsoft Edge through Playwright. Adjust `channel` in `playwright.config.mjs` and `scripts/capture.mjs` for another installed Chromium browser.

Unit tests cover collection size, distinct models, multiple models per brand, local images, filtering/sorting, URL state, selection bounds, publication validation, API failures and server behavior. Browser scenarios cover both collections, phone search and filters, cross-category comparisons, galleries, navigation, persistence, JavaScript-disabled content, blocked storage, recovery, all public links, loaded images and accessibility. The route matrix checks widths 320, 390, 768, 1024 and 1440; axe checks WCAG A/AA rules at its mobile scan width.

See [implementation and verification notes](docs/rebranding-implementation.md), [design system](DESIGN.md), and [screenshots](docs/verification/). The original proposal remains unchanged for historical context.
