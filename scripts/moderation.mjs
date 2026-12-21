import { CommerceError } from "./commerce-models.mjs";

// The rules for reporting and moderating reviews, shared by both stores.
export const reportReasons = {
  abuse: "Offensive or abusive",
  spam: "Advertising or spam",
  personal: "Shares personal information",
  other: "Something else",
};
export function reasonInput({ reason }) {
  if (!Object.hasOwn(reportReasons, reason ?? "")) throw new CommerceError("Choose a reason.");
  return reason;
}
// The page shows this many reviews of each kind, and this many past decisions.
export const queueLimit = 50;
export const reportRefused = () => new CommerceError("Choose another shopper’s review to report.");
export const moderatorOnly = () => new CommerceError("This is only for the shop’s review moderators.", 403, "forbidden");

// Moderators are named by address. Firebase must have confirmed it: anyone can type
// someone else's address when they register.
export function moderatorCheck(addresses = []) {
  const known = new Set(addresses.map((address) => address.toLowerCase()));
  return (session) => !!session?.shopper?.email && session.emailVerified === true && known.has(session.shopper.email.toLowerCase());
}

// The text a decision is about. Its author may change it while a moderator is reading.
export const versionOf = (review) => review.updatedAt || review.createdAt;
// `review` is the stored state, read under its lock. Returns the reason to record.
export function decisionInput(action, body, review) {
  const reason = action === "hide" ? reasonInput(body) : null;
  if (!review || versionOf(review) !== body.seen)
    throw new CommerceError("This review was changed or deleted after you opened the page. Open the page again to see it.", 409, "review_changed");
  if (action === "restore" ? !review.hidden : review.hidden || (action === "keep" && !review.reported))
    throw new CommerceError("This review was already dealt with. Open the page again to see its state.", 409, "review_changed");
  return reason;
}
