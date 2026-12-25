import { e, form, hidden } from "./commerce-ui.mjs";
import { reasonField } from "./moderation.mjs";
import { reportReasons } from "../../scripts/moderation.mjs";

// `compact` shows only the icon; its label appears on hover and focus.
export function compareControl(p, session, back, compact = false) {
  const selected = session.reactbd.compared?.includes(p.id);
  return form(
    selected ? "compare-remove" : "compare-add",
    session.csrf,
    hidden("productId", p.id),
    selected ? "Remove from comparison" : "Compare",
    { back, className: compact ? "compare-control card-compare" : "compare-control", buttonIcon: compact ? "compare" : "", iconOnly: compact },
  );
}

// A closed disclosure, so it works without JavaScript and stays out of the way.
function reportControl(p, r, session, back) {
  if (r.reported) return '<p class="review-date">You reported this review.</p>';
  return `<details class="review-report"><summary>Report<span class="sr-only"> the review by ${e(r.name)}</span></summary>${form("shopper-review-report", session.csrf, hidden("productId", p.id) + hidden("reviewId", r.id) + reasonField("What is wrong with it?"), "Send report", { back })}</details>`;
}

export function productReviews(p, stored, session, back) {
  if (!stored) return '<section class="catalog-related product-reviews" id="reviews"><h2>Shopper reviews</h2><p>Reviews are temporarily unavailable. Please try again later.</p></section>';
  const mine = stored.find((r) => r.author === session.reviewerId);
  // Storage returns a hidden review only to its author; it counts for nobody.
  const items = stored.filter((r) => !r.hidden);
  const average = items.length
    ? (items.reduce((n, r) => n + r.rating, 0) / items.length).toFixed(1)
    : null;
  const summary = items.length
    ? `<p>${average} / 5 from ${items.length} Mavora ${items.length === 1 ? "review" : "reviews"}</p><dl class="rating-breakdown">${[5, 4, 3, 2, 1].map((rating) => `<div><dt>${rating} stars</dt><dd>${items.filter((r) => r.rating === rating).length}</dd></div>`).join("")}</dl>`
    : "<p>No Mavora reviews yet. Share your thoughts about this demo catalog item.</p>";
  const editor = session.shopper
    ? (mine?.hidden ? `<p class="shop-notice">A moderator hid your review: ${e(reportReasons[mine.hidden.reason] || "Something else")}. Only you and the shop’s moderators can see it. If you change it, it stays hidden until a moderator restores it.</p>` : "") + form(
        "shopper-review",
        session.csrf,
        hidden("productId", p.id) +
          `<label class="shop-field">Your rating<select name="rating" required>${[5, 4, 3, 2, 1].map((rating) => `<option value="${rating}"${mine?.rating === rating ? " selected" : ""}>${rating} ${rating === 1 ? "star" : "stars"}</option>`).join("")}</select></label><label class="shop-field">Your review<textarea name="review" required minlength="10" maxlength="2000" rows="4">${e(mine?.text || "")}</textarea></label>`,
        mine ? "Update your review" : "Publish your review",
        { back },
      ) +
      (mine
        ? form(
            "shopper-review-delete",
            session.csrf,
            hidden("productId", p.id),
            "Delete your review",
            { back, danger: true },
          )
        : "")
    : '<p><a href="/account/">Sign in to your profile</a> to write a review, or to mark one helpful or report it.</p>';
  return `<section class="catalog-related product-reviews" id="reviews"><h2>Shopper reviews</h2><p>Mavora demo reviews are separate from imported provider ratings. Reviews are public and do not verify a purchase.</p>${summary}<div class="review-layout"><div>${items
    .slice(0, 20)
    .map(
      (r) =>
        `<article class="shopper-review"><h3>${e(r.name)} · ${r.rating} / 5</h3><p class="review-date">${e(new Date(r.createdAt).toISOString().slice(0, 10))}${r.updatedAt ? " · Edited" : ""}</p><p class="review-text">${e(r.text)}</p>${session.shopper && r.author !== session.reviewerId ? form("shopper-review-helpful", session.csrf, hidden("productId", p.id) + hidden("reviewId", r.id), `${r.helpful.includes(session.reviewerId) ? "Undo helpful vote" : "Helpful"} (${r.helpful.length})`, { back }) + reportControl(p, r, session, back) : `<p>${r.helpful.length} helpful votes</p>`}</article>`,
    )
    .join(
      "",
    )}${items.length > 20 ? "<p>Showing the 20 most recent reviews.</p>" : ""}</div><section class="review-editor"><h3>${mine ? "Edit your review" : "Write a review"}</h3>${editor}</section></div></section>`;
}
