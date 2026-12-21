# Mavora

Mavora is a responsive demo store backed by [ReactBD Fake Store API](https://fakestoreapi.reactbd.com/). Run it with Node.js 24 or later and npm; CI and Vercel use Node.js 24.

```powershell
npm ci
npm run dev
```

Open the URL printed in the terminal, normally http://127.0.0.1:8765/. If that port is occupied, development tries ports 8766–8785 and keeps the selected port through source reloads. Set `PORT` to require a specific port; an occupied explicit port produces an error. For a prebuilt server set `APP_ORIGIN` to the public HTTPS origin, run `npm run build` and then `npm start` behind HTTPS. The production server refuses to start without `APP_ORIGIN`, because forms are accepted only from that origin. The shop uses server-rendered pages and native forms. Static hosting alone cannot run the catalog or cart.

## Vercel deployment

`vercel.json` runs `npm run build:vercel`, which generates `.vercel/output` using Vercel's Build Output API. Assets are served from the CDN; all page and commerce API requests go to the Node.js storefront function. Keep the framework preset set to **Other**, the project root at the repository root, and the Output Directory override disabled. Deploying `public` or `dist` alone cannot run the storefront.

Configure `FIREBASE_API_KEY` and `FIREBASE_PROJECT_ID` in Vercel for account authentication. `APP_ORIGIN` may explicitly set the canonical HTTPS origin; otherwise the function uses Vercel's production domain. Previews accept their deployment URL and branch URL. Do not use a localhost origin in production.

Sessions, profiles, carts and reviews live in PostgreSQL, so every function instance sees the same data. Set `DATABASE_URL` and `CRON_SECRET`, and run `npm run db:migrate` before the first deployment. A production build stops, leaving the current site live, when the database is missing, unreachable or not migrated. There is no fallback to memory, and `COMMERCE_SESSION_FILE` is refused. During a database outage products still load, while carts and accounts report that they are unavailable. See [shared storage](docs/shared-storage.md) for setup, rollout, cleanup, import, backup and restore.

## Catalog

The server fetches `categories`, `products`, `amazonproducts` and `walmartproducts` from https://fakestoreapi.noksha.dev/api. It starts from the bundled ReactBD snapshot in `src/data/reactbd.json` and refreshes in the background on demand every five minutes. A failed refresh preserves the last complete catalog and retries after a minute. Each supplier page may be at most 1 MB. A product is left out if its title is over 200 characters, its description over 5,000, its brand, type or category over 80, it has more than 20 sizes or a size over 30 characters, its price is over 100,000, or any of this text holds control characters. If more than 5% of products are left out, or a category breaks these rules, the whole update is refused. Left-out products are logged by ID. With PostgreSQL, one server refreshes at a time and shares the result. The snapshot contains only public product and category data. No user or payment feeds are used.

Product IDs include their source, such as `products-1`, `amazon-1` and `walmart-101`. The provider uses inconsistent free-text categories. The rules in `scripts/reactbd.mjs` group products into the supplied hierarchy, adding kids’ clothing and jewelry. Each parent includes its descendants. Empty categories are hidden. Search, filtering and sorting use the combined catalog and the current selling price.

The public API lives under `/api/commerce/`. Use `products`, `products/<id>`, `categories` and `brands`. A sample query is `/api/commerce/products?category=electronics&keyword=canon&sort=price`. Other filters include `min`, `max`, `brand`, `size`, `rating` (1–5 minimum provider stars), `availability` (`in-stock` or `out-of-stock`), `page` and `limit` (1–50). The default is 12 products per page. Responses include contextual brand, size, rating and stock facet counts. Unknown stock is excluded from both availability filters.

Search normalizes accents, plural forms and known supplier misspellings, tolerates small typos and prioritizes title matches. `/api/commerce/suggestions?keyword=headphnoes` returns up to five product and three department suggestions. Suggestions support keyboard navigation; native search works without JavaScript.

The cached photos in `public/images/catalog` come from the snapshot's Pexels and ImgBB links and the original Amazon image IDs via the Amazon media CDN. Some supplied photography is illustrative. Unusable photos receive a labeled category image. Verify rights, accuracy and currency before using assets or amounts commercially.

## Demo shopping

Guest shopping belongs to an eight-hour server session. Optional shopper profiles at `/account/` keep shopping across sessions and devices. No real payment or shipping is supported. Account registration creates users in your configured Firebase project. Mavora validates sizes, quantities and checkout totals on the server. Cart quantity changes, removals and totals update inline, with a one-minute, single-use removal undo. A cart holds up to 50 different items; when a guest signs in, guest items beyond that are not added to the profile's cart. Native forms still work without JavaScript. The previous Route integration is retained for explicitly injected clients and regression tests only. Old Route settings cannot activate it on the running site, and the running shop never loads its code.

`scripts/shop.mjs` handles each request: sessions, form checks, limits, locks and errors. The running shop's account actions are in `scripts/shop-accounts.mjs`, its pages, cart, wishlist and reviews in `scripts/shop-shopping.mjs` and `scripts/guest-shop.mjs`, and review moderation in `scripts/shop-moderation.mjs`. The Route integration is in `scripts/route-shop.mjs`, which `shop.mjs` loads only when a Route client is injected without a catalog.

Use `/shop/compare/` to compare up to three active catalog products, `/shop/finder/` for department, use, budget and priority matching, and `/shop/recent/` to revisit or clear the last ten viewed items. Product pages include photo zoom, a gallery when additional approved images are supplied, source labels, structured attributes and size guidance without invented measurements.

Profiles use Firebase Authentication with email and password, and optionally [Google](docs/identity-protection.md#google-sign-in); sign-in and sign-out rotate the HttpOnly session cookie. Registration sends a confirmation link, and signing in works only after the address is confirmed. Firebase user IDs identify shopping records. Passwords are never stored, and no Firebase token reaches the browser. Signed-in accounts are confirmed with Firebase about every five minutes, so a disabled account loses access; see [identity and protection](docs/identity-protection.md). Guest favorites and missing cart selections merge on sign-in without doubling quantities. Existing profile quantities take precedence for identical selections. Profiles also retain comparison lists and browsing history. Shoppers can delete their account at `/account/` after confirming their password or Google account; this removes their Mavora data and the Firebase user. They can also sign out of every browser at once, and reset a forgotten password by email.

Signed-in shoppers can publish one review per catalog product, edit or delete their own review, and toggle a helpful vote on someone else's review. Display names and review text are public. Mavora reviews have their own averages and rating breakdowns, separate from provider ratings; they do not verify a purchase. The UI shows the 20 most recent reviews. Reviews and profiles expire after one year since their last save.

Signed-in shoppers can also report someone else's review. Moderators, the confirmed accounts listed in `REVIEW_MODERATORS`, hide, keep or restore reviews at `/account/moderation/`, and every decision is recorded. A hidden review is visible only to its author, who is told the reason. See [review moderation](docs/operations.md#review-moderation).

See `.env.example` for options. USD is a configurable display convention for the sample amounts, without conversion. Development accepts forms from `127.0.0.1` and `localhost`; for any other host, set `APP_ORIGIN` to the browser origin. Firebase accounts persist in Firebase. Shopping profiles, sessions and reviews are in memory by default. Set `DATABASE_URL` to keep them in PostgreSQL, shared by any number of servers. To retain them on a single server without a database, set `COMMERCE_SESSION_FILE` to a private path outside `public`, `src` and `dist`, and `COMMERCE_SESSION_SECRET` to a private secret of at least 32 characters. This encrypts the store with AES-256-GCM. Keep the same secret across restarts and use one server process with a persistent volume. The profile page reports whether persistent storage is configured. Guests, signed-in sessions, profiles and reviews have separate capacities. When guest capacity is reached the oldest guest session is replaced, starting with those whose cart and wishlist are empty; signed-in shoppers are never evicted, and full profile storage only refuses new profiles.

## Firebase authentication

In your Firebase project, enable **Authentication > Sign-in method > Email/Password**. Copy the Web app `apiKey` and `projectId` from **Project settings > General > Your apps** into `.env.local`:

```dotenv
FIREBASE_API_KEY=your-web-api-key
FIREBASE_PROJECT_ID=your-project-id
```

Open `/account/sign-in/` to sign in or `/account/register/` to create an account. Sign-up asks for a display name, email, password and password confirmation. Both pages work without JavaScript; JavaScript adds password visibility controls and inline feedback. Add a local `next` destination (for example `/account/sign-in/?next=%2Fcheckout%2F`) to return there after signing in. External destinations are rejected. Signed-in shoppers can manage their shopping and sign out at `/account/`.

Restart `npm run dev` (the development watcher also reloads `.env.local`). The server calls the [Firebase Auth REST API](https://firebase.google.com/docs/reference/rest/auth) over HTTPS, so sign-in and sign-up work with or without JavaScript. No service-account credentials or Firebase browser SDK are needed. The API key must permit the Identity Toolkit API, the Token Service API and requests from this server; browser HTTP-referrer restrictions are incompatible with server requests. Firebase enforces your configured password policy on registration. Existing accounts can still sign in with their current password. Missing Firebase configuration returns a service-unavailable response and never creates a local account. Old username profiles remain separate from Firebase identities. To use the shop's own pages for links in Firebase's emails, set the action URL as described in [identity and protection](docs/identity-protection.md#firebase-setup).

## Operations

Every response carries an `X-Request-Id`, and failed pages show it as a reference. Server logs are JSON lines with that ID and no personal data. `GET /api/health` reports whether the database answers and how old the catalog is, for an uptime monitor. [Operations](docs/operations.md) describes the log fields and the health check.

## Verification

The first real-checkout backend milestone is available as isolated repository and service modules. See [checkout foundation](docs/checkout-foundation.md) for contracts, deployment requirements and remaining integration work. The running storefront still uses demo checkout.

- `npm test` runs catalog, session, server and legacy commerce tests.
- `npm run test:postgres` runs the storage, session-safety, two-process, outage, import and restore tests against real PostgreSQL. It starts a temporary local server, or uses `TEST_DATABASE_URL`.
- `npm run test:vercel` builds the Vercel output and runs it against PostgreSQL in the same way.
- `npm run test:browser` uses Microsoft Edge through Playwright. It starts its own server on port 8791 (`MAVORA_TEST_PORT` changes it). Set `MAVORA_TEST_URL` to test a server that is already running.
- `.github/workflows/ci.yml` runs the unit and browser suites and the dependency audit on Windows, and the PostgreSQL and deployment suites on Linux, for every pull request.
- `npx playwright test --config tests/discovery.playwright.mjs` runs isolated search, comparison, finder, profile, reviews, no-JavaScript and accessibility checks without an upstream catalog or development server.
- `npm run check:catalog` checks the four live feeds and reports department totals.
