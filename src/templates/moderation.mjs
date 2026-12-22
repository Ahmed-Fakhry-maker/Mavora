import { e, form, hidden, shell } from "./commerce-ui.mjs";
import { queueLimit, reportReasons, versionOf } from "../../scripts/moderation.mjs";

export const reasonField = (label, selected = "") =>
  `<label class="shop-field">${e(label)}<select name="reason" required>${selected ? "" : '<option value="">Choose a reason</option>'}${Object.entries(reportReasons).map(([value, name]) => `<option value="${value}"${value === selected ? " selected" : ""}>${e(name)}</option>`).join("")}</select></label>`;
const reasonName = (reason) => reportReasons[reason] || "No reason recorded";
const day = (time) => e(time.slice(0, 10));
const moment = (time) => `<time datetime="${e(time)}">${e(time.slice(0, 16).replace("T", " "))} UTC</time>`;

export function moderationPage({ session, queue, titleOf }) {
  const product = (id) => {
    const title = titleOf(id);
    return title ? `<a href="/shop/products/${e(id)}/">${e(title)}</a>` : `${e(id)} (no longer in the catalog)`;
  };
  const decide = (action, r, content, button, options) => form(`moderate-${action}`, session.csrf,
    hidden("productId", r.productId) + hidden("reviewId", r.id) + hidden("seen", versionOf(r)) + content, button, { back: "/account/moderation/", ...options });
  const card = (r, state, actions) => `<article class="shopper-review"><h3>${product(r.productId)}</h3><p class="review-date">${e(r.name)} · ${r.rating} / 5 · ${day(r.createdAt)}${r.updatedAt ? ` · Edited ${day(r.updatedAt)}` : ""}</p><p class="review-text">${e(r.text)}</p><p class="moderation-state">${state}</p><div class="moderation-actions">${actions}</div></article>`;
  const reported = queue.reported.map((r) => {
    const reasons = Object.entries(r.reports).sort((a, b) => b[1] - a[1]);
    const count = reasons.reduce((sum, [, n]) => sum + n, 0);
    return card(r, `Reported by ${count} ${count === 1 ? "shopper" : "shoppers"}: ${reasons.map(([reason, n]) => `${e(reasonName(reason))} (${n})`).join(", ")}. First reported ${moment(r.since)}.`,
      decide("hide", r, reasonField("Reason to hide it", reasons[0][0]), "Hide review", { danger: true }) + decide("keep", r, "", "Keep review"));
  }).join("");
  const hiddenReviews = queue.hidden.map((r) => card(r,
    `Hidden ${moment(r.hidden.at)}: ${e(reasonName(r.hidden.reason))}.${versionOf(r) > r.hidden.at ? " <strong>Changed by its author since it was hidden.</strong>" : ""}`,
    decide("restore", r, "", "Restore review"))).join("");
  const past = { hide: "hid", keep: "kept", restore: "restored" };
  const decisions = queue.decisions.map((d) =>
    `<li>${moment(d.at)} · ${e(d.moderator || "A former moderator")} ${past[d.action]} a review of ${product(d.productId)}${d.reason ? ` (${e(reasonName(d.reason))})` : ""}</li>`).join("");
  return shell("Review moderation", "Decide about reviews that shoppers reported. A hidden review is visible only to its author, who is told the reason.",
    `<div class="moderation"><section><h2>Reported reviews (${queue.waiting})</h2>${queue.waiting > queueLimit ? `<p>Showing the ${queueLimit} that have waited longest.</p>` : ""}${reported || "<p>No reviews are waiting for a decision.</p>"}</section>
    <section><h2>Hidden reviews</h2>${hiddenReviews || "<p>No reviews are hidden.</p>"}${queue.hidden.length === queueLimit ? `<p>Showing the ${queueLimit} most recently hidden.</p>` : ""}</section>
    <section><h2>Recent decisions</h2>${decisions ? `<ul class="moderation-log">${decisions}</ul>` : "<p>No decisions yet.</p>"}<p class="field-help">Decisions are kept for one year.</p></section></div>`,
    { accountNavigation: false, serviceNotice: false, pageType: "discovery-page" });
}
