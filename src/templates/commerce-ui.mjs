import { escapeHTML as e, icon } from "./components.mjs";
export { e };
export const field = (
  name,
  label,
  {
    type = "text",
    value = "",
    required = true,
    min,
    max,
    autocomplete = "",
    step,
  } = {},
) =>
  `<label class="shop-field">${e(label)}<input name="${e(name)}" type="${e(type)}" value="${e(value)}"${required ? " required" : ""}${min != null ? ` min="${min}"` : ""}${max != null ? ` max="${max}"` : ""}${step ? ` step="${step}"` : ""}${autocomplete ? ` autocomplete="${autocomplete}"` : ""} maxlength="${type === "password" ? 128 : 500}"></label>`;
export function form(
  action,
  csrf,
  content,
  button,
  { back = "/account/", className = "", danger = false, buttonIcon = "" } = {},
) {
  return `<form method="post" action="/api/commerce/${e(action)}" class="commerce-form ${className}"><input type="hidden" name="_csrf" value="${e(csrf)}"><input type="hidden" name="_return" value="${e(back)}">${content}<button class="button${danger ? " shop-danger" : ""}" type="submit">${buttonIcon ? icon(buttonIcon) : ""}${e(button)}</button><p class="commerce-feedback" role="status" aria-live="polite"></p></form>`;
}
export const hidden = (name, value) =>
  `<input type="hidden" name="${e(name)}" value="${e(value)}">`;
export function price(value, currency) {
  const amount = new Intl.NumberFormat("en", {
    maximumFractionDigits: 2,
  }).format(value);
  return currency
    ? new Intl.NumberFormat("en", { style: "currency", currency }).format(value)
    : `${amount} · currency unconfirmed`;
}
export const shopNav = (active = "") => `<nav class="shop-nav" aria-label="Shop">${[
  ["/wishlist/", "Wishlist", "wishlist"],
  ["/account/", "Account", "account"],
  ["/account/addresses/", "Addresses", "addresses"],
  ["/account/orders/", "Orders", "orders"],
].map(([href, label, key]) => `<a href="${href}"${active === key ? ' aria-current="page"' : ""}>${label}</a>`).join("")}</nav>`;
export function shell(
  title,
  intro,
  body,
  { session, accountsEnabled = false, notice = "", heading = true, accountNavigation = true, pageType = "", serviceNotice = true, active = "" } = {},
) {
  return `<div class="wrap commerce-page ${e(pageType)}">${accountNavigation && accountsEnabled ? shopNav(active) : ""}${heading ? `<header class="shop-heading" data-enter><h1>${e(title)}</h1>${intro ? `<p class="lead">${e(intro)}</p>` : ""}</header>` : ""}${notice ? `<p class="shop-notice" role="status">${e(notice)}</p>` : ""}${session?.user ? `<div class="shop-session"><a class="text-link" href="/account/">Account</a>${form("logout", session.csrf, "", "Sign out", { back: "/shop/", className: "shop-inline" })}</div>` : ""}${body}${!accountsEnabled && serviceNotice ? `<div class="shop-service-note"><span>${icon("book")} Accounts and checkout are currently unavailable. You can still explore the full collection.</span><a href="/contact/#orders">Shopping help ${icon("arrow")}</a></div>` : ""}<script type="module" src="/scripts/commerce-api.js"></script></div>`;
}
export function pager(
  result,
  pathname,
  params = new URLSearchParams(),
  key = "page",
  label = "Shop pages",
) {
  if (!result.pages) return "";
  const link = (n, text) => {
    const q = new URLSearchParams(params);
    q.set(key, n);
    return `<a class="button button-light" href="${e(pathname)}?${e(q.toString())}">${e(text)}</a>`;
  };
  return `<nav class="shop-pagination" aria-label="${e(label)}">${result.page > 1 ? link(Math.min(result.pages, result.page - 1), "Previous") : ""}<span>Page ${result.page} of ${result.pages}</span>${result.page < result.pages ? link(result.page + 1, "Next") : ""}</nav>`;
}
