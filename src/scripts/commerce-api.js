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
for (const form of document.querySelectorAll(".commerce-form")) {
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (pending) return;
    pending = true;
    const buttons = [...document.querySelectorAll(".commerce-form button")];
    buttons.forEach((button) => {
      button.disabled = true;
    });
    const status = form.querySelector(".commerce-feedback");
    status.textContent = "Submitting…";
    let completed = false;
    try {
      const data = Object.fromEntries(new FormData(form));
      const response = await fetch(form.action, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify(data),
        credentials: "same-origin",
        redirect: "error",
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
          location.assign("/account/sign-in/");
        else if (result.error?.code === "cart_changed") {
          status.replaceChildren(document.createTextNode(result.error.message + " "));
          const review = document.createElement("a");
          review.href = "/checkout/";
          review.className = "text-link";
          review.textContent = "Review updated checkout";
          status.append(review);
          completed = true;
        }
        else
          status.textContent =
            result.error?.message || "The change could not be completed.";
        return;
      }
      if (new URL(form.action).pathname === "/api/commerce/cart-add") {
        status.textContent = "Added to cart.";
        const count = document.querySelector("[data-cart-count]");
        if(count && Number.isInteger(result.cartCount)) count.textContent = result.cartCount;
      } else {
        completed = true;
        location.assign(result.redirect);
      }
    } catch {
      status.textContent =
        "The change was not confirmed. Reload this page to check the current state before trying again.";
      completed = true;
    } finally {
      // Avoid duplicate submissions during navigation or after an uncertain result.
      if (!completed) {
        pending = false;
        buttons.forEach((button) => {
          button.disabled = false;
        });
      }
    }
  });
}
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
