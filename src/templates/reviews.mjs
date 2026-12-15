import { e, form, hidden, pager } from "./commerce-ui.mjs";

const star = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2L3 9.6l6.2-.9Z"/></svg>';

function stars(rating) {
  return `<span class="review-stars" role="img" aria-label="${e(rating)} out of 5 stars">${Array.from({ length: 5 }, (_, i) => `<span>${star}<span class="review-star-fill" data-tenths="${Math.round(Math.max(0, Math.min(1, rating - i)) * 10)}">${star}</span></span>`).join("")}</span>`;
}

function reviewFields(value = {}) {
  const inputId = `review-text-${value.id || "new"}`;
  return `<fieldset class="review-rating"><legend>Rating (1–5)</legend><div class="review-rating-options">${[1, 2, 3, 4, 5].map(n => `<label><input type="radio" name="rating" value="${n}" aria-label="${n} ${n === 1 ? "star" : "stars"}" required${value.rating === n ? " checked" : ""}>${star}</label>`).join("")}</div></fieldset><div class="shop-field"><label for="${e(inputId)}">${value.id ? "Review" : "Your review"}</label><textarea id="${e(inputId)}" name="review" rows="4" maxlength="2000" required placeholder="What was your experience with this product?">${e(value.review || "")}</textarea></div>`;
}

export function customerReviews({ product, reviews, reviewsError, reviewPage = 1, accountsEnabled, session }) {
  const back = `/shop/products/${product.id}/`;
  const signedIn = accountsEnabled && session?.user;
  const items = reviewsError ? [] : reviews?.items || [];
  const controls = r => signedIn && session.user.id === r.userId
    ? `<details class="review-edit"><summary>Edit your review</summary>${form("review-update", session.csrf, hidden("reviewId", r.id) + hidden("productId", product.id) + reviewFields(r), "Save review", { back })}${form("review-delete", session.csrf, hidden("reviewId", r.id) + hidden("productId", product.id), "Delete review", { back, danger: true })}</details>` : "";
  const cards = items.map(r => {
    const name = r.name.trim() || "Shop customer";
    const initials = name.split(/\s+/).slice(0, 2).map(part => Array.from(part)[0]).join("").toLocaleUpperCase("en");
    const date = r.createdAt ? new Date(r.createdAt) : null;
    const timestamp = date && Number.isFinite(date.getTime()) ? `<time datetime="${e(date.toISOString())}">${e(new Intl.DateTimeFormat("en", { dateStyle: "medium", timeZone: "UTC" }).format(date))}</time>` : "";
    return `<article class="shop-review"><header class="review-author"><span class="review-avatar" aria-hidden="true">${e(initials)}</span><div><h3 dir="auto">${e(name)}</h3>${timestamp}</div><div class="review-score">${stars(r.rating)}<span>${e(r.rating)} / 5</span></div></header><p class="review-content" dir="auto">${e(r.review)}</p>${controls(r)}</article>`;
  }).join("");
  const rating = product.rating != null ? `<div class="reviews-overall"><p class="reviews-average">${e(product.rating)}<span> / 5</span></p>${stars(product.rating)}<p>Product rating from Route${product.ratingCount != null ? ` · ${e(product.ratingCount)} ${product.ratingCount === 1 ? "rating" : "ratings"}` : ""}</p></div>` : "";
  const state = reviewsError
    ? `<div class="reviews-empty"><h3>Reviews couldn’t load</h3><p>Please try again in a moment.</p><a class="text-link" href="${back}?reviewsPage=${e(reviewPage)}#customer-reviews">Reload reviews</a></div>`
    : `<div class="reviews-empty"><h3>${reviews?.page > 1 ? "No reviews on this page" : "No reviews yet"}</h3><p>${signedIn ? "Share your experience with this product below." : "Customer feedback will appear here when available."}</p></div>`;
  const write = signedIn
    ? `<div class="review-compose" id="write-review"><h3>Write a review</h3><p>Share your experience to help other shoppers.</p>${form("review-add", session.csrf, hidden("productId", product.id) + reviewFields(), "Submit review", { back })}</div>`
    : accountsEnabled ? `<p class="review-sign-in"><a class="text-link" href="/account/sign-in/?next=${encodeURIComponent(back)}">Sign in to write a review</a></p>` : "";
  return `<section class="shop-reviews" id="customer-reviews" aria-labelledby="reviews-heading"><div class="reviews-intro"><h2 id="reviews-heading">Customer reviews</h2>${rating}<p class="review-provenance">Reviews supplied by Route. Mavora has not verified reviewer identities or purchases.</p>${signedIn ? '<a class="button button-light" href="#write-review">Write a review</a>' : ""}</div><div class="reviews-feed">${items.length ? `<p class="reviews-count">${items.length} ${items.length === 1 ? "review" : "reviews"} on this page</p>${cards}` : state}${!reviewsError && reviews ? pager(reviews, back, new URLSearchParams(), "reviewsPage", "Review pages") : ""}${write}</div></section>`;
}
