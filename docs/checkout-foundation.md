# Checkout foundation

Implemented: the first backend milestone of [the checkout plan](checkout-order-tracking-plan.md).

`scripts/order-repository.mjs` provides durable SQLite orders, immutable purchase snapshots, owner-scoped reads, checkout-key uniqueness, transactional stock reservations, append-only creation/expiry events and idempotent reservation release. Multiple connections on the same machine coordinate through database transactions. This is a local-disk deployment foundation, not a shared database for separate hosts.

`scripts/checkout-service.mjs` accepts a trusted commercial catalog adapter (`commercial: true`, `get(sku)`) and a shipping/tax quote function. Catalog records supply SKU, sellable status, title, optional size, currency and integer `unitAmount` in that currency's minor units. Shipping quotes supply integer `shippingAmount` and `taxAmount`. The browser must never supply these amounts. Duplicate SKU lines are combined before availability checks. Quotes expire after ten minutes; stock reservations expire after fifteen minutes.

An HTTP controller must generate a high-entropy owner credential and keep it outside browser-selected identity fields. Persist access grants independently of short-lived sessions before exposing this service. `ownerHash` scopes repository queries; possession of an order ID alone grants no access.

Checkout quotes are currently bounded process memory. A restart requires a fresh quote for an unsubmitted cart. Submitted order retries are resolved from the database even after restart. A worker must call `expireReservations()`; no background timer is started by importing a module. Payment completion and late-payment reconciliation must be added before connecting a payment provider.

Use Node.js 24 or later, like the rest of the project, for the built-in SQLite API. Database defaults to `.commerce/orders.sqlite` (already ignored by Git); production must use private persistent local storage outside served directories, with restrictive operating-system permissions and backups. Order snapshots contain personal data and the database is not encrypted by this module. The repository rejects paths under `public`, `src` and `dist`. Deployment configuration must also avoid aliases/symlinks into served directories.

The active storefront remains a demo. No real checkout endpoint is exposed, no sample inventory is imported, and no payment is collected. The new service requires commercial adapters explicitly. Next: choose the commercial inventory and shipping rules, implement durable guest access, wire the checkout form/controller, then integrate hosted payment and staff fulfillment/tracking. Orders currently remain pending payment or expire; there is no simulated delivery progression.

Verification: six focused tests cover minor-unit totals, immutable quotes, owner isolation, duplicate requests, competing reservations, expiry, invalid inputs, commercial-source gating, persistent restart recovery, multiple database connections and served-path rejection. The existing storefront tests remain the regression baseline.
