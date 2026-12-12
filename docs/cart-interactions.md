# Cart interactions

On the active demo storefront, quantity updates, individual removal, restoration and clearing replace the cart contents without navigating. The server supplies the HTML, quantities, rounded totals and header count. Item subtotals use the same cent rounding as the cart total. Successful additions show a confirmation and a link to the cart.

The cart keeps a live status region outside the updated contents. Focus moves to the updated quantity control, the removal's Undo button or the status message. Stock and validation errors appear in the affected form. Controls are locked during a request; an unconfirmed response requires a reload before another submission and is never retried automatically.

Only the latest individual removal can be undone, for 60 seconds. A server-generated token binds restoration to that removal in the shopper's state. The server validates the token, expiry, product, size, current stock and subsequent additions. Clearing the cart or completing demo checkout discards the undo record. Native forms retain the same actions and redirects when JavaScript is disabled; server expiry remains authoritative.

Verification:

```powershell
node --test tests/cart-interactions.test.mjs
npx playwright test --config tests/cart-interactions.playwright.mjs
```

The browser tests use a separate snapshot-backed server and in-memory sessions. They do not use the development server, fetch the provider, write shopper storage or rebuild `dist`.
