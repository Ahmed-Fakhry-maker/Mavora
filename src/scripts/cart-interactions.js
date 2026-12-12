const cartActions = new Set(["cart-quantity", "cart-remove", "cart-restore", "cart-clear"]);
let undoTimer;

export function scheduleCartUndo() {
  clearTimeout(undoTimer);
  const banner = document.querySelector("[data-cart-undo]");
  if (!banner) return;
  const remaining = Math.max(0, Math.min(60000, Number(banner.dataset.undoRemaining) || 0));
  const expire = () => {
    if (banner.closest('[aria-busy="true"]')) {
      undoTimer = setTimeout(expire, 250);
      return;
    }
    const focused = banner.contains(document.activeElement);
    banner.querySelector("form")?.remove();
    banner.querySelector("p").textContent = "The undo period has ended.";
    const feedback = document.querySelector("[data-cart-feedback]");
    if (feedback) feedback.textContent = "The undo period has ended.";
    if (focused) feedback?.focus({ preventScroll: true });
  };
  undoTimer = setTimeout(expire, remaining);
}

export function confirmCartAddition(status) {
  status.replaceChildren(document.createTextNode("Added to cart. "));
  const link = document.createElement("a");
  link.href = "/cart/";
  link.className = "text-link";
  link.textContent = "View cart";
  status.append(link);
}

export function updateCartInline(form, result, submitted) {
  const action = new URL(form.action).pathname.split("/").at(-1);
  const content = document.querySelector("[data-cart-content]");
  if (!content || !cartActions.has(action) || typeof result.cartHTML !== "string") return false;
  const rendered = new DOMParser().parseFromString(result.cartHTML, "text/html");
  const updated = rendered.querySelector("[data-cart-content]");
  if (!updated || !Array.isArray(result.cart?.items)) throw new Error("Missing updated cart");
  const focusedName = form.contains(document.activeElement) ? document.activeElement.name : "";
  content.replaceChildren(...updated.childNodes);
  for (const image of content.querySelectorAll("[data-shop-image]")) {
    image.addEventListener("error", () => { image.src = "/images/shop-unavailable.svg"; }, { once: true });
  }
  const feedback = document.querySelector("[data-cart-feedback]");
  const total = content.querySelector("[data-cart-total]")?.textContent;
  const message = {
    "cart-quantity": "Quantity updated.",
    "cart-remove": "Item removed. Undo is available for one minute.",
    "cart-restore": "Item restored to your cart.",
    "cart-clear": "Your cart is empty.",
  }[action];
  feedback.textContent = `${message}${total ? ` Cart total ${total}.` : ""}`;

  const row = [...content.querySelectorAll("[data-cart-product]")].find(element =>
    element.dataset.cartProduct === submitted.productId && element.dataset.cartSize === (submitted.size || ""));
  const focusTarget = action === "cart-remove"
    ? content.querySelector('[action="/api/commerce/cart-restore"] button')
    : row?.querySelector(focusedName === "count" ? '[name="count"]' : '[action="/api/commerce/cart-quantity"] button');
  (focusTarget || feedback).focus({ preventScroll: true });
  scheduleCartUndo();
  return true;
}

scheduleCartUndo();
