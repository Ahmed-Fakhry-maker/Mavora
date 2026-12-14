import {
  randomBytes,
  createHash,
  scrypt as scryptCallback,
  timingSafeEqual,
  randomUUID,
} from "node:crypto";
import { promisify } from "node:util";
import { CommerceError, integer } from "./commerce-models.mjs";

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

function mergeShopping(shopping, guest) {
  for (const [key, max] of [["saved", 100], ["recent", 10], ["compared", 3]])
    shopping[key] = [...new Set(key === "recent" ? [...(guest[key] || []), ...(shopping[key] || [])] : [...(shopping[key] || []), ...(guest[key] || [])])].slice(0, max);
  for (const line of guest.lines)
    if (!shopping.lines.some(l => l.productId === line.productId && l.size === line.size))
      shopping.lines.push(structuredClone(line));
}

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
      } else {
        if (session.shopperKey) session.reactbd = emptyShopping();
        delete session.shopperKey;
        delete session.shopper;
        delete session.shopperVersion;
      }
      return session;
    },
    async entries(session) {
      if (!session.shopperKey) return [];
      const profile = await profileFor(session);
      if (!profile)
        throw new CommerceError(
          "Your profile session has ended. Sign in again.",
          401,
          "unauthorized",
        );
      return [[session.shopperKey, { ...profile, shopping: structuredClone(session.reactbd), expires: lifetime() }]];
    },
    // Check credentials without touching shared state, so it can run outside locks.
    // resolve() is then called under the profile's lock.
    async verify(action, body) {
      const register = action === "shopper-register";
      if (register && !store.hasRoom("profiles"))
        throw new CommerceError("New profiles can’t be saved right now. You can continue shopping as a guest.", 503, "capacity");
      const attach = (key, profile) => ({
        entries: [[key, profile]],
        session: {
          shopperKey: key, shopperVersion: profile.version,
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
          async resolve(guest) {
            const stored = await store.get(key);
            const profile = stored ? merged(stored, guest) : {
              provider: "firebase", projectId: identity.projectId,
              uid: identity.uid, version: randomUUID(),
              shopping: structuredClone(guest),
            };
            return attach(key, { ...profile, name: identity.name, email: identity.email, expires: lifetime() });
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
    async reviews(productId) {
      return (await store.get(`reviews:${productId}`))?.items || [];
    },
    // Call under the product's review lock and commit the returned entry.
    async review(action, body, session, catalog) {
      if (!session.shopperKey)
        throw new CommerceError(
          "Sign in to your profile to write a review or vote.",
          401,
          "profile_required",
        );
      catalog.get(body.productId);
      const key = `reviews:${body.productId}`;
      const record = structuredClone(await store.get(key)) || { items: [] };
      const author = session.shopperVersion;
      const own = record.items.find((r) => r.author === author);
      if (action === "shopper-review") {
        const rating = integer(body.rating, "rating", 1, 5);
        const text = String(body.review || "").trim();
        if (text.length < 10 || text.length > 2000)
          fail("Write a review of 10–2,000 characters.");
        if (own)
          Object.assign(own, {
            rating,
            text,
            updatedAt: new Date().toISOString(),
          });
        else {
          if (record.items.length >= 500)
            fail("This product has reached its demo review limit.");
          record.items.unshift({
            id: randomUUID(),
            author,
            name: session.shopper.name,
            rating,
            text,
            createdAt: new Date().toISOString(),
            helpful: [],
          });
        }
      } else if (action === "shopper-review-delete") {
        record.items = record.items.filter((r) => r.author !== author);
      } else {
        const review = record.items.find((r) => r.id === body.reviewId);
        if (!review || review.author === author)
          fail("Choose another shopper’s review to mark helpful.");
        if (review.helpful.includes(author))
          review.helpful = review.helpful.filter((id) => id !== author);
        else if (review.helpful.length < 2000) review.helpful.push(author);
      }
      record.expires = lifetime();
      return [[key, record]];
    },
  };
}
