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
export function shopperService(store, auth = null) {
  let queue = Promise.resolve();
  function transaction(work) {
    const result = queue.then(work);
    queue = result.catch(() => {});
    return result;
  }
  return {
    transaction,
    async hydrate(session) {
      const profile =
        session.shopperKey && (await store.get(session.shopperKey));
      if (profile && profile.version === session.shopperVersion &&
          (!auth || (profile.provider === "firebase" && profile.projectId === auth.projectId))) {
        session.reactbd = profile.shopping;
        session.shopper = profile.provider === "firebase"
          ? { name: profile.name, email: profile.email }
          : { name: profile.name, username: profile.username };
      } else {
        if (session.shopperKey) session.reactbd = emptyShopping();
        delete session.shopperKey;
        delete session.shopper;
        delete session.shopperVersion;
      }
    },
    async save(session) {
      if (!session.shopperKey) return;
      const profile = await store.get(session.shopperKey);
      if (!profile || profile.version !== session.shopperVersion)
        throw new CommerceError(
          "Your profile session has ended. Sign in again.",
          401,
          "unauthorized",
        );
      profile.shopping = session.reactbd;
      profile.expires = lifetime();
      await store.set(session.shopperKey, profile);
    },
    async authenticate(action, body, session) {
      if (auth) {
        const identity = await auth.authenticate(action, body);
        // Identity comes only from Firebase's response, never a submitted email/UID.
        const key = `shopper:firebase:${createHash("sha256").update(JSON.stringify([identity.projectId, identity.uid])).digest("hex")}`;
        let profile = await store.get(key);
        if (!profile) {
          profile = {
            provider: "firebase", projectId: identity.projectId,
            uid: identity.uid, version: randomUUID(),
            shopping: structuredClone(session.reactbd || emptyShopping()),
          };
        } else mergeShopping(profile.shopping, session.reactbd || emptyShopping());
        Object.assign(profile, { name: identity.name, email: identity.email, expires: lifetime() });
        await store.set(key, profile);
        session.shopperKey = key;
        session.shopperVersion = profile.version;
        session.shopper = { name: profile.name, email: profile.email };
        session.reactbd = profile.shopping;
        return;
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
      let profile = await store.get(key);
      if (action === "shopper-register") {
        if (profile)
          fail("That username is unavailable. Choose another or sign in.");
        const name = String(body.name || "").trim();
        if (!name || name.length > 60)
          fail("Enter a display name of 1–60 characters.");
        const salt = randomBytes(16).toString("hex");
        const hash = (await scrypt(password, salt, 64)).toString("hex");
        profile = {
          username,
          name,
          salt,
          hash,
          version: randomUUID(),
          shopping: structuredClone(session.reactbd || emptyShopping()),
          expires: lifetime(),
        };
        await store.set(key, profile);
      } else {
        const hash = await scrypt(
          password,
          profile?.salt || "mavora-unknown-profile",
          64,
        );
        if (
          !profile ||
          !timingSafeEqual(hash, Buffer.from(profile.hash, "hex"))
        )
          throw new CommerceError(
            "The username or password is incorrect.",
            401,
            "credentials",
          );
        // Preserve guest choices on the first sign-in, without duplicating cart quantities.
        const guest = session.reactbd || emptyShopping();
        profile.shopping.saved = [
          ...new Set([...profile.shopping.saved, ...guest.saved]),
        ].slice(0, 100);
        profile.shopping.recent = [
          ...new Set([
            ...(guest.recent || []),
            ...(profile.shopping.recent || []),
          ]),
        ].slice(0, 10);
        for (const line of guest.lines)
          if (
            !profile.shopping.lines.some(
              (l) => l.productId === line.productId && l.size === line.size,
            )
          )
            profile.shopping.lines.push(line);
        await store.set(key, profile);
      }
      session.shopperKey = key;
      session.shopperVersion = profile.version;
      session.shopper = { name: profile.name, username };
      session.reactbd = profile.shopping;
    },
    async reviews(productId) {
      return (await store.get(`reviews:${productId}`))?.items || [];
    },
    async review(action, body, session, catalog) {
      if (!session.shopperKey)
        throw new CommerceError(
          "Sign in to your profile to write a review or vote.",
          401,
          "profile_required",
        );
      catalog.get(body.productId);
      const key = `reviews:${body.productId}`;
      const record = (await store.get(key)) || {
        items: [],
        expires: lifetime(),
      };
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
      await store.set(key, record);
    },
  };
}
