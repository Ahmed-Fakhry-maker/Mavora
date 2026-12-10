import { CommerceError, id, order, text } from "./commerce-models.mjs";
import { cartVersion } from "./cart.mjs";
export const checkoutBlocked = (attempt, cartId) => Boolean(attempt &&
  (attempt.state !== "confirmed" || attempt.cartId === cartId));
export function paymentURL(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new CommerceError("Invalid payment destination.", 502);
  }
  if (
    url.origin !== "https://checkout.stripe.com" ||
    url.username ||
    url.password ||
    !url.pathname.startsWith("/c/")
  )
    throw new CommerceError("Unapproved payment destination.", 502);
  return url.href;
}
export function orderService(
  client,
  carts,
  {
    origin,
    cashEnabled = false,
    onlineEnabled = false,
    ordersEnabled = false,
    currency,
    checkoutStore,
  } = {},
) {
  return {
    async history(session) {
      if (!ordersEnabled)
        throw new CommerceError(
          "Order history is unavailable until provider privacy checks are complete.",
          503,
          "feature_disabled",
        );
      const result = await client.request(
        `/api/v1/orders/user/${id(session.user.id)}`,
        { token: session.token },
      );
      const rows = Array.isArray(result) ? result : result.data;
      if (!Array.isArray(rows))
        throw new CommerceError("Unsupported order history response.", 502);
      const orders = rows.map(value => order(value,
        value._id === session.checkoutAttempt?.orderId ? session.checkoutAttempt.order?.items || [] : []));
      if (orders.some((o) => o.userId !== session.user.id))
        throw new CommerceError(
          "The provider returned inconsistent order ownership.",
          502,
          "ownership",
        );
      return orders.sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
    },
    async checkout(action, body, session) {
      if (
        !ordersEnabled ||
        !currency ||
        !(action === "order-cash" ? cashEnabled : onlineEnabled)
      )
        throw new CommerceError(
          "This checkout method has not been enabled for this shop.",
          503,
          "feature_disabled",
        );
      if (
        checkoutBlocked(session.checkoutAttempt, body.cartId)
      )
        throw new CommerceError(
          "A checkout was already submitted. Check order history before contacting the shop operator. Do not submit it again.",
          409,
          "checkout_pending",
        );
      const current = await carts.get(session);
      if (!current.id || !current.items.length)
        throw new CommerceError("Your cart is empty.");
      if (id(body.cartId) !== current.id)
        throw new CommerceError(
          "Your cart changed. Review it before checking out.",
          409,
        );
      if (body.cartVersion != null && body.cartVersion !== cartVersion(current))
        throw new CommerceError(
          "Your cart quantities or prices changed. Review checkout again before placing your order.",
          409,
          "cart_changed",
        );
      const shippingAddress = {
        details: text(typeof body.details === "string" ? body.details.trim() : body.details, "address details", 500),
        phone: text(typeof body.phone === "string" ? body.phone.trim() : body.phone, "phone", 30, 7),
        city: text(typeof body.city === "string" ? body.city.trim() : body.city, "city", 80),
      };
      if (action === "order-cash")
        shippingAddress.postalCode = text(typeof body.postalCode === "string" ? body.postalCode.trim() : body.postalCode, "postal code", 20);
      if (
        !checkoutStore ||
        !(await checkoutStore.claimCheckout(session.user.id, current.id))
      )
        throw new CommerceError(
          "This cart has already been submitted. Check your orders before contacting the shop operator.",
          409,
          "checkout_pending",
        );
      // Persist this intent BEFORE calling the provider (the controller supplies the hook).
      session.checkoutAttempt = {
        cartId: current.id,
        state: "pending",
        started: Date.now(),
      };
      await session.persist();
      try {
        if (action === "order-cash") {
          const result = await client.request(`/api/v2/orders/${current.id}`, {
            method: "POST",
            token: session.token,
            body: { shippingAddress },
          });
          const created = order(result.data, current.items);
          if (created.userId !== session.user.id)
            throw new CommerceError(
              "The provider returned inconsistent order ownership.",
              502,
            );
          session.checkoutAttempt = {
            ...session.checkoutAttempt,
            state: "confirmed",
            orderId: created.id,
            order: created,
          };
          return { order: created };
        }
        const result = await client.request(
          `/api/v1/orders/checkout-session/${current.id}`,
          {
            method: "POST",
            token: session.token,
            body: { shippingAddress },
            query: { url: origin },
          },
        );
        const redirect = paymentURL(result.session?.url);
        session.checkoutAttempt.state = "redirected";
        session.checkoutAttempt.redirect = redirect;
        return { redirect };
      } catch (error) {
        // A definitive rejection permits a corrected submission. Unknown outcomes remain blocked.
        if (error.status < 500) {
          delete session.checkoutAttempt;
          await checkoutStore.releaseCheckout(session.user.id, current.id);
        } else session.checkoutAttempt.state = "unknown";
        throw error;
      }
    },
  };
}
