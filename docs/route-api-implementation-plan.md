# Route E-commerce API implementation plan

> **Historical.** This describes the earlier Route integration, which the running shop does not use. See the [README](../README.md) for current behavior.

Date: 10 December 2026  
Status: Proposed; implementation has not started  
API documentation: [Route E-commerce App](https://documenter.getpostman.com/view/5709532/2s93JqTRWN)  
Upstream origin: `https://ecommerce.routemisr.com`

## Objective and proposed scope

Add an API-backed shop to Mavora using the existing Node server, shared templates, CSS, and native browser modules. A framework migration is unnecessary for this integration.

Introduce the shop as a separate experience under `/shop/`. Preserve the existing sample catalog, its comparison shortlist, and the TechSpecs specification workspace. Route products are the only records eligible for Route wishlist, cart, review, and order operations.

The proposed scope includes product browsing, categories and brands, accounts, password recovery, saved addresses, wishlist, cart, coupons, checkout, order history, and product reviews. Production purchases depend on verified provider behavior and deployment configuration.

## Current project and integration implications

| Current implementation | Implication |
|---|---|
| `scripts/serve.mjs` serves generated HTML and dynamic search/TechSpecs routes | Add commerce handlers before static-file handling and give them explicit error responses. |
| `scripts/build.mjs` generates the sample site and copies `src/scripts/` to `dist/` | Keep upstream clients and session code under server-only `scripts/`; never place secrets in browser modules. |
| `src/data/products.json` contains 200 sample records | Preserve this dataset and its existing URLs. Do not overwrite it with Route responses. |
| `scripts/validate-data.mjs` requires integer IDs, local images, two fixed categories, and demonstration/publication fields | Introduce a separate commerce schema for string IDs, remote images, provider taxonomy, and purchase-related fields. |
| `src/scripts/api.js` refreshes selected DummyJSON demonstration prices | Keep its behavior scoped to the sample catalog. Route prices must not update unrelated sample records. |
| `src/scripts/search.js` uses local prefix matching, numeric-ID ordering, and local pagination | Build a separate provider query adapter and pagination model. Reuse helpers only where their semantics match. |
| `src/templates/pages.mjs` embeds the local collection for browser filtering | Render only the requested provider page in the shop. Do not embed or download the entire Route catalog. |
| `src/scripts/app.js` manages the local comparison shortlist and theme | Keep comparison state separate from account wishlist and shopping cart state. |
| `PRODUCT.md`, shared footer, About, Help, and Privacy describe a site without purchases or accounts | Update these descriptions alongside commerce features, while retaining accurate labels on sample content. |
| Static hosting is supported, while live TechSpecs requires Node | Shop API operations and authenticated flows also require server hosting. |

## Phase 1: Verify contracts and catalog fit

The documentation was reviewed, but live Route endpoint behavior has not been tested. Many documented requests have no example response body. Treat payload shapes, currency, status codes, and compatibility as verification work rather than established facts.

Tasks:

- Make a small number of read-only product, category, brand, and product-detail requests to inspect real responses.
- Confirm whether laptops and mobile phones are available. Derive category IDs from the provider instead of hardcoding documentation examples. If suitable inventory is absent, report that limitation and keep shop taxonomy accurate.
- Record pagination fields, indexing, limits, empty results, filter behavior, and supported sort keys.
- Confirm the meaning of price, discounts, quantity/availability, currency, images, and rating fields before displaying them.
- Verify authentication requirements. Most protected examples use the `token` header; the v2 add-to-cart request also lists Bearer authorization. Do not assume every endpoint uses the same convention.
- Verify v2 cart response shape, coupon effects, and compatibility with v2 cash orders and the documented v1 online checkout.
- Verify that order-history and review mutation endpoints enforce appropriate ownership. The examples for user orders do not show a token header; documentation alone does not establish authorization behavior.
- Use a designated test account and test environment for authenticated mutations and checkout checks. Do not use the documentation's example tokens, passwords, user IDs, or cart IDs.
- Save minimal, sanitized response fixtures for automated tests, excluding tokens, personal information, and payment-session URLs.

Deliverable: a verified contract matrix, fixtures, catalog-fit findings, and a decision on supported cart/checkout combinations.

Acceptance: missing or contradictory contracts are documented; no feature relies on guessed response fields or assumes an unverified payment flow.

## Phase 2: Implement the server foundation

Suggested modules:

| Proposed file | Responsibility |
|---|---|
| `scripts/route-api.mjs` | Fixed upstream origin, request encoding, endpoint-specific authentication, timeouts, response validation, and normalized errors. |
| `scripts/commerce-models.mjs` | Validated models for products, pagination, addresses, cart, reviews, and orders. |
| `scripts/session.mjs` | Opaque session IDs, upstream token storage, expiry, logout, and session rotation. |
| `scripts/route-shop.mjs` | Public shop page handlers and catalog endpoints. |
| `scripts/account.mjs` | Authentication, account changes, password recovery, addresses, and wishlist. |
| `scripts/cart.mjs` | Cart retrieval and mutations, coupons, and cart-state synchronization. |
| `scripts/orders.mjs` | Checkout, order creation, return handling, and authenticated order history. |
| `scripts/reviews.mjs` | Product review retrieval and permitted mutations. |
| `src/templates/shop.mjs` | Shop listing and product-detail HTML. |
| `src/templates/account.mjs` | Account, address, wishlist, and recovery HTML. |
| `src/templates/checkout.mjs` | Cart, checkout, confirmation, and order-history HTML. |
| `src/scripts/commerce-api.js` | Same-origin browser requests without upstream credentials. |
| `src/scripts/shop.js`, `account.js`, `cart.js`, `checkout.js`, `reviews.js` | Page-specific progressive enhancement. |

Integrate handlers into `scripts/serve.mjs`. Use `/api/commerce/*` for browser-facing JSON endpoints, plus normal HTML form handlers where practical. Use explicit HTTP method allowlists and avoid turning the server into an arbitrary upstream proxy.

Configuration:

- `ROUTE_API_BASE_URL`: fixed to the approved Route origin; never controlled by a browser request.
- `APP_ORIGIN`: trusted application origin for return URLs and origin validation.
- Session-store configuration appropriate to the deployment. In-memory storage is acceptable only for local development; production sessions need persistent shared storage where multiple instances are possible.
- A session signing/encryption secret if required by the selected session implementation.
- Commerce and online-checkout enablement flags so incomplete flows remain unavailable.

Session and request behavior:

- Store the upstream token server-side. Send the browser only an opaque session cookie with `HttpOnly`, `SameSite`, expiry, and `Secure` in production.
- Rotate sessions after authentication and invalidate them on local logout. Do not claim upstream token revocation unless the provider supports it.
- Add CSRF protection and origin checks to state-changing requests.
- Limit request bodies and validate IDs, quantities, query parameters, and accepted JSON fields.
- Return `Cache-Control: no-store` for authenticated and personal responses. Any public catalog caching must be separate and bounded.
- Redact credentials, passwords, addresses, and payment-session details from logs and errors.
- Translate upstream failures into consistent application errors. Keep API failures out of the server's generic static 404 path.
- Permit bounded retries for safe reads only. Do not automatically replay cart additions, password changes, order creation, or checkout-session creation.

Acceptance: browser bundles contain no credentials; malformed requests are rejected; sessions, error handling, and provider calls can be tested through injected dependencies.

## Phase 3: Deliver the read-only shop

Proposed routes:

- `/shop/`: API product listing, keyword search, filters, and pagination.
- `/shop/products/:id/`: product details and gallery.

Documented upstream endpoints:

| Feature | Method and path |
|---|---|
| List products / product detail | `GET /api/v1/products`, `GET /api/v1/products/:id` |
| List categories / category detail | `GET /api/v1/categories`, `GET /api/v1/categories/:id` |
| List subcategories / subcategory detail | `GET /api/v1/subcategories`, `GET /api/v1/subcategories/:id` |
| Subcategories in a category | `GET /api/v1/categories/:id/subcategories` |
| List brands / brand detail | `GET /api/v1/brands`, `GET /api/v1/brands/:id` |

Map shop query state to the documented product parameters: `keyword`, `brand`, `category[in]`, `price[gte]`, `price[lte]`, `sort`, `page`, and `limit`. Retain the current 12-card presentation if the API supports it. Reset pagination when filters change and preserve query state on reload and browser navigation.

Use an explicit identity such as `{ provider: "route", id }`. Never associate a Route record with a sample or TechSpecs record by product name alone. Missing technical specifications remain unknown; purchasable configurations must not inherit unverified specifications from another provider.

Verify `keyword` semantics and describe shop search accordingly. The current sample search promises prefix matching; filtering a single provider page cannot produce complete catalog-wide prefix results.

Validate remote image URLs, escape provider text, provide image fallbacks and dimensions, and format prices only with confirmed currency. Provide loading, empty, unavailable-product, and upstream-error states. Public shop HTML should remain useful without JavaScript through server-rendered requests and forms.

Acceptance: listing, filters, pagination, product details, and failures work without mixing providers or changing the existing sample experience.

## Phase 4: Add accounts, wishlist, and addresses

Proposed pages: `/account/`, `/account/sign-in/`, `/account/register/`, password-recovery pages, `/wishlist/`, and `/account/addresses/`.

| Feature | Documented upstream endpoint |
|---|---|
| Register | `POST /api/v1/auth/signup` |
| Sign in | `POST /api/v1/auth/signin` |
| Verify token | `GET /api/v1/auth/verifyToken` |
| Request reset code | `POST /api/v1/auth/forgotPasswords` |
| Verify reset code | `POST /api/v1/auth/verifyResetCode` |
| Reset password | `PUT /api/v1/auth/resetPassword` |
| Change password | `PUT /api/v1/users/changeMyPassword` |
| Update profile | `PUT /api/v1/users/updateMe/` |
| Read / add wishlist item | `GET /api/v1/wishlist`, `POST /api/v1/wishlist` |
| Remove wishlist item | `DELETE /api/v1/wishlist/:productId` |
| Read / add addresses | `GET /api/v1/addresses`, `POST /api/v1/addresses` |
| Read / remove address | `GET /api/v1/addresses/:id`, `DELETE /api/v1/addresses/:id` |

Registration sends the documented name, email, password, repeated password, and phone fields. Address creation sends name, details, phone, and city. Validate requirements against actual provider responses; no address-update endpoint is documented in this collection.

Handle validation errors, duplicate submissions, expired sessions, password-reset progression, and safe return navigation after login. Clear personal client state when the session ends. Keep passwords and reset codes out of URLs and logs.

The existing comparison shortlist remains local and limited to three devices. The account wishlist is a separate feature, with no automatic conversion of sample IDs into Route IDs. Do not expose the documented all-users endpoint as part of the customer account experience.

Acceptance: account flows work with a test account; wishlist and addresses belong to the current user; logout and expiry remove access to personal pages.

## Phase 5: Add cart and coupons

Proposed page: `/cart/`.

Prefer these v2 endpoints after verification:

| Action | Method and path | Request body |
|---|---|---|
| Add product | `POST /api/v2/cart` | `{ productId }` |
| Retrieve cart | `GET /api/v2/cart` | None |
| Change quantity | `PUT /api/v2/cart/:productId` | `{ count }` |
| Remove product | `DELETE /api/v2/cart/:productId` | None |
| Clear cart | `DELETE /api/v2/cart` | None |
| Apply coupon | `PUT /api/v2/cart/applyCoupon` | `{ couponName }` |

The collection also documents v1 cart CRUD endpoints. Select one verified version for the implemented flow rather than silently switching versions after failures.

Treat returned totals, discounts, and availability as authoritative. Serialize quantity changes, disable pending duplicate actions, and reconcile with the server after mutations. On an uncertain mutation outcome, retrieve cart state before offering another attempt. Handle empty carts, invalid coupons, changed prices, unavailable items, and session expiry.

Acceptance: cart contents and totals agree with the provider; rapid changes do not leave stale quantities or duplicate additions; only Route products have cart actions.

## Phase 6: Add checkout and order history

Proposed pages: `/checkout/`, a checkout return/confirmation route, and `/account/orders/`.

| Action | Documented upstream endpoint |
|---|---|
| Create cash order from v2 cart | `POST /api/v2/orders/:cartId` |
| Create cash order from v1 cart | `POST /api/v1/orders/:cartId` |
| Create online checkout session | `POST /api/v1/orders/checkout-session/:cartId?url=...` |
| Retrieve user orders | `GET /api/v1/orders/user/:userId` |

Cash and online order requests include `shippingAddress`. The v2 cash example includes details, phone, city, and postal code; the v1 examples show details, phone, and city. Implement the verified requirements for each selected flow.

Delivery sequence:

1. Confirm the current cart and collect or select a shipping address.
2. Implement v2 cash ordering with explicit user submission and duplicate-submit protection.
3. Derive the order-history user ID from the authenticated session. Do not let the browser select another user's history.
4. Verify v2-cart compatibility with the v1 online checkout endpoint. If incompatible, leave online payment disabled until a supported flow is established.
5. Construct the checkout return URL from server configuration and validate the returned payment destination before redirecting.
6. After return, retrieve provider order status. A redirect alone does not prove payment success.

Handle cancelled checkout, pending payment, failed payment, expired sessions, consumed carts, and uncertain order-creation outcomes. Do not invent cancellation, refund, webhook, or order-detail endpoints absent from the documentation. Do not promise provider idempotency unless verified; prevent local duplicates and reconcile ambiguous outcomes before retrying.

Acceptance: test orders appear in the correct user's history, duplicate submissions are controlled, and payment status comes from provider data.

## Phase 7: Add product reviews

| Action | Method and path |
|---|---|
| Read / create product reviews | `GET /api/v1/products/:productId/reviews`, `POST /api/v1/products/:productId/reviews` |
| Read review | `GET /api/v1/reviews/:reviewId` |
| Update / delete review | `PUT /api/v1/reviews/:reviewId`, `DELETE /api/v1/reviews/:reviewId` |

Create and update requests contain `review` and `rating`. Verify validation rules, pagination, duplicate-review rules, and ownership behavior. Show edit/delete controls only where appropriate and handle provider permission denials. Render review content as escaped text.

The all-reviews endpoint is documented but is unnecessary for the first customer-facing implementation. Display ratings only when supplied by the provider and never add them to unrelated demonstration records.

Acceptance: reviews can be read and permitted reviews can be managed; unauthorized changes fail; missing ratings are not fabricated.

## Verification plan

Extend the existing Node test and Playwright setup rather than introducing a second test stack.

| Area | Required checks |
|---|---|
| Client contracts | Normalization, malformed responses, missing fields, errors, timeouts, and endpoint-specific auth headers. |
| Product identity | String IDs, provider separation, remote images, unknown specs, and confirmed currency. |
| Search and pagination | Query encoding, filter resets, page boundaries, URL history, and accurate totals. |
| Sessions | Cookie settings, rotation, expiry, logout, CSRF, ownership, and redacted logs. |
| Cart | Rapid changes, mutation failures, invalid coupons, authoritative totals, and unknown outcomes. |
| Checkout | Version compatibility, duplicate submission, trusted redirects, cancelled/pending/failed payment, and order reconciliation. |
| Browser flows | Browse → sign in → wishlist/cart → address → checkout → order history, using mocks or a designated provider test environment. |
| Regression | Sample catalogs, existing prefix search, comparisons, shared navigation, TechSpecs pages, responsive layout, and accessibility. |

Run `npm test`, `npm run build`, and `npm run test:browser` as appropriate during implementation. Keep normal automated runs independent of real accounts and payments. No implementation tests were run to create this plan.

## Deployment, content, and release gates

- Deploy a production Node entry point with an appropriate host binding, HTTPS, configured origin, and persistent session storage. The current development server binds to loopback and builds on startup; production startup should be designed deliberately.
- Keep authentication, personal pages, and mutations unavailable on static-only deployments, with explanatory fallback pages where needed.
- Preserve Browse, About Mavora, and Help & contact in their established order. Add shop and account access consistently through shared navigation without displacing those primary links.
- Update `README.md`, `PRODUCT.md`, environment examples, About, Help, Privacy, and footer copy to distinguish the demonstration guide from the API shop.
- Confirm currency, catalog suitability, provider permissions, image usage, account/order privacy, and payment test-versus-production behavior before public commerce launch.
- If upstream authorization exposes another user's personal data, do not treat local route restrictions as a complete fix. Resolve provider access guarantees before enabling production account/order features.
- Keep online checkout separately disabled until its full flow passes verification.

## Milestones and completion criteria

| Milestone | Depends on | Reviewable result |
|---|---|---|
| M1: Contract verification | Provider access and designated test environment for mutations | Verified contract matrix, fixtures, category fit, currency, and version decisions. |
| M2: Read-only shop | M1 and server foundation | Working listing, filters, pagination, and product details under `/shop/`. |
| M3: Accounts and saved data | M2 and session storage | Registration, login/recovery, profile, wishlist, and addresses. |
| M4: Cart | M3 | Reliable v2 cart, quantities, coupons, and totals. |
| M5: Cash orders and history | M4 and verified order access | Complete test cash-order flow and session-bound history. |
| M6: Online checkout | M5 and verified checkout compatibility | Tested payment redirect, return, and status confirmation. |
| M7: Reviews and release readiness | M3 for review ownership; M6 for full commerce release | Review management, regression checks, updated content, and deployment readiness. |

Start implementation with M1, then deliver M2 as the first usable feature. No live purchasing or deployment is authorized by this planning document alone.
