import { CommerceError } from "./commerce-models.mjs";
import { guestShop } from "./guest-shop.mjs";
import { emptyShopping } from "./shoppers.mjs";
import { errorFields, log } from "./log.mjs";
import { safeReturn } from "./shop-forms.mjs";

// Browsing and shopping on the running shop: its pages, the cart, wishlist,
// comparison, browsing history and reviews. guest-shop.mjs renders and changes
// them; this connects it to the request's state `req` and to storage.
export function shopping({ store, catalog, config, firebaseAuth, moderation }) {
  // What guest-shop needs for one request. Without storage, products are still shown.
  function context(req, storageDown) {
    const { request, url, path, html, json, redirect } = req;
    // Browsing history is optional: it must never revive a session or break a page.
    const recordView = async (productId) => {
      if (request.method !== "GET" || storageDown) return;
      try {
        await store.change(req.sid, ({ reactbd }) => {
          reactbd.recent = [productId, ...(reactbd.recent || []).filter((id) => id !== productId)].slice(0, 10);
        });
      } catch (error) {
        if (!(error instanceof CommerceError))
          log("error", "Browsing history was not saved.", { error: errorFields(error) });
      }
    };
    return {
      catalog: catalog.read(), currency: config.currency || "USD", path, url, html, json, redirect,
      reviews: async (productId) => {
        if (storageDown) return null;
        try { return await store.reviews(productId, req.session.reviewerId); }
        catch (error) {
          if (error.code === "storage_unavailable") return null;
          throw error;
        }
      },
      waitingReviews: () => moderation.waiting(req.session),
      notice: storageDown ? "Carts and accounts are temporarily unavailable. You can still browse products." : undefined,
      durable: store.persistent, authProvider: firebaseAuth?.provider, authConfigured: firebaseAuth?.configured, googleEnabled: !!firebaseAuth?.google,
      next: safeReturn(url.searchParams.get("next")), recordView,
    };
  }
  const render = (req, shared) => guestShop({ ...shared, session: req.session }).render();
  // A shopping change, after its form, limits and lock were checked. Returns where to go next, if it says.
  async function change(req, shared, action, body) {
    if (action.startsWith("shopper-review")) {
      req.session = await store.review(req.sid, action, body, shared.catalog);
      if (action === "shopper-review-report")
        log("info", "A review was reported.", { productId: body.productId, reviewId: body.reviewId, reason: body.reason });
      return `/shop/products/${body.productId}/`;
    }
    // This edit may run twice after a database deadlock, always on fresh state.
    const { session, result } = await store.change(req.sid, (latest) =>
      guestShop({ ...shared, session: latest }).change(action, body));
    req.session = session;
    return result;
  }
  // The answer to any change: JSON for scripts, otherwise the next page.
  function reply(req, shared, action, body, destination) {
    req.session.reactbd ??= emptyShopping();
    const shop = guestShop({ ...shared, session: structuredClone(req.session) });
    destination ||= safeReturn(body._return, action.startsWith("wishlist-") ? "/wishlist/" : action.startsWith("compare-") ? "/shop/compare/" : action === "recent-clear" ? "/shop/recent/" : "/cart/");
    if (req.wantsJSON) req.json(200, { redirect: destination, cartCount: shop.count(), compared: req.session.reactbd.compared || [], ...(["cart-quantity", "cart-remove", "cart-restore", "cart-clear"].includes(action) ? { cart: shop.cart(), cartHTML: shop.cartHTML() } : {}) });
    else req.redirect(destination);
  }
  return { context, render, change, reply };
}
