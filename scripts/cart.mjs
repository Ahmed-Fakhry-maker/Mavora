import { CommerceError, cart, id, integer, text } from "./commerce-models.mjs";
import { createHash } from "node:crypto";
export function cartVersion(value) {
  return createHash("sha256").update(JSON.stringify({
    id: value.id,
    total: value.total,
    discountedTotal: value.discountedTotal,
    items: value.items.map(({ productId, count, price }) => ({ productId, count, price }))
      .sort((a, b) => a.productId.localeCompare(b.productId)),
  })).digest("hex");
}
export function cartService(client) {
  return {
    async get(session) {
      try {
        const value = cart(
          await client.request("/api/v2/cart", { token: session.token }),
        );
        delete session.cartUncertain;
        return value;
      } catch (error) {
        // Route's not-found response for users without a cart is treated as empty.
        if (error.status === 404) {
          delete session.cartUncertain;
          return { id: null, items: [], total: 0, discountedTotal: null };
        }
        throw error;
      }
    },
    async mutate(action, body, session) {
      if (session.cartUncertain)
        throw new CommerceError(
          "Reload your cart before making another change.",
          409,
          "reconcile_cart",
        );
      let path = "/api/v2/cart",
        method,
        data;
      if (action === "cart-add") {
        method = "POST";
        data = { productId: id(body.productId) };
      } else if (action === "cart-quantity") {
        method = "PUT";
        path += `/${id(body.productId)}`;
        data = { count: integer(body.count, "quantity", 1, 99) };
      } else if (action === "cart-remove") {
        method = "DELETE";
        path += `/${id(body.productId)}`;
      } else if (action === "cart-clear") method = "DELETE";
      else if (action === "cart-coupon") {
        method = "PUT";
        path += "/applyCoupon";
        data = { couponName: text(body.couponName, "coupon", 80) };
      } else throw new CommerceError("Unknown cart action.");
      try {
        await client.request(path, {
          method,
          body: data,
          token: session.token,
        });
        // Fetch the authoritative cart, including totals after coupon application.
        return await this.get(session);
      } catch (error) {
        if (error.code === "unknown_outcome" || error.status >= 500)
          session.cartUncertain = true;
        throw error;
      }
    },
  };
}
