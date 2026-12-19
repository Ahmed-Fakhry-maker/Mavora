# Real checkout and order tracking

Status: implementation plan. Scope confirmed on 12 December 2026: real purchases and delivery tracking. No application behavior changes are included in this document.

## Starting point

- The running server uses `createCommerceHandler()` in `scripts/shop.mjs`, which selects the ReactBD guest storefront unless a legacy client is explicitly injected.
- `scripts/guest-shop.mjs` already validates sizes, quantities, stock limits and a cart fingerprint. Its `demo-checkout` action saves a snapshot, clears the cart and keeps only ten orders inside an eight-hour session.
- `src/templates/guest.mjs` renders cart, checkout and demo orders. Checkout currently collects no customer, delivery or payment details; orders have no fulfillment history.
- `scripts/orders.mjs` and `src/templates/checkout.mjs` contain an inactive Route integration. Its validation and recovery patterns are useful references, but changing old environment flags will not enable real commerce on the running site.
- The existing Node server, native forms, progressive enhancement, Manrope, blue accent and light/dark styles can support the new flow without a framework migration.

## Intended customer journey

Cart → contact and delivery details → shipping option → payment choice and final review → place order or continue to hosted payment → confirmation → order details and tracking.

Customers can purchase as guests. Confirmation provides an order reference and a secure way to return after their shopping session expires. `/account/orders/` remains the history entry point for the current session; persistent account history can follow when account authentication is implemented for the active storefront.

The order page shows purchased items and sizes, the delivery address, an itemized receipt, payment status, fulfillment status, a dated tracking timeline, and carrier details when assigned. Delivery estimates appear only when supplied by configured shipping rules or the carrier.

## Decisions needed before live integration

| Decision | Required outcome |
|---|---|
| Launch market and currency | Supported countries/regions, actual selling currency, tax treatment and address requirements. Current USD sample amounts are not commercial prices. |
| Commercial catalog and inventory | An owned product/inventory database or verified commerce source, including sellable variants and approved prices. Preserve a deliberate mapping from current demo IDs if needed. |
| Payment methods | Selected payment provider and merchant account; decide whether cash on delivery is supported. Use sandbox credentials during implementation. |
| Shipping operation | Serviceable regions, rates and delivery estimates; initial carrier or a staff-managed fulfillment process. |
| Durable infrastructure | Database and reliable background jobs appropriate to the deployment, plus transactional email delivery. |
| Fulfillment access | Named staff roles and authentication for order preparation, shipment creation and exception handling. |

Implement against adapters and deterministic fixtures while these are resolved. Live activation depends on verified integrations. Vendor selection is outside this plan; no particular provider or carrier capability is assumed.

## Phase 1 — Durable commerce foundation

1. Add a durable order repository separate from `session.reactbd.orders`. Orders must survive session expiry, logout, server restarts and multiple server instances.
2. Store money in integer minor units with an explicit currency and its precision. Do not assume every currency uses two decimal places. Calculate prices, shipping, discounts and tax on the server.
3. Define records for:
   - Orders: internal ID, customer-facing reference, optional customer ID, guest access grant, contact/address snapshot, currency, totals and separate order/payment/fulfillment states.
   - Order items: variant/product ID, SKU, title, image, size, quantity, unit price and adjustments as purchased. Historical receipts must not change when the catalog changes.
   - Checkout attempts and inventory reservations: idempotency key, cart version, quote expiry, state, provider references and reservation expiry.
   - Payments, shipments and timestamped tracking events, including source and external event ID.
   - Staff audit events and an outbox for reliable payment/shipping/email work after database commits.
4. Add database uniqueness rules for checkout keys, provider payment references and external event IDs. Use database transactions and conditional updates for cross-process consistency; the current in-memory session lock is insufficient.
5. Keep demo and live modes explicit. Production orders must use the commercial catalog and inventory authority, rather than the ReactBD sample feed. Do not convert old demo receipts into real orders.

Acceptance: an order is independently retrievable after session expiry and restart; concurrent requests cannot create duplicate orders or oversell a variant.

## Phase 2 — Checkout details and authoritative quote

1. Build the delivery/contact form: full name, email, phone, address, country/region, city and any required postal code. Validate requirements for the supported destinations and preserve valid input after errors.
2. Return available shipping services and a complete quote: items, discounts where supported, shipping, tax and final payable total. Reject unsupported destinations before payment.
3. Reuse and extend the cart fingerprint to cover variant quantities, currency, address/shipping choice and quote expiry. Revalidate commercial prices and availability when placing an order; require renewed review if the payable amount changes.
4. Atomically reserve stock and save a pending order plus checkout attempt. Clear only the cart version used for an accepted order; preserve items subsequently added in another tab.
5. Preserve native form submission and server redirects. Add inline errors, an error summary, sensible focus and disabled submission while a request is pending.

Acceptance: empty carts, invalid addresses, expired quotes, unavailable stock and changed totals cannot reach payment or create an accepted order.

## Phase 3 — Real payment and confirmation

1. Create hosted payment sessions through a payment adapter using the stored order amount, currency and reference. Keep card entry on the payment provider's hosted page.
2. Assign one durable idempotency key to each checkout attempt and reuse it on supported provider retries. The server returns the existing result for a repeated request. Never blindly repeat an ambiguous provider call.
3. Validate payment destinations and construct return URLs from the configured application origin. A browser redirect or query parameter never marks an order paid.
4. Add a provider webhook route with signature verification over the raw request body. Verify payment identity, order reference, amount and currency; deduplicate events and apply allowed state transitions transactionally.
5. Implement pending, failed, cancelled and expired payment handling, plus background reconciliation for missing callbacks and unknown outcomes. Release reservations after confirmed expiry/failure; resolve late successful payments against released stock before accepting fulfillment, escalating to staff if necessary.
6. If cash on delivery is enabled, accept the order through the same durable workflow with payment due on delivery. Mark collection only from an authorized operational source.
7. Render confirmation from the stored order and enqueue a confirmation email with secure order access. Email failure must not lose an order or cause a second charge.

Acceptance: a double click, refresh, lost response, process restart or repeated webhook produces one order and one effective payment. Failure recovery preserves the original attempt until its outcome is known.

## Phase 4 — Fulfillment and tracking source

1. Add a small staff order queue and protected order detail page. Staff can confirm preparation, assign a shipment, enter carrier/tracking details and record delivery exceptions. Record actor, timestamp and previous/new values.
2. Start with one shipment per order. Staff-managed updates provide a usable first release; a carrier adapter can create shipments and ingest tracking through verified webhooks or scheduled polling.
3. Maintain separate state machines:

| State group | Initial states and transitions |
|---|---|
| Order | Pending payment → confirmed → completed; cancellation through an authorized workflow. Cash orders can start confirmed with payment still due. |
| Payment | Pending / due on delivery → paid; failure, expiry and cancellation as appropriate. Refund requested → refunded only after provider confirmation. |
| Fulfillment | Unfulfilled → preparing → shipped → out for delivery → delivered; explicit exception and returned states. |

4. Store append-only tracking events with occurrence time and receipt time. Deduplicate repeated carrier events and prevent late or out-of-order events from moving the current state backwards.
5. Keep carrier codes behind a mapping layer. Show the last update time and an unavailable/stale message when synchronization fails. Never advance real orders with timers or invented milestones.
6. Permit cancellation before shipment under the agreed policy. For paid orders, coordinate reservation release and any refund through a durable workflow; do not display a completed refund before provider confirmation. Keep post-shipment return handling with staff for the first release.

Acceptance: staff updates appear in customer tracking; carrier retries and delayed events preserve a correct history; unauthorized staff/customer requests cannot change fulfillment or payment state.

## Phase 5 — Customer order access and tracking UI

Proposed routes, to be integrated into the active handler:

| Route | Purpose |
|---|---|
| `/checkout/` | Contact, delivery, shipping, payment and final review. |
| `/checkout/return/` | Retrieve the stored outcome or show payment confirmation pending. |
| `/orders/:reference/` | Authorized receipt and tracking timeline. |
| `/account/orders/` | Orders accessible through the current identity/session. |
| `/track-order/` | Request a secure access link using order reference and purchase email. |
| `POST /api/commerce/checkout` | Validate quote and idempotently submit checkout. |
| `GET /api/commerce/orders/:reference` | Authorized customer order and shipment data. |
| `POST /api/commerce/order-access` | Rate-limited request for an emailed access link; generic response prevents enumeration. |
| `POST /api/webhooks/payments/:provider` | Verified payment events; separate parser and signature authentication. |
| `POST /api/webhooks/shipping/:provider` | Verified carrier events, if supported by the chosen integration. |
| `/admin/orders/` | Staff order queue and audited fulfillment actions. |

Order references identify an order but do not authorize access. Bind access to an authenticated owner, the purchasing session or a high-entropy, expiring guest grant. Store only a hash of guest tokens; exchange emailed links for restricted access and keep tokens out of logs, analytics and referrers. Provide access-link renewal without requiring the original cookie.

Use an accessible ordered timeline with text labels and dates, rather than color alone. Refresh status on demand with optional polling while the page is visible; stop polling terminal orders. Support mobile, keyboard navigation, light/dark themes and full page refresh without JavaScript.

Acceptance: a customer can reopen an order from email on a different device, while unrelated sessions cannot retrieve its items, address or tracking data.

## Implementation map

| Area | Planned work |
|---|---|
| `scripts/shop.mjs`, `scripts/shop-shopping.mjs` | Wire active checkout/order handlers, method allowlists, safe-return routes and webhook dispatch. Keep provider-specific payloads out of customer handlers. |
| `scripts/guest-shop.mjs` | Retain cart/wishlist behavior; replace session-only demo order creation in live mode with the new checkout service. |
| New repository, checkout and fulfillment modules under `scripts/` | Durable transactions, stock reservations, quote validation, state transitions and authorization. |
| New provider adapters and worker entry point | Payment/shipping integration, reconciliation, event deduplication and email outbox delivery. |
| `src/templates/guest.mjs` and new checkout/order/staff templates | Dedicated forms, receipts, history, tracking timeline and staff controls using existing components. |
| `src/scripts/commerce-api.js` and optional order tracking module | Existing form enhancement, repeat-submission recovery and bounded status refresh. |
| `src/styles/catalog.css`, `src/styles/experience.css` | Responsive checkout and tracking using current design tokens. |
| `tests/`, README, PRODUCT and `.env.example` | Contract fixtures, automated coverage, deployment configuration and accurate shopping/help copy. Existing Route documents describe a legacy integration. |

Continue to enforce server-side field validation, CSRF/origin checks for browser mutations, ownership checks, staff roles and `no-store` for personal responses. Webhooks use their provider authentication instead of browser CSRF. Secrets remain on the server; redact addresses and payment/access tokens from logs.

## Verification and release sequence

1. Foundation: repository, migrations, commercial catalog adapter and reservation/idempotency tests.
2. Checkout: delivery, shipping quote, totals, validation and pending-order creation using deterministic providers.
3. Payments: provider sandbox, verified callbacks, restart/retry/expiry/late-payment scenarios and reconciliation.
4. Fulfillment: staff queue, audited transitions, manual tracking and optional carrier sandbox integration.
5. Customer tracking: secure email access, receipt, order history and timeline.
6. Release: run `npm test`, `npm run build` and `npm run test:browser`; verify the chosen integrations end to end in their test environments before enabling live traffic.

Extend the existing Node and Playwright suites. Cover cross-session access denial, access-link expiry/renewal, simultaneous checkouts, cross-size stock limits, changed prices/shipping/tax, duplicate callbacks, out-of-order tracking, worker/email failure and restart recovery. Exercise checkout and tracking with and without JavaScript at narrow/mobile and desktop widths, including keyboard and axe checks.

Before launch, confirm commercial inventory/prices, currency, service areas/rates/tax, payment and carrier credentials, staff access, HTTPS origin, backups, working background jobs and operational visibility for stuck payments or shipments. Enable checkout/payment/tracking independently through explicit configuration. Keep persistent orders readable when new checkout is disabled.

First release includes guest checkout, secure email access, configured payment methods, durable receipts, staff fulfillment and one shipment with tracking per order. Customer account registration, self-service returns, split shipments, loyalty features and advanced promotions are follow-up work.

Planning verification: current code and existing tests were inspected. Tests were not run because this change adds documentation only.
