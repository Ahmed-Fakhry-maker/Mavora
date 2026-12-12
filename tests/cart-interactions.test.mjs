import { test } from "node:test";
import assert from "node:assert/strict";
import { startCartServer } from "./helpers/cart-server.mjs";

const selection = { productId: "products-1", size: "S" };
const tokenFrom = html => html.match(/name="undoToken" value="([^"]+)"/)?.[1];

test("inline cart responses include validated size-specific quantities and rounded totals", async t => {
  const server = await startCartServer(); t.after(server.close);
  const shopper = await server.shopper();
  await shopper.post("cart-add", selection);
  await shopper.post("cart-add", { ...selection, size: "M" });
  const response = await shopper.post("cart-quantity", { ...selection, count: 2 });
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.cartCount, 3);
  assert.equal(result.cart.total, 405);
  assert.deepEqual(result.cart.items.map(l => [l.size, l.count]), [["S", 2], ["M", 1]]);
  assert.match(result.cartHTML, /data-cart-line-total>\$270\.00/);
  assert.match(result.cartHTML, /data-cart-total>\$405\.00/);
  assert.match(result.cartHTML, /data-cart-content/);
  assert.equal((await shopper.post("cart-quantity", { ...selection, count: 50 })).status, 409);
  assert.equal((await (await shopper.get("/api/commerce/cart")).json()).total, 405);
  // A fractional supplier amount uses the same cent rounding for line and cart totals.
  server.catalog.get(selection.productId).discountedPrice = 0.335;
  const rounded = await (await shopper.post("cart-quantity", { ...selection, count: 3 })).json();
  assert.equal(rounded.cart.total, 1.36);
  assert.match(rounded.cartHTML, /data-cart-line-total>\$1\.02/);
});

test("undo restores only the matching removal and rejects expired, replayed or foreign tokens", async t => {
  const server = await startCartServer(); t.after(server.close);
  const shopper = await server.shopper();
  await shopper.post("cart-add", selection);
  await shopper.post("cart-add", { ...selection, size: "M" });
  const first = await (await shopper.post("cart-remove", selection)).json();
  const oldToken = tokenFrom(first.cartHTML);
  const second = await (await shopper.post("cart-remove", { ...selection, size: "M" })).json();
  const undoToken = tokenFrom(second.cartHTML);
  assert.ok(undoToken && undoToken !== oldToken);
  assert.equal((await shopper.post("cart-restore", { undoToken: oldToken })).status, 409);
  const stranger = await server.shopper();
  assert.equal((await stranger.post("cart-restore", { undoToken })).status, 400);
  const restored = await (await shopper.post("cart-restore", { undoToken })).json();
  assert.deepEqual(restored.cart.items.map(l => l.size), ["M"]);
  assert.equal((await shopper.post("cart-restore", { undoToken })).status, 400);
  const removed = await (await shopper.post("cart-remove", { ...selection, size: "M" })).json();
  const session = await server.sessions.get(shopper.cookie.slice("mavora_session=".length));
  session.reactbd.undo.expires = Date.now() - 1;
  assert.equal((await shopper.post("cart-restore", { undoToken: tokenFrom(removed.cartHTML) })).status, 400);
});

test("undo rechecks stock, size and subsequent additions without changing the cart on failure", async t => {
  const server = await startCartServer(); t.after(server.close);
  const shopper = await server.shopper();
  const product = server.catalog.get(selection.productId);
  await shopper.post("cart-add", selection);
  const removed = await (await shopper.post("cart-remove", selection)).json();
  const undoToken = tokenFrom(removed.cartHTML);
  const stock = product.quantity;
  product.quantity = 0;
  assert.equal((await shopper.post("cart-restore", { undoToken })).status, 409);
  assert.equal((await (await shopper.get("/api/commerce/cart")).json()).items.length, 0);
  product.quantity = stock;
  const sizes = product.sizes;
  product.sizes = ["M"];
  assert.equal((await shopper.post("cart-restore", { undoToken })).status, 409);
  product.sizes = sizes;
  await shopper.post("cart-add", selection);
  assert.equal((await shopper.post("cart-restore", { undoToken })).status, 409);
  assert.equal((await (await shopper.get("/api/commerce/cart")).json()).items[0].count, 1);
  await shopper.post("cart-clear");
  assert.equal((await shopper.post("cart-restore", { undoToken })).status, 400);
});

test("native cart forms redirect and retain removal undo without JavaScript", async t => {
  const server = await startCartServer(); t.after(server.close);
  const shopper = await server.shopper();
  await shopper.post("cart-add", selection);
  const changed = await shopper.post("cart-quantity", { ...selection, count: "2", _return: "/cart/" }, true);
  assert.equal(changed.status, 303);
  assert.equal(changed.headers.get("location"), "/cart/");
  const removed = await shopper.post("cart-remove", { ...selection, _return: "/cart/" }, true);
  assert.equal(removed.status, 303);
  const html = await (await shopper.get("/cart/")).text();
  assert.match(html, /Your cart is empty/);
  const undoToken = tokenFrom(html);
  assert.ok(undoToken);
  assert.equal((await shopper.post("cart-restore", { undoToken, _return: "/cart/" }, true)).status, 303);
  const cart = await (await shopper.get("/api/commerce/cart")).json();
  assert.equal(cart.items[0].count, 2);
  assert.equal(cart.total, 270);
  assert.equal((await shopper.post("cart-remove", { ...selection, _csrf: "wrong" })).status, 403);
});
