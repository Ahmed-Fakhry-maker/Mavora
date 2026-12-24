import { confirmCartAddition, updateCartInline } from "./cart-interactions.js";

for (const toggle of document.querySelectorAll("[data-toggle-password]")) {
  toggle.hidden = false;
  toggle.addEventListener("click", () => {
    const visible = toggle.getAttribute("aria-pressed") !== "true";
    const inputs = toggle.form.querySelectorAll('[autocomplete="current-password"], [autocomplete="new-password"]');
    for (const input of inputs) input.type = visible ? "text" : "password";
    toggle.setAttribute("aria-pressed", String(visible));
    toggle.textContent = `${visible ? "Hide" : "Show"} ${inputs.length > 1 ? "passwords" : "password"}`;
  });
}

// Native forms remain usable without JavaScript.
// The native disclosure remains usable if JavaScript is unavailable.
const filters = document.querySelector(".filter-disclosure");
if (filters && window.matchMedia("(max-width: 850px)").matches) filters.open = false;

const mainImage = document.querySelector(".shop-main-image");
for (const view of document.querySelectorAll("[data-gallery-view]")) {
  view.addEventListener("click", event => {
    if (!mainImage || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    mainImage.src = view.href;
    mainImage.alt = view.querySelector("img").alt;
    document.querySelectorAll("[data-gallery-view]").forEach(item => item.removeAttribute("aria-current"));
    view.setAttribute("aria-current", "true");
  });
}

window.addEventListener("pageshow", event => {
  if (event.persisted) location.reload();
});
let pending = false;
document.addEventListener("submit", async (event) => {
    const form = event.target;
    if (!(form instanceof HTMLFormElement) || !form.matches(".commerce-form")) return;
    event.preventDefault();
    if (pending) return;
    pending = true;
    const data = Object.fromEntries(new FormData(form));
    const controls = [...document.querySelectorAll('.commerce-form button, [data-cart-content] input:not([type="hidden"])')]
      .map(element => ({ element, disabled: element.disabled }));
    controls.forEach(({ element }) => {
      element.disabled = true;
    });
    const cartContent = form.closest("[data-cart-content]");
    cartContent?.setAttribute("aria-busy", "true");
    const status = form.querySelector(".commerce-feedback");
    status.textContent = "Submitting…";
    let completed = false;
    // Without an answer the outcome is unknown: say so, and never send it again.
    const patience = new AbortController();
    const timer = setTimeout(() => patience.abort(), 20000);
    try {
      const response = await fetch(form.action, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify(data),
        credentials: "same-origin",
        redirect: "error",
        signal: patience.signal,
      });
      const result = await response.json();
      if (!response.ok) {
        if (
          ["unknown_outcome", "reconcile_cart", "checkout_pending"].includes(
            result.error?.code,
          )
        ) {
          status.textContent =
            result.error.message +
            " Reload this page to check the current state.";
          // A form with an uncertain outcome cannot be submitted again from this document.
          completed = true;
        } else if (result.error?.code === "unauthorized")
          location.assign(new URL(form.action).pathname.includes("/shopper-") ? "/account/" : "/account/sign-in/");
        else if (result.error?.code === "cart_changed") {
          status.replaceChildren(document.createTextNode(result.error.message + " "));
          const review = document.createElement("a");
          review.href = cartContent ? "/cart/" : "/checkout/";
          review.className = "text-link";
          review.textContent = cartContent ? "Reload your cart" : "Review updated checkout";
          status.append(review);
          completed = true;
        }
        else
          status.textContent =
            result.error?.message || "The change could not be completed.";
        return;
      }
      const action = new URL(form.action).pathname.split("/").pop();
      const count = document.querySelector("[data-cart-count]");
      if (count && Number.isInteger(result.cartCount)) {
        count.textContent = result.cartCount;
        count.closest("a").setAttribute("aria-label", `Cart ${result.cartCount} items`);
      }
      if (updateCartInline(form, result, data)) {
        // Delegated submission also handles the replacement's native forms.
      } else if (action === "compare-add" || action === "compare-remove") {
        const selected = result.compared.includes(data.productId);
        document.querySelectorAll("[data-compare-count]").forEach(node => node.textContent = `(${result.compared.length})`);
        if (location.pathname === "/shop/compare/") {
          completed = true;
          location.assign(result.redirect);
        } else {
          form.action = `/api/commerce/${selected ? "compare-remove" : "compare-add"}`;
          (form.querySelector(".button-label") || form.querySelector("button")).textContent = selected ? "Remove from comparison" : "Compare";
          status.textContent = selected ? "Added to comparison." : "Removed from comparison.";
          if (selected) {
            const comparison = document.createElement("a");
            comparison.href = "/shop/compare/";
            comparison.className = "text-link";
            comparison.textContent = "View comparison";
            status.append(document.createTextNode(" "), comparison);
          }
        }
      } else if (form.matches(".card-save")) {
        const saved = action === "wishlist-add";
        const label = form.querySelector(".button-label");
        form.action = `/api/commerce/${saved ? "wishlist-remove" : "wishlist-add"}`;
        label.textContent = saved
          ? label.textContent.replace(/^Save (.*) to wishlist$/, "Remove $1 from wishlist")
          : label.textContent.replace(/^Remove (.*) from wishlist$/, "Save $1 to wishlist");
        status.textContent = saved ? "Saved to your wishlist." : "Removed from your wishlist.";
        setTimeout(() => { status.textContent = ""; }, 4000);
      } else if (action === "cart-add") {
        confirmCartAddition(status);
      } else {
        completed = true;
        location.assign(result.redirect);
      }
    } catch {
      const feedback = status.isConnected ? status : document.querySelector("[data-cart-feedback]");
      feedback.textContent =
        "The change was not confirmed. Reload this page to check the current state before trying again.";
      completed = true;
    } finally {
      clearTimeout(timer);
      // Avoid duplicate submissions during navigation or after an uncertain result.
      if (!completed) {
        pending = false;
        controls.forEach(({ element, disabled }) => {
          element.disabled = disabled;
        });
      }
      cartContent?.removeAttribute("aria-busy");
    }
});
for (const image of document.querySelectorAll("[data-shop-image]")) {
  if (image.complete && !image.naturalWidth) image.src = "/images/shop-unavailable.svg";
  image.addEventListener(
    "error",
    () => {
      image.src = "/images/shop-unavailable.svg";
    },
    { once: true },
  );
}
const addressChoice = document.querySelector("[data-address-choice]");
const checkoutForm = document.querySelector(".shop-checkout-form");
if (addressChoice && checkoutForm) {
  const select = addressChoice.querySelector("[data-shipping-address]");
  const keys = ["details", "phone", "city", "postalCode"];
  const status = checkoutForm.querySelector("[data-address-status]");
  select.addEventListener("change", () => {
    const selected = select.selectedOptions[0];
    for (const key of keys)
      addressChoice.querySelector(`[data-address-preview="${key}"]`).textContent = selected.dataset[key] || "";
  });
  addressChoice.addEventListener("submit", event => {
    event.preventDefault();
    if (pending) return;
    const selected = select.selectedOptions[0];
    for (const key of keys)
      checkoutForm.elements[key].value = selected.dataset[key] || "";
    status.textContent = "Saved address applied. Review or change the delivery details for this order. Your saved addresses will stay the same.";
    checkoutForm.elements.details.focus();
  });
  addressChoice.querySelector("[data-new-shipping-address]").addEventListener("click", event => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (pending) return;
    for (const key of keys) checkoutForm.elements[key].value = "";
    status.textContent = "Enter the delivery details for this order. Your saved addresses will stay the same.";
    checkoutForm.elements.details.focus();
  });
  checkoutForm.addEventListener("input", event => {
    if (keys.includes(event.target.name))
      status.textContent = "Delivery details changed for this order. Your saved addresses will stay the same.";
  });
}
const paymentMethod = document.querySelector("[data-payment-method]");
function updatePaymentMethod() {
  if (!paymentMethod) return;
  const form = paymentMethod.closest("form");
  form.querySelector('[name="postalCode"]').required = paymentMethod.value === "cash";
  form.querySelector('button[type="submit"]').textContent = paymentMethod.value === "cash"
    ? "Place cash order" : "Continue to payment";
}
paymentMethod?.addEventListener("change", updatePaymentMethod);
updatePaymentMethod();
