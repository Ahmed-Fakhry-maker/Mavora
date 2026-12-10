import { e, field, form, hidden, price, shell } from "./commerce-ui.mjs";
import { cartVersion } from "../../scripts/cart.mjs";
import { checkoutBlocked, paymentURL } from "../../scripts/orders.mjs";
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
  selectedAddress,
  values,
  addressesUnavailable = false,
  session,
  currency,
  cashEnabled,
  onlineEnabled,
  ordersEnabled,
  ...options
}) {
  const enabled = ordersEnabled && currency;
  const previewAddress = selectedAddress || addresses[0];
  const addressChoice = addresses.length
    ? `<form action="/checkout/#delivery-details" method="get" class="shop-address-choice" data-address-choice><p>Saved addresses found. Review an address and apply it, or enter different delivery details below.</p><label class="shop-field">Use a saved address<select name="addressId" data-shipping-address>${addresses.map((a) => `<option value="${e(a.id)}"${previewAddress.id === a.id ? " selected" : ""} data-details="${e(a.details)}" data-phone="${e(a.phone)}" data-city="${e(a.city)}" data-postal-code="${e(a.postalCode || "")}">${e(a.name)} — ${e(a.city)}</option>`).join("")}</select></label><address class="shop-address-preview" aria-label="Saved address preview" aria-live="polite"><span data-address-preview="details">${e(previewAddress.details)}</span><span data-address-preview="city">${e(previewAddress.city)}</span><span data-address-preview="postalCode">${e(previewAddress.postalCode || "")}</span><span data-address-preview="phone">${e(previewAddress.phone)}</span></address><div class="shop-address-actions"><button class="button button-light" type="submit">Apply saved address</button><a class="text-link" href="/checkout/#delivery-details" data-new-shipping-address>Enter a different address</a></div></form>`
    : "";
  const shippingValues = values || selectedAddress || {};
  const method = values?.paymentMethod === "online" && onlineEnabled ? "online" : cashEnabled ? "cash" : "online";
  const shipping = `<div id="delivery-details" tabindex="-1"><p data-address-status role="status">${selectedAddress ? "Saved address applied. " : ""}Review or change the delivery details for this order. Your saved addresses will stay the same.</p></div>` + hidden("cartId", cart.id) + hidden("cartVersion", cartVersion(cart)) +
    field("details", "Street and delivery details", { value: shippingValues.details, autocomplete: "street-address" }) +
    field("phone", "Phone", { value: shippingValues.phone, type: "tel", autocomplete: "tel" }) +
    field("city", "City", { value: shippingValues.city, autocomplete: "address-level2" }) +
    field("postalCode", "Postal code (required for cash orders)", { value: shippingValues.postalCode, required: cashEnabled && !onlineEnabled, autocomplete: "postal-code" });
  const payment = `<label class="shop-field">Payment method<select name="paymentMethod" data-payment-method>${cashEnabled ? `<option value="cash"${method === "cash" ? " selected" : ""}>Cash on delivery</option>` : ""}${onlineEnabled ? `<option value="online"${method === "online" ? " selected" : ""}>Online payment</option>` : ""}</select></label><p>${cashEnabled ? "Cash orders are payable on delivery. " : ""}${onlineEnabled ? "For online payment, you’ll continue to the payment provider before paying." : ""}</p>`;
  const blocked = checkoutBlocked(session.checkoutAttempt, cart.id);
  const delivery = !enabled || !(cashEnabled || onlineEnabled)
    ? '<p class="shop-notice">Checkout is currently unavailable. Your items are still in your cart.</p><a class="text-link" href="/contact/#orders">Get shopping help</a>'
    : blocked
      ? `<p class="shop-notice">A checkout has already been submitted. Check your orders before placing another order. Contact the shop if the outcome is still unknown.</p>${resumePayment(session.checkoutAttempt)}<a class="text-link" href="/account/orders/">Check your orders</a>`
      : `${addressesUnavailable ? '<p class="shop-notice">Saved addresses could not be loaded. Enter your delivery details below.</p>' : ""}${addressChoice}${form("checkout", session.csrf, shipping + payment, "Continue with selected payment", { back: "/checkout/", className: "shop-checkout-form" })}`;
  const body = !cart.items.length
    ? '<p>Your cart is empty. <a class="text-link" href="/shop/">Browse products</a></p>'
    : `<div class="shop-split shop-checkout-split"><aside class="shop-summary"><h2>Review your cart</h2>${cart.items.map((l) => `<p>${e(l.title)} × ${l.count}<br>${e(price(l.price * l.count, currency))}</p>`).join("")}${cart.discountedTotal == null ? "" : `<p>Before coupon: ${e(price(cart.total, currency))}</p>`}<p class="shop-price">Cart total: ${e(price(cart.discountedTotal ?? cart.total, currency))}</p><p>Shipping and tax have not been supplied yet. The order or payment provider will confirm the final charges.</p><a class="text-link" href="/cart/">Edit cart</a></aside><section><h2>Delivery and payment</h2>${delivery}</section></div>`;
  return shell(
    "Checkout",
    "Confirm your delivery details before submitting an order.",
    body,
    { ...options, session },
  );
}
function resumePayment(attempt) {
  if (attempt?.state !== "redirected" || !attempt.redirect) return "";
  try {
    return `<a class="button" href="${e(paymentURL(attempt.redirect))}">Continue existing payment</a>`;
  } catch { return ""; }
}
const orderDate = (value) => value
  ? `<time datetime="${e(value)}">${e(new Intl.DateTimeFormat("en", { dateStyle: "medium", timeZone: "UTC" }).format(new Date(value)))}</time>`
  : "Date unavailable";
function orderDetails(o, currency) {
  const shipping = o.shippingAddress;
  return `<details class="shop-order-details"><summary>View order details</summary><h3>Items</h3>${o.items.map(l => `<div class="shop-cart-row"><img src="${e(l.image)}" alt="" width="100" height="100" loading="lazy" data-shop-image><div><p>${l.productId ? `<a class="text-link" href="/shop/products/${e(l.productId)}/">${e(l.title)}</a>` : e(l.title)}</p><p>${l.count} × ${e(price(l.price, currency))}</p><p>${e(price(l.price * l.count, currency))}</p></div></div>`).join("")}${shipping ? `<h3>Delivery address</h3><address>${e(shipping.details)}<br>${e(shipping.city)}${shipping.postalCode ? ` · ${e(shipping.postalCode)}` : ""}<br>${e(shipping.phone)}</address>` : "<p>Delivery address not supplied for this order.</p>"}<dl class="shop-order-totals">${o.shippingPrice == null ? "" : `<div><dt>Shipping</dt><dd>${e(price(o.shippingPrice, currency))}</dd></div>`}${o.taxPrice == null ? "" : `<div><dt>Tax</dt><dd>${e(price(o.taxPrice, currency))}</dd></div>`}<div><dt>Order total</dt><dd>${e(price(o.total, currency))}</dd></div></dl>${o.paid && o.paidAt ? `<p>Paid ${orderDate(o.paidAt)}</p>` : ""}${o.delivered && o.deliveredAt ? `<p>Delivered ${orderDate(o.deliveredAt)}</p>` : ""}<p class="muted">Order reference: ${e(o.id)}</p></details>`;
}
export function ordersPage({
  orders = [],
  returning = false,
  session,
  currency,
  ...options
}) {
  const confirmed = session.checkoutAttempt?.state === "confirmed" ? session.checkoutAttempt.order : null;
  const visibleOrders = confirmed && !orders.some(o => o.id === confirmed.id) ? [confirmed, ...orders] : orders;
  const receipt = confirmed && visibleOrders.find(o => o.id === confirmed.id);
  const receiptMessage = receipt ? `Your cash order ${e(receipt.number ?? receipt.id)} was received. ${receipt.paid ? "Payment confirmed." : "Payment is due on delivery."}` : "";
  const body = `${returning ? '<p class="shop-notice">Returning from payment does not confirm success. The payment states below come from Route order history. A missing order may still be pending; do not submit another payment.</p>' : ""}${confirmed ? `<p class="shop-notice" role="status">${receiptMessage}</p>` : ""}${session.checkoutAttempt && session.checkoutAttempt.state !== "confirmed" ? `<p class="shop-notice">Your latest checkout is awaiting confirmation. If you cannot establish its outcome, contact the shop before placing another order.</p>${resumePayment(session.checkoutAttempt)}` : ""}<div class="shop-order-actions"><a class="text-link" href="${returning ? "/checkout/return/" : "/account/orders/"}">Refresh order status</a><a class="text-link" href="/shop/">Continue shopping</a></div>${visibleOrders.length ? visibleOrders.map((o) => `<article class="shop-row shop-order"><h2 class="shop-card-title">Order ${e(o.number ?? o.id)}</h2><p>${orderDate(o.createdAt)} · ${e(o.method === "cash" ? "Cash on delivery" : o.method === "card" ? "Online payment" : o.method)}</p><p>${o.paid ? "Paid" : o.method === "cash" ? "Payment due on delivery" : "Payment not confirmed"} · ${o.delivered ? "Delivered" : "Delivery not confirmed"}</p><p>${o.items.reduce((sum, l) => sum + l.count, 0)} items</p><p class="shop-price">${e(price(o.total, currency))}</p>${orderDetails(o, currency)}</article>`).join("") : '<div class="shop-empty"><h2>No orders yet</h2><p>Your confirmed orders will appear here.</p><a class="button" href="/shop/">Browse products</a></div>'}`;
  return shell(
    returning ? "Check your payment status" : "Your orders",
    "Order status supplied by Route for your signed-in account.",
    body,
    { ...options, session },
  );
}
