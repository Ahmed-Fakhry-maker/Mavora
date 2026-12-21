import { e, field, form, hidden, price, shell } from "./commerce-ui.mjs";
import { guestCard } from "./guest.mjs";
import { sellingPrice } from "../../scripts/reactbd.mjs";
import { authPage } from "./auth.mjs";

export function shoppingTools(session) {
  return `<nav class="shopping-tools" aria-label="Shopping tools"><a href="/shop/finder/">Find your product</a><a href="/shop/compare/">Compare products <span data-compare-count>(${session?.reactbd?.compared?.length || 0})</span></a><a href="/shop/recent/">Recently viewed</a><a href="/account/">${session?.shopper ? "Your profile" : "Save your shopping"}</a></nav>`;
}

export function comparePage(products, options) {
  const { session, currency } = options;
  const rows = [
    ["Demo price", (p) => e(price(sellingPrice(p), currency))],
    ["Department", (p) => e(p.category.name)],
    ["Brand", (p) => e(p.brand?.name || "Not supplied")],
    [
      "Provider rating",
      (p) => (p.rating == null ? "Not supplied" : `${p.rating} / 5`),
    ],
    [
      "Availability",
      (p) =>
        p.quantity == null
          ? "Not supplied"
          : p.quantity === 0
            ? "Out of stock"
            : `${p.quantity} in stock`,
    ],
    ["Available sizes", (p) => e(p.sizes.join(", ") || "Not supplied")],
    ["Product type", (p) => e(p.type || "Not supplied")],
    ["Photo", (p) => e(p.photoKind)],
    ["Description", (p) => e(p.description || "Not supplied")],
  ];
  const body =
    shoppingTools(session) +
    (products.length
      ? `<p>Compare up to three products. Attributes shown below come from the sample catalog.</p><div class="comparison-scroll" tabindex="0" role="region" aria-label="Product comparison table"><table class="retail-comparison"><caption class="sr-only">Product details side by side</caption><thead><tr><th scope="col">Product</th>${products.map((p) => `<th scope="col"><img src="${e(p.images[0])}" alt="" width="200" height="200" data-shop-image><a href="/shop/products/${p.id}/">${e(p.title)}</a>${form("compare-remove", session.csrf, hidden("productId", p.id), "Remove from comparison", { back: "/shop/compare/" })}</th>`).join("")}</tr></thead><tbody>${rows.map(([name, value]) => `<tr><th scope="row">${name}</th>${products.map((p) => `<td>${value(p)}</td>`).join("")}</tr>`).join("")}</tbody></table></div><a class="button" href="/shop/">Choose another product</a>`
      : `<div class="shop-empty"><h2>Your comparison is empty</h2><p>Choose Compare on a product card to add up to three products.</p><a class="button" href="/shop/">Browse products</a></div>`);
  return shell(
    "Compare products",
    "See prices, sizes and details side by side.",
    body,
    { ...options, pageType: "discovery-page" },
  );
}

export function recentSection(products, options, full = false) {
  if (!full && !products.length) return "";
  const { session, currency } = options;
  const body = `${full ? shoppingTools(session) : ""}<div class="section-heading"><h2>${full ? "Your browsing history" : "Recently viewed"}</h2>${full ? form("recent-clear", session.csrf, "", "Clear browsing history", { back: "/shop/recent/" }) : '<a class="text-link" href="/shop/recent/">View browsing history</a>'}</div>${products.length ? `<div class="shop-grid">${products.map((p) => guestCard(p, currency, 3, session, "/shop/recent/")).join("")}</div>` : '<p>Products you open will appear here. <a href="/shop/">Browse products</a>.</p>'}`;
  return full
    ? shell(
        "Recently viewed",
        "Your last ten products, kept with your shopping session or profile.",
        body,
        options,
      )
    : `<section class="wrap catalog-related recent-products">${body}</section>`;
}

export function finderPage(catalog, query, options) {
  // Reuse the listing validator; unsupported and duplicate fields are rejected.
  const result = catalog.listing(query);
  const chosen = query.size > 0;
  const roots = catalog.categories.filter((c) => !c.parentId);
  const selected = (key, value) =>
    query.get(key) === value ? " selected" : "";
  const body = `${shoppingTools(options.session)}<form method="get" action="/shop/finder/" class="finder-form"><label class="shop-field">Department<select name="category"><option value="">Any department</option>${roots.map((c) => `<option value="${c.id}"${selected("category", c.id)}>${e(c.name)}</option>`).join("")}</select></label>${field("keyword", "What will you use it for?", { value: query.get("keyword"), required: false, type: "search" })}<p class="field-help">Try camping, running, headphones or a product name.</p>${field("max", "Maximum demo price", { type: "number", min: 0, step: "0.01", value: query.get("max"), required: false })}<label class="shop-field">Priority<select name="sort"><option value="-createdAt"${selected("sort", "-createdAt")}>Featured products</option><option value="price"${selected("sort", "price")}>Lowest price</option><option value="-ratingsAverage"${selected("sort", "-ratingsAverage")}>Highest provider rating</option></select></label><button class="button" type="submit">Find matching products</button></form>${
    chosen
      ? `<section class="finder-results"><h2>${result.total ? `${result.total} matching ${result.total === 1 ? "product" : "products"}` : "No matching products"}</h2><p>${query.get("category") ? `In ${e(catalog.categories.find((c) => c.id === query.get("category"))?.name || "your chosen department")}. ` : ""}${query.get("max") ? `Within your ${e(price(Number(query.get("max")), options.currency))} budget. ` : ""}${query.get("keyword") ? `Matching “${e(query.get("keyword"))}”. ` : ""}Ranked by your selected priority.</p>${
          result.total
            ? `<div class="shop-grid">${result.items
                .slice(0, 6)
                .map((p) =>
                  guestCard(
                    p,
                    options.currency,
                    3,
                    options.session,
                    "/shop/finder/" + (query.size ? `?${query}` : ""),
                  ),
                )
                .join(
                  "",
                )}</div><a class="text-link" href="/shop/?${e(query.toString())}">View all matches and refine filters</a>`
            : "<p>Try a broader product type or a higher budget.</p>"
        }</section>`
      : ""
  }`;
  return shell(
    "Find your product",
    "Choose a department, describe what you need and set a budget.",
    body,
    { ...options, pageType: "discovery-page" },
  );
}

export function profilePage(options) {
  const { session, durable } = options;
  const firebase = options.authProvider === "firebase";
  if (firebase && !session.shopper) return authPage(options);
  const values = options.values || {};
  const credentials = (register) => firebase
    ? field("email", "Email address", { type: "email", autocomplete: "username", value: values.email, maxLength: 254 }) +
      field("password", register ? "Choose a password (at least 6 characters)" : "Password", { type: "password", autocomplete: register ? "new-password" : "current-password", minLength: register ? 6 : 1 })
    : field("username", register ? "Choose a username" : "Username", { autocomplete: "username" }) +
      field("password", register ? "Choose a password (12–128 characters)" : "Password", { type: "password", autocomplete: register ? "new-password" : "current-password" });
  const body =
    shoppingTools(session) +
    (session.shopper
      ? `<section class="profile-summary"><h2>${e(session.shopper.name)}</h2><p>Signed in as ${e(session.shopper.email || session.shopper.username)}. Your cart, wishlist, comparisons, browsing history and demo orders follow this profile across browsers.</p><div class="profile-links"><a href="/wishlist/">Open wishlist</a><a href="/cart/">Open cart</a><a href="/account/orders/">View demo orders</a>${options.waitingReviews == null ? "" : `<a href="/account/moderation/">Moderate reviews (${options.waitingReviews})</a>`}</div>${form("shopper-logout", session.csrf, "", "Sign out", { back: "/account/" })}</section>${firebase ? `<div class="profile-forms"><section><h2>Sign out everywhere</h2><p>Used a shared or lost device? This ends every session of this account, including this one. Your cart, wishlist and reviews are kept.</p>${form("shopper-logout-all", session.csrf, "", "Sign out everywhere", { back: "/account/" })}</section><section><h2>Delete your account</h2><p>This permanently deletes your sign-in account, cart, wishlist, history, demo orders, reviews, helpful votes and reports. It cannot be undone.</p>${form("shopper-delete", session.csrf, field("password", "Enter your password to confirm", { type: "password", autocomplete: "current-password", minLength: 1 }), "Delete account permanently", { back: "/account/", danger: true })}${options.googleEnabled ? `<p class="auth-divider"><span>or, if you sign in with Google</span></p>${form("shopper-delete-google", session.csrf, "", "Confirm with Google and delete", { back: "/account/", google: true })}<p class="field-help">Your account is deleted as soon as you choose it on Google’s page.</p>` : ""}</section></div>` : ""}`
      : `<p>Create a profile to keep shopping across devices. Guest cart items and favorites are kept when you create a profile or sign in.${firebase ? " Use your email address and password to sign in." : " Choose a unique password; password recovery is unavailable in this demo."}</p><div class="profile-forms"><section><h2>Sign in</h2>${form("shopper-login", session.csrf, credentials(false), "Sign in to profile", { back: "/account/" })}</section><section><h2>Create a profile</h2>${form("shopper-register", session.csrf, field("name", "Display name", { autocomplete: "nickname", value: values.name, maxLength: 60 }) + credentials(true), "Create shopper profile", { back: "/account/" })}</section></div>`);
  return shell(
    "Your shopper profile",
    firebase
      ? "Sign in with your email address to save your shopping."
      : durable
      ? "Profiles are saved in the server’s encrypted store."
      : "Profiles stay available while this server is running. Restarting this server clears profiles and reviews unless encrypted storage is configured.",
    body + (firebase && options.authConfigured !== false ? `<p class="field-help">${durable ? "Your saved shopping and reviews are kept between visits." : "Your account is saved, but shopping history and reviews are temporary and may reset when the store restarts."}</p>` : ""),
    { ...options, notice: options.notice || (firebase && options.authConfigured === false ? "Sign-in is temporarily unavailable. You can continue shopping as a guest." : ""), pageType: "discovery-page" },
  );
}
