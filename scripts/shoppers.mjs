import {
  randomBytes,
  createHash,
  scrypt as scryptCallback,
  timingSafeEqual,
  randomUUID,
} from "node:crypto";
import { promisify } from "node:util";
import { CommerceError, cartLineLimit, integer } from "./commerce-models.mjs";
import { decisionInput, queueLimit, reasonInput, reportRefused } from "./moderation.mjs";

const scrypt = promisify(scryptCallback);
const lifetime = () => Date.now() + 365 * 86400000;
export const emptyShopping = () => ({
  lines: [],
  saved: [],
  orders: [],
  compared: [],
  recent: [],
});
const profileKey = (username) =>
  `shopper:${createHash("sha256").update(username).digest("hex")}`;
const fail = (message) => {
  throw new CommerceError(message);
};

export function mergeShopping(shopping, guest) {
  for (const [key, max] of [["saved", 100], ["recent", 10], ["compared", 3]])
    shopping[key] = [...new Set(key === "recent" ? [...(guest[key] || []), ...(shopping[key] || [])] : [...(shopping[key] || []), ...(guest[key] || [])])].slice(0, max);
  // The profile's own lines come first; guest lines beyond the cart limit are left behind.
  for (const line of guest.lines)
    if (shopping.lines.length < cartLineLimit && !shopping.lines.some(l => l.productId === line.productId && l.size === line.size))
      shopping.lines.push(structuredClone(line));
}

// Validate a review form before any storage is touched.
export function reviewInput(action, body, catalog) {
  catalog.get(body.productId);
  if (action === "shopper-review-report") return { reason: reasonInput(body) };
  if (action !== "shopper-review") return {};
  const rating = integer(body.rating, "rating", 1, 5);
  const text = String(body.review || "").trim();
  if (text.length < 10 || text.length > 2000)
    fail("Write a review of 10–2,000 characters.");
  if (text.includes("\0")) fail("The review contains unsupported characters.");
  return { rating, text };
}
export const reviewMessages = {
  full: "This product has reached its demo review limit.",
  vote: "Choose another shopper’s review to mark helpful.",
};
export const profileRequired = () =>
  new CommerceError("Sign in to your profile to write a review, vote or report.", 401, "profile_required");
export const profileEnded = () =>
  new CommerceError("Your profile session has ended. Sign in again.", 401, "unauthorized");
export const profilesFull = () =>
  new CommerceError("New profiles can’t be saved right now. You can continue shopping as a guest.", 503, "capacity");

// Someone can report a review once, and again if its author changed it after a decision.
const reportable = (review, report) => !report || !!(report.resolved && review.updatedAt > report.resolved);

// The same encrypted store can persist profiles and reviews, without exposing
// credentials to the browser or sending anything to the catalog provider.
// Nothing here edits stored objects: functions return entries for the caller to commit.
export function shopperService(store, auth = null) {
  const profileFor = async (session) => {
    const profile = session.shopperKey && (await store.get(session.shopperKey));
    return profile && profile.version === session.shopperVersion &&
      (!auth || (profile.provider === "firebase" && profile.projectId === auth.projectId))
      ? profile
      : null;
  };
  const shopperFor = (profile) => profile.provider === "firebase"
    ? { name: profile.name, email: profile.email }
    : { name: profile.name, username: profile.username };
  return {
    // Return an independent copy that a request can edit before saving.
    async open(stored) {
      const session = structuredClone(stored);
      const profile = await profileFor(session);
      if (profile) {
        session.reactbd = structuredClone(profile.shopping);
        session.shopper = shopperFor(profile);
        session.reviewerId = profile.version;
        session.emailVerified = !!profile.emailVerified;
      } else {
        if (session.shopperKey) session.reactbd = emptyShopping();
        delete session.shopperKey;
        delete session.shopper;
        delete session.shopperVersion;
        delete session.reviewerId;
        delete session.emailVerified;
        delete session.check;
      }
      return session;
    },
    async entries(session) {
      if (!session.shopperKey) return [];
      const profile = await profileFor(session);
      if (!profile)
        throw profileEnded();
      return [[session.shopperKey, { ...profile, shopping: structuredClone(session.reactbd), expires: lifetime() }]];
    },
    // Check credentials without touching shared state, so it can run outside locks.
    // resolve() is then called under the profile's lock.
    async verify(action, body) {
      const register = action === "shopper-register";
      if (register && !store.hasRoom("profiles"))
        throw profilesFull();
      const attach = (key, profile) => ({
        entries: [[key, profile]],
        session: {
          shopperKey: key, shopperVersion: profile.version, reviewerId: profile.version,
          shopper: shopperFor(profile), reactbd: structuredClone(profile.shopping),
        },
      });
      const merged = (profile, guest) => {
        const next = structuredClone(profile);
        mergeShopping(next.shopping, guest);
        return next;
      };
      if (auth) {
        const identity = await auth.authenticate(action, body);
        // Identity comes only from Firebase's response, never a submitted email/UID.
        const key = `shopper:firebase:${createHash("sha256").update(JSON.stringify([identity.projectId, identity.uid])).digest("hex")}`;
        return {
          key,
          refreshToken: identity.refreshToken,
          idToken: identity.idToken,
          emailVerified: identity.emailVerified,
          async resolve(guest) {
            const stored = await store.get(key);
            const profile = stored ? merged(stored, guest) : {
              provider: "firebase", projectId: identity.projectId,
              uid: identity.uid, version: randomUUID(),
              shopping: structuredClone(guest),
            };
            return attach(key, { ...profile, name: identity.name, email: identity.email, emailVerified: !!identity.emailVerified, expires: lifetime() });
          },
        };
      }
      const username = String(body.username || "")
        .trim()
        .toLowerCase();
      if (!/^[a-z0-9][a-z0-9_-]{2,31}$/.test(username))
        fail(
          "Use a username of 3–32 letters, numbers, underscores or hyphens.",
        );
      const password = String(body.password || "");
      if (password.length < 12 || password.length > 128)
        fail("Use a password of 12–128 characters.");
      const key = profileKey(username);
      if (register) {
        const name = String(body.name || "").trim();
        if (!name || name.length > 60)
          fail("Enter a display name of 1–60 characters.");
        const salt = randomBytes(16).toString("hex");
        const hash = (await scrypt(password, salt, 64)).toString("hex");
        return {
          key,
          async resolve(guest) {
            if (await store.get(key))
              fail("That username is unavailable. Choose another or sign in.");
            return attach(key, {
              username, name, salt, hash, version: randomUUID(),
              shopping: structuredClone(guest), expires: lifetime(),
            });
          },
        };
      }
      const known = await store.get(key);
      const hash = await scrypt(password, known?.salt || "mavora-unknown-profile", 64);
      const incorrect = () => {
        throw new CommerceError(
          "The username or password is incorrect.",
          401,
          "credentials",
        );
      };
      if (!known || !timingSafeEqual(hash, Buffer.from(known.hash, "hex"))) incorrect();
      return {
        key,
        async resolve(guest) {
          const stored = await store.get(key);
          if (stored?.version !== known.version) incorrect();
          // Preserve guest choices without duplicating cart quantities.
          return attach(key, merged(stored, guest));
        },
      };
    },
    // Hidden reviews are included only for their author. `viewer` is a reviewerId.
    async reviews(productId, viewer) {
      const items = (await store.get(`reviews:${productId}`))?.items || [];
      return items.filter((r) => !r.hidden || (viewer && r.author === viewer)).map(({ reports = [], ...r }) =>
        viewer && reports.some((report) => report.by === viewer && !reportable(r, report)) ? { ...r, reported: true } : r);
    },
    // Call under the product's review lock and commit the returned entry.
    async review(action, body, session, catalog) {
      if (!session.shopperKey)
        throw profileRequired();
      const { rating, text, reason } = reviewInput(action, body, catalog);
      const key = `reviews:${body.productId}`;
      const record = structuredClone(await store.get(key)) || { items: [] };
      const author = session.shopperVersion;
      const own = record.items.find((r) => r.author === author);
      if (action === "shopper-review") {
        if (own)
          Object.assign(own, {
            rating,
            text,
            updatedAt: new Date().toISOString(),
          });
        else {
          if (record.items.length >= 500)
            fail(reviewMessages.full);
          // Deleting a hidden review and writing it again does not publish it.
          const last = record.decisions?.findLast((d) => d.author === author && d.action !== "keep");
          record.items.unshift({
            id: randomUUID(),
            author,
            name: session.shopper.name,
            rating,
            text,
            createdAt: new Date().toISOString(),
            helpful: [],
            ...(last?.action === "hide" ? { hidden: { at: last.at, reason: last.reason } } : {}),
          });
        }
      } else if (action === "shopper-review-delete") {
        record.items = record.items.filter((r) => r.author !== author);
      } else {
        const review = record.items.find((r) => r.id === body.reviewId && !r.hidden);
        const reporting = action === "shopper-review-report";
        if (!review || review.author === author) {
          if (reporting) throw reportRefused();
          fail(reviewMessages.vote);
        }
        if (reporting) {
          const known = review.reports?.find((report) => report.by === author);
          if (reportable(review, known))
            review.reports = [...(review.reports || []).filter((report) => report !== known), { by: author, reason, at: new Date().toISOString() }];
        } else if (review.helpful.includes(author))
          review.helpful = review.helpful.filter((id) => id !== author);
        else if (review.helpful.length < 2000) review.helpful.push(author);
      }
      record.expires = lifetime();
      return [[key, record]];
    },
    // Call under the product's review lock and commit the returned entry.
    async moderate(action, body, session) {
      const key = `reviews:${body.productId}`;
      const record = structuredClone(await store.get(key));
      const review = record?.items.find((r) => r.id === body.reviewId);
      const open = review?.reports?.filter((report) => !report.resolved) || [];
      const reason = decisionInput(action, body, review && { ...review, reported: open.length > 0 });
      const at = new Date().toISOString();
      if (action === "hide") review.hidden = { at, reason };
      if (action === "restore") delete review.hidden;
      for (const report of open) report.resolved = at;
      const kept = new Date(Date.now() - 365 * 86400000).toISOString();
      record.decisions = [...(record.decisions || []).filter((d) => d.at > kept), {
        id: randomUUID(), reviewId: review.id, author: review.author, action, reason,
        by: session.shopperVersion, moderator: session.shopper.name, at,
      }];
      record.expires = lifetime();
      return [[key, record]];
    },
    async reviewQueue() {
      const reported = [], hidden = [], decisions = [];
      for (const [key, record] of store.entries("reviews")) {
        const productId = key.slice("reviews:".length);
        for (const { id, name, rating, text, createdAt, updatedAt, hidden: state, reports = [] } of record.items) {
          const review = { productId, id, name, rating, text, createdAt, ...(updatedAt ? { updatedAt } : {}) };
          const open = reports.filter((report) => !report.resolved);
          if (state) hidden.push({ ...review, hidden: state });
          else if (open.length) {
            const reasons = {};
            for (const report of open) reasons[report.reason] = (reasons[report.reason] || 0) + 1;
            reported.push({ ...review, reports: reasons, since: open.map((report) => report.at).sort()[0] });
          }
        }
        for (const { action, reason, moderator, reviewId, at } of record.decisions || [])
          decisions.push({ action, reason, moderator, productId, reviewId, at });
      }
      const newest = (time) => (a, b) => time(a) < time(b) ? 1 : -1;
      return {
        waiting: reported.length,
        reported: reported.sort((a, b) => a.since < b.since ? -1 : 1).slice(0, queueLimit),
        hidden: hidden.sort(newest((r) => r.hidden.at)).slice(0, queueLimit),
        decisions: decisions.sort(newest((d) => d.at)).slice(0, queueLimit),
      };
    },
  };
}
