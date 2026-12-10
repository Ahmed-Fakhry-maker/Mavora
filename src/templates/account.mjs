import { e, field, form, hidden, shell } from "./commerce-ui.mjs";
import { shopCard } from "./shop.mjs";
export function accountPage({
  view,
  session,
  addresses = [],
  wishlist = [],
  currency,
  next = "/account/",
  ...options
}) {
  const csrf = session.csrf;
  let title, body;
  const email = () =>
    field("email", "Email", { type: "email", autocomplete: "email" });
  const password = (
    name = "password",
    label = "Password",
    autocomplete = "current-password",
  ) => field(name, label, { type: "password", autocomplete });
  const phone = (value = "") =>
    field("phone", "Phone", { type: "tel", value, autocomplete: "tel" });
  if (view === "sign-in" || view === "register") {
    const register = view === "register";
    title = register ? "Create your shop account" : "Sign in to the shop";
    body = `<div class="shop-account-panel">${form(view, csrf, hidden("next", next) + (register ? field("name", "Name", { autocomplete: "name" }) : "") + email() + password("password", "Password (at least 8 characters)", register ? "new-password" : "current-password") + (register ? password("rePassword", "Repeat password", "new-password") + phone() : ""), register ? "Create account" : "Sign in", { back: next })}<div class="shop-account-links"><a href="/account/${register ? "sign-in" : "register"}/">${register ? "Already have an account? Sign in" : "Create an account"}</a><a href="/account/forgot-password/">Forgot your password?</a></div></div>`;
  } else if (
    ["forgot-password", "verify-reset", "reset-password"].includes(view)
  ) {
    title = {
      "forgot-password": "Reset your password",
      "verify-reset": "Verify your reset code",
      "reset-password": "Choose a new password",
    }[view];
    const content =
      view === "forgot-password"
        ? email()
        : view === "verify-reset"
          ? field("resetCode", "Reset code", { autocomplete: "one-time-code" })
          : password(
              "newPassword",
              "New password (at least 8 characters)",
              "new-password",
            ) + password("rePassword", "Repeat password", "new-password");
    body = `<div class="shop-account-panel">${form(view, csrf, content, view === "forgot-password" ? "Send reset code" : view === "verify-reset" ? "Verify code" : "Reset password")}<a class="text-link" href="/account/sign-in/">Back to sign in</a></div>`;
  } else if (view === "addresses") {
    title = "Saved addresses";
    body = `<div class="shop-split"><section><h2>Your addresses</h2>${addresses.length ? addresses.map((a) => `<article class="shop-row"><h3>${e(a.name)}</h3><p>${e(a.details)} · ${e(a.city)}</p><p>${e(a.phone)}</p>${form("address-remove", csrf, hidden("addressId", a.id), "Remove address", { back: "/account/addresses/", danger: true })}</article>`).join("") : "<p>No addresses saved.</p>"}</section><section><h2>Add an address</h2>${form("address-add", csrf, field("name", "Address name") + field("details", "Street and delivery details", { autocomplete: "street-address" }) + field("city", "City", { autocomplete: "address-level2" }) + phone(), "Save address", { back: "/account/addresses/" })}<p>To change an address, remove it and save a new one.</p></section></div>`;
  } else if (view === "wishlist") {
    title = "Your wishlist";
    body = wishlist.length
      ? `<p>Save products for later and add them to your cart when you’re ready. Adding an item keeps it in your wishlist.</p><div class="shop-grid">${wishlist.map((p) => `<div>${shopCard(p, currency, 2, { ...options, session })}${form("wishlist-remove", csrf, hidden("productId", p.id), "Remove from wishlist", { back: "/wishlist/", danger: true })}</div>`).join("")}</div>`
      : '<div class="shop-empty"><h2>Your wishlist is empty</h2><a class="button" href="/shop/">Find products</a></div>';
  } else {
    title = "Your shop account";
    body = `<div class="shop-split"><section><h2>Profile</h2>${form("profile", csrf, field("name", "Name", { value: session.user.name, autocomplete: "name" }) + field("email", "Email", { type: "email", value: session.user.email, autocomplete: "email" }) + phone(session.user.phone), "Save profile")}</section><section><h2>Change password</h2>${form("change-password", csrf, password("currentPassword", "Current password") + password("password", "New password (at least 8 characters)", "new-password") + password("rePassword", "Repeat password", "new-password"), "Change password")}<p>You will need to sign in again after changing your password.</p></section></div>`;
    body += `<div class="shop-session">${form("logout", csrf, "", "Sign out", { back: "/shop/", className: "shop-inline" })}</div>`;
  }
  return shell(
    title,
    "Manage your account, saved products and delivery addresses.",
    options.accountsEnabled ? body : "",
    { ...options, session },
  );
}
