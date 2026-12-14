# Orders, wishlist and checkout investigation

> **Historical.** This describes the earlier Route integration, which the running shop does not use. See the [README](../README.md) for current behavior.

Checked 10 December 2026. This report distinguishes local application fixes from live provider verification.

## Orders

The reported failure was caused by `ROUTE_ORDER_HISTORY_ENABLED=false` in `.env.local`, despite accounts being enabled. The local environment now enables order history. The previous investigation only explained the disabled state and did not remove this blocker.

The previous order display provided a raw timestamp, status, product names and total. It had no delivery address, item prices, product links or detailed receipt. These are now available in native expandable order details, with readable dates, newest orders first, and a cash-order receipt. Shipping and tax are shown only when returned by the provider. Payment and delivery states still come from provider records.

The order adapter previously required every order item to contain a populated product title. It now handles product ID references and deleted products without losing the whole history. A successful cash response can reuse the just-reviewed cart's names and images for matching product IDs. A confirmed receipt is retained in the server session while the provider's history catches up. These response variations are covered with synthetic data; they were not observed in a live authenticated order.

## Wishlist to cart

Wishlist cards called `shopCard` without the signed-in session or account capability. The shared card consequently displayed a disabled cart control even when the customer was signed in. The cards now receive that context and submit the existing protected cart action for the selected Route product. Out-of-stock products have a disabled control.

The wishlist is useful as a saved-for-later list across visits. Adding an item to the cart keeps it saved; removal remains an explicit separate action. This behavior is explained on the page and tested with and without JavaScript.

## Checkout

The reported checkout failure was caused by `ROUTE_CASH_ORDERS_ENABLED=false`, `ROUTE_ONLINE_CHECKOUT_ENABLED=false`, disabled history and no `ROUTE_CURRENCY`. The local environment now enables both methods and history, and configures EGP for display. `.env.example` contains the same working local configuration. EGP remains a launch configuration to confirm with the provider; the public product schema does not identify currency.

A regression test now loads `.env.example` through the real `commerceConfig` parser before exercising cash order creation, online payment-session redirect and order history over HTTP. Earlier tests forced all capabilities on in their mock server, so they could pass while the actual local settings disabled checkout.

Application gaps addressed:

- One delivery form and payment choice replace duplicate cash/online address fields.
- Saved addresses can be loaded through a native GET form, with ownership checked against the signed-in account. Manual entry remains available if saved addresses fail to load.
- The cart review shows quantities, line totals and coupon totals. It precedes delivery entry on narrow screens.
- A server-generated cart fingerprint detects changes to quantities, prices or coupon totals while the cart ID stays the same. A changed review is rejected before order creation and asks the customer to review again.
- Native checkout errors preserve delivery fields. Whitespace-only delivery details are rejected.
- The Content Security Policy allows native redirects to the validated Stripe checkout origin. Previously `form-action 'self'` blocked online checkout redirects without JavaScript.
- The payment request supplies the configured application origin as the provider's base URL. Success/cancel path aliases return to Mavora's order-status/cart pages, including the previously configured nested return paths.
- A pending or uncertain attempt hides fresh checkout controls. A validated existing payment session can be resumed instead of creating another session. A successful cash order does not block a different new cart.

The endpoint and base-URL conventions were checked against the public [Route Postman collection](https://documenter.getpostman.com/view/5709532/2s93JqTRWN). The collection does not provide order response examples. It is not evidence of live authorization, cart-version compatibility, payment mode or payment success.

## Verification and remaining work

Verification uses the injected provider in `tests/helpers/commerce-server.mjs`. No real account mutation, order, charge or deployment is part of these tests. Browser payment navigation is intercepted locally.

Final checks:

- `npm run build` succeeded.
- `npm test` passed all 38 tests. The Windows development-server cleanup test required execution outside the sandbox to stop its own process tree.
- The full browser run passed 11 of 13 scenarios and exposed a login-navigation race in the new test plus the native Stripe redirect defect. After correction, the four targeted browser scenarios all passed: wishlist/stale-cart recovery, online redirect/return, saved-address/cash ordering, and responsive accessibility. Both checkout methods were exercised with JavaScript enabled and disabled.
- Wishlist, checkout and expanded order details passed axe checks at 1440 and 390 pixels in light and dark themes, with no horizontal overflow at 320 pixels. Rendered desktop and mobile screenshots were inspected.
- `git diff --check` found no whitespace errors.

Live release still requires confirmed currency, provider authorization/privacy checks, a designated account/payment test environment, and end-to-end verification of the v2 cart with v1 online checkout. Production session configuration is described in the [contract matrix](route-api-contracts.md).

An ambiguous checkout remains blocked until operator reconciliation. Returning from payment, query parameters and similar-looking orders do not resolve its outcome. The provider's documented API does not supply a verified session-status or cancellation contract here; an expired or uncertain payment cannot safely be replaced automatically. No cancellation, refund, webhook or upstream idempotency capability is claimed.
