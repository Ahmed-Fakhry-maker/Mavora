# Route API implementation and contract matrix

> **Historical.** This describes the earlier Route integration, which the running shop does not use. See the [README](../README.md) for current behavior.

Checked 10 December 2026. Source: [Route Postman collection](https://documenter.getpostman.com/view/5709532/2s93JqTRWN). The implementation plan remains a proposal/history document; this file records implementation decisions and remaining release requirements.

See the [orders, wishlist and checkout investigation](commerce-investigation.md) for the subsequent usability fixes, local configuration findings and current verification results. Live release gates below still apply.

## Live public checks

Read-only calls used the fixed `https://ecommerce.routemisr.com` origin. No account was created, credentials used, reviews changed or purchases submitted. The user requested mocks for authenticated verification.

| Contract | Observed behavior | Implementation decision |
| --- | --- | --- |
| Product listing | `results: 56`; `metadata.currentPage`, `numberOfPages`, `limit`, optional next/previous page; `data` array | Normalize separately from sample data. Request one 12-item page. |
| Pagination | One-based. Page 999 returns empty data while retaining the requested page and real total/pages. Zero results returns zero pages. | Preserve page state and show explicit empty-page navigation. Do not fabricate totals. |
| Categories | 10 returned: Music, Men's Fashion, Women's Fashion, SuperMarket, Baby & Toys, Home, Books, Beauty & Health, Mobiles, Electronics | Load IDs/names dynamically; no device-only taxonomy assumption. |
| Catalog fit | Mobiles category: 0 results. Electronics: 23. Keyword `laptop`: 0. Keyword `phone`: 0. | Empty Mobiles is confirmed. Broken keyword matching means laptop absence cannot be established from keyword results. Do not advertise laptop/phone availability or match names to sample/TechSpecs records. |
| Brands | 54 total, paginated; requesting limit 2 returned 2 | Retrieve taxonomy pages with a bounded maximum of 10 pages of 50. |
| Filters | `category[in]` produced matching Electronics results. Combined `price[gte]=1000`, `price[lte]=5000`, `sort=-price` returned 19 with 4829 and 4799 first; `sort=price` Electronics starts 1045 and 1699. Brand DeFacto returned 11 matching products. Title, newest and descending rating sorts returned corresponding ordered first-page values. | Encode through a strict allowlist; retain provider metadata. |
| Keyword search | Impossible term, `hawl`, `Woman`, and the exact known title `Woman Shawl` all returned zero, although unfiltered/detail responses contain that product. | Disable keyword search by default with an explicit explanation. Reject non-empty keyword API queries while disabled. Operator may set ROUTE_KEYWORD_SEARCH_ENABLED=true only after verifying a working provider contract. Mocks exercise the implemented adapter. |
| Product detail | `data` object; string `_id`/`id`, title, description, numeric price/quantity, imageCover/images, category, brand, rating fields | Validate identity/types, escape text, restrict image origin, keep exact technical specifications unknown. |
| Currency/discount/stock | No currency field. Numeric price and quantity; some products have priceAfterDiscount | Currency remains explicitly unconfirmed unless operator supplies verified currency. Values are identified as provider-reported; no fulfillment guarantee. Discount interpretation needs provider confirmation before purchasing. |
| Public reviews | Nested product reviews returns data/metadata/results with `_id`, rating, review, product and user | Paginated read model strips metadata/IDs from display except those needed for ownership. Real review/user content was not persisted in fixtures. |
| Protected cart read | Unauthenticated v2 GET returns 401 | Do not silently switch to v1; use v2 with documented token header. POST additionally follows the documented Bearer header. |

`tests/fixtures/route-public.json` contains only sanitized public product fields. It is a reduced fixture with limit metadata adjusted to the single saved product; it is not a complete provider snapshot. Authenticated test values in `tests/helpers/commerce-server.mjs` are synthetic.

## Implemented flows and live release gates

| Area | Implemented behavior | Still requires live verification |
| --- | --- | --- |
| Sessions | Opaque rotating IDs, eight-hour expiry, HttpOnly/SameSite, Secure in production, CSRF/origin validation, logout, encrypted single-process persistent file option | Hosting volume, secret management, HTTPS origin; shared store for multiple processes. |
| Accounts | Signup/signin then verifyToken for session user ID, profile/password update, reset-code progression; reauthentication after password change | Actual response fields and validations, token expiry/rotation, password-reset behavior, ownership. Default off. |
| Wishlist/addresses | Session-token requests, product ID isolation, owned-address check before delete, add/remove only | Actual payloads, user isolation and provider enforcement. No invented address-update endpoint. |
| Cart/coupon | v2 CRUD and coupon endpoints; authoritative refetch after mutation; no mutation retries; session serialization and uncertain-outcome reconciliation | v2 schema/auth and coupon/stock/price behavior using designated test account. |
| Cash order | v2 cart only; cart ID from current session cart; explicit shipping submission; persisted intent before provider call; local duplicate protection | Required postal/address fields, actual order response, cart consumption, provider privacy and order history. Default off. |
| Order history | User ID derived from verified server session; returned ownership checked; no all-users/all-orders proxy | Provider must guarantee private access, even if the documented endpoint omits auth. Local filtering alone cannot repair a public provider endpoint. Default off. |
| Online checkout | v1 session from v2 cart; return URL from trusted APP_ORIGIN; strict HTTPS checkout.stripe.com `/c/` redirect; return reads provider history; no redirect-based success inference | v2/v1 compatibility, response and redirect shape, test/live payment mode, cancelled/pending/failed payment and provider privacy. Default off separately. |
| Reviews | Nested read/create; update/delete first retrieve review and compare session user ID and product ID; provider permission errors preserved as generic app errors | Provider ownership, exact rating/text limits, duplicates, purchase eligibility. Writes share account gate. |

The currency and history gates are prerequisites for either purchase mode. Authenticated features remain disabled by default because no provider test account was available. Operators must not treat a mock passing as live contract verification.

No upstream idempotency, cancellation, refunds, webhooks or token revocation is claimed. Local checkout intent and 30-day user/cart claims prevent repeated submission across local sessions; claims share the encrypted persistent store and survive restarts when configured. Definitive provider rejections release the claim. Ambiguous outcomes require operator reconciliation. The file store is intentionally single-process. An injected shared store must implement `get`, `create`, `set`, `delete`, atomic `claimCheckout(userId, cartId)` and `releaseCheckout(userId, cartId)`, including expiry and durable duplicate-order coordination when scaling across processes.

## Verification

Node contract/HTTP tests use an injected fetch implementation and synthetic account/cart/order/review data. They cover malformed responses, timeout, safe errors, query validation, provider separation, auth headers, session encryption/expiry/rotation, CSRF, ownership, cart concurrency/coupons and uncertain outcomes, checkout feature gates/duplicates/redirects, and review escaping. Browser tests exercise the full cash-order customer journey with and without JavaScript, plus responsive and axe checks. Existing sample/TechSpecs tests remain part of the normal suite.

Production launch still requires provider permission/image-use checks, confirmed currency, a designated account/payment test environment, verified provider privacy, persistent deployment configuration and the operator's contact/privacy details. No deployment or live purchase was made during implementation.

Final local results: `npm test` passed 42 tests; `npm run build` succeeded; `npm run test:browser` passed 17 tests, including the customer journey with and without JavaScript, capability gates, responsive layouts at 320/390/768/1024/1440 and axe checks. Read-only live HTTP rendering returned 200 for `/shop/` (12 cards) and a product page with reviews; account pages deliberately return 503 while disabled. `git diff --check` reported no whitespace errors. No real payment, registration, account mutation or deployment was performed.
