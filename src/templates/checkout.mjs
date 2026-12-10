import { e, field, form, hidden, price, shell } from "./commerce-ui.mjs";
export function cartPage({ cart, session, currency, ...options }) {
  const body = cart.items.length
    ? `<div class="shop-split"><section><h2>Cart items</h2>${cart.items.map((line) => `<article class="shop-cart-row"><img src="${e(line.image)}" alt="" width="120" height="120" data-shop-image><div><h3><a href="/shop/products/${line.productId}/">${e(line.title)}</a></h3><p>${e(price(line.price, currency))} each</p>${form("cart-quantity", session.csrf, hidden("productId", line.productId) + field("count", "Quantity", { type: "number", min: 1, max: 99, value: line.count }), "Update quantity", { back: "/cart/", className: "shop-inline" })}${form("cart-remove", session.csrf, hidden("productId", line.productId), "Remove item", { back: "/cart/", danger: true })}</div></article>`).join("")}${form("cart-clear", session.csrf, "", "Empty cart", { back: "/cart/", danger: true })}</section><aside class="shop-summary"><h2>Cart total</h2><p class="shop-price">${e(price(cart.discountedTotal ?? cart.total, currency))}</p>${cart.discountedTotal == null ? "" : `<p>Before coupon: ${e(price(cart.total, currency))}</p>`}<p>Totals supplied by Route. Shipping and final order charges must be confirmed at checkout.</p>${form("cart-coupon", session.csrf, field("couponName", "Coupon code"), "Apply coupon", { back: "/cart/" })}<a class="button" href="/checkout/">Review checkout</a></aside></div>`
    : '<div class="shop-empty"><h2>Your cart is empty</h2><a class="button" href="/shop/">Browse shop products</a></div>';
  return shell(
    "Your cart",
    "Review the provider’s current quantities and totals.",
    body,
    { ...options, session },
  );
}
export function checkoutPage({
  cart,
  addresses = [],
  session,
  currency,
  cashEnabled,
  onlineEnabled,
  ordersEnabled,
  ...options
}) {
  const shipping =
    hidden("cartId", cart.id) +
    field("details", "Street and delivery details", {
      autocomplete: "street-address",
    }) +
    field("phone", "Phone", { type: "tel", autocomplete: "tel" }) +
    field("city", "City", { autocomplete: "address-level2" });
  const enabled = ordersEnabled && currency;
  const addressChoice = addresses.length
    ? `<label class="shop-field">Use a saved address<select data-shipping-address><option value="">Enter a new address</option>${addresses.map((a) => `<option value="${a.id}" data-details="${e(a.details)}" data-phone="${e(a.phone)}" data-city="${e(a.city)}">${e(a.name)} — ${e(a.city)}</option>`).join("")}</select></label>`
    : "";
  const body = !cart.items.length
    ? '<p>Your cart is empty. <a class="text-link" href="/shop/">Browse products</a></p>'
    : `<div class="shop-split"><section><h2>Delivery and payment</h2>${enabled && (cashEnabled || onlineEnabled) ? `${addressChoice}${cashEnabled ? form("order-cash", session.csrf, shipping + field("postalCode", "Postal code", { autocomplete: "postal-code" }) + "<p>Submitting creates a cash order with the provider. Pay according to the provider’s delivery terms.</p>", "Place cash order", { back: "/account/orders/" }) : ""}${onlineEnabled ? form("order-online", session.csrf, shipping, "Continue to payment", { back: "/checkout/return/" }) : ""}` : '<p class="shop-notice">Purchasing is unavailable while currency, order privacy and checkout contracts await verification. Your cart has not been submitted.</p>'}${session.checkoutAttempt ? '<p class="shop-notice">A checkout has already been submitted. Check order history before trying again. Contact the shop operator if its outcome is unknown.</p>' : ""}</section><aside class="shop-summary"><h2>Review your cart</h2>${cart.items.map((l) => `<p>${e(l.title)} × ${l.count}</p>`).join("")}<p class="shop-price">${e(price(cart.discountedTotal ?? cart.total, currency))}</p><a class="text-link" href="/cart/">Edit cart</a></aside></div>`;
  return shell(
    "Checkout",
    "Confirm your delivery details before submitting an order.",
    body,
    { ...options, session },
  );
}
export function ordersPage({
  orders = [],
  returning = false,
  session,
  currency,
  ...options
}) {
  const body = `${returning ? '<p class="shop-notice">Returning from payment does not confirm success. The payment states below come from Route order history. A missing order may still be pending; do not submit another payment.</p>' : ""}${orders.length ? orders.map((o) => `<article class="shop-row"><h2 class="shop-card-title">Order ${e(o.id)}</h2><p>${e(o.createdAt)} · ${e(o.method)}</p><p>${o.paid ? "Paid" : o.method === "cash" ? "Payment due on delivery" : "Payment not confirmed"} · ${o.delivered ? "Delivered" : "Delivery not confirmed"}</p>${o.items.map((l) => `<p>${e(l.title)} × ${l.count}</p>`).join("")}<p class="shop-price">${e(price(o.total, currency))}</p></article>`).join("") : "<p>No orders returned by the provider.</p>"}`;
  return shell(
    returning ? "Check your payment status" : "Your orders",
    "Order status supplied by Route for your signed-in account.",
    body,
    { ...options, session },
  );
}
