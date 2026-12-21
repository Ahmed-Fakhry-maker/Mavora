import { randomBytes } from "node:crypto";
import { CommerceError } from "./commerce-models.mjs";
import { createLocks } from "./locks.mjs";
import { openToken, sealToken } from "./session-check.mjs";
import { moderatorOnly } from "./moderation.mjs";
import { shopperService, emptyShopping, profileEnded } from "./shoppers.mjs";

// The storage contract for one process, over the in-memory or encrypted-file
// session store. postgres-store.mjs offers the same operations across servers;
// tests/storage-contract.test.mjs defines what both must do.
export function createMemoryStore({ sessions, auth = null }) {
  const shoppers = shopperService(sessions, auth);
  const locks = createLocks();
  const limits = new Map();
  // Re-read the session under its lock; it may have been rotated or ended.
  const exclusive = (sid, work) => locks.run(`session:${sid}`, async () => {
    const latest = await sessions.get(sid);
    if (!latest) throw new CommerceError("Your session changed. Reload this page.", 409, "session_changed");
    return work(latest);
  });
  const withProfile = (key, work) => key ? locks.run(key, work) : work();
  // Tokens are sealed here too, because the session store may be a file.
  const sealed = (sid, token) => ({ token: sealToken(sid, token).toString("base64"), at: Date.now(), claimedUntil: 0 });
  const copy = ({ sid, session }) => ({ sid, session: structuredClone(session) });
  return {
    persistent: !!sessions.persistent,
    // For the health check: names the storage that answered.
    async ping() { return sessions.persistent ? "file" : "memory"; },
    csrf: () => randomBytes(32).toString("hex"),
    async open(sid) {
      const stored = await sessions.get(sid);
      if (!stored) return null;
      const session = await shoppers.open(stored);
      if (session.shopper && stored.check) session.checkAge = Date.now() - stored.check.at;
      return session;
    },
    createGuest: async (oldSid) => copy(await sessions.create(oldSid)),
    change: (sid, edit) => exclusive(sid, (latest) => withProfile(latest.shopperKey, async () => {
      const session = await shoppers.open(latest);
      session.reactbd ??= emptyShopping();
      const result = edit(session);
      if (typeof result?.then === "function") throw new TypeError("Edits must be synchronous.");
      await sessions.commit([...(await shoppers.entries(session)), [sid, session]]);
      return { session: structuredClone(session), result };
    })),
    verify: (action, body) => shoppers.verify(action, body),
    signIn: (sid, verified) => exclusive(sid, (latest) => withProfile(verified.key, async () => {
      const guest = await shoppers.open(latest);
      if (guest.shopper) throw new CommerceError("Sign out before switching profiles.");
      const { entries, session } = await verified.resolve(guest.reactbd ?? emptyShopping());
      return copy(await sessions.create(sid, (next) => ({
        ...session, ...(verified.refreshToken ? { check: sealed(next, verified.refreshToken) } : {}),
      }), entries));
    })),
    signOut: (sid) => exclusive(sid, async () => copy(await sessions.create(sid, { reactbd: emptyShopping() }))),
    signOutEverywhere: (sid) => exclusive(sid, (latest) => withProfile(latest.shopperKey, async () => {
      if (!(await shoppers.open(latest)).shopper) throw profileEnded();
      await sessions.endSessions((key) => key === latest.shopperKey);
      return copy(await sessions.create(null, { reactbd: emptyShopping() }));
    })),
    endAccount: (email) => sessions.endSessions((key, profile) => profile?.email?.toLowerCase() === email.toLowerCase()),
    end: (sid) => sessions.delete(sid),
    // Under the session's lock, so a check and a cart change cannot undo each other.
    claimCheck: (sid, { every, hold }) => locks.run(`session:${sid}`, async () => {
      const latest = await sessions.get(sid), now = Date.now();
      if (!latest?.check || latest.check.at > now - every || latest.check.claimedUntil > now) return null;
      await sessions.set(sid, { ...latest, check: { ...latest.check, claimedUntil: now + hold } });
      return openToken(sid, Buffer.from(latest.check.token, "base64"));
    }),
    finishCheck: (sid, { refreshToken, emailVerified }) => locks.run(`session:${sid}`, async () => {
      const latest = await sessions.get(sid);
      if (!latest?.check) return false;
      return withProfile(latest.shopperKey, async () => {
        const profile = await sessions.get(latest.shopperKey);
        await sessions.commit([[sid, { ...latest, check: sealed(sid, refreshToken) }], ...(profile ? [[latest.shopperKey, { ...profile, emailVerified }]] : [])]);
        return true;
      });
    }),
    reviews: (productId, viewer) => shoppers.reviews(productId, viewer),
    review: (sid, action, body, catalog) => exclusive(sid, (latest) => withProfile(latest.shopperKey, async () => {
      const session = await shoppers.open(latest);
      await locks.run(`reviews:${body.productId}`, async () =>
        sessions.commit(await shoppers.review(action, body, session, catalog)));
      return session;
    })),
    // `allowed` decides from the stored session, so an ended account cannot moderate.
    moderate: (sid, action, body, allowed) => exclusive(sid, (latest) => withProfile(latest.shopperKey, async () => {
      const session = await shoppers.open(latest);
      if (!allowed(session)) throw moderatorOnly();
      await locks.run(`reviews:${body.productId}`, async () =>
        sessions.commit(await shoppers.moderate(action, body, session)));
      return session;
    })),
    reviewQueue: () => shoppers.reviewQueue(),
    deleteShopper: (sid, uid) => exclusive(sid, (latest) => withProfile(latest.shopperKey, async () => {
      const session = await shoppers.open(latest);
      if (!session.shopper) throw profileEnded();
      if ((await sessions.get(session.shopperKey)).uid !== uid)
        throw new CommerceError("The account details do not match this profile.", 403, "credentials");
      await sessions.forget(session.shopperKey, session.shopperVersion);
      return copy(await sessions.create(null, { reactbd: emptyShopping() }));
    })),
    async consume(key, { limit, seconds }) {
      const now = Date.now();
      let entry = limits.get(key);
      if (!entry || entry.expires <= now) {
        if (limits.size >= 10000) for (const [k, v] of limits) if (v.expires <= now) limits.delete(k);
        if (limits.size >= 10000) limits.delete(limits.keys().next().value);
        entry = { count: 0, expires: now + seconds * 1000 };
        limits.set(key, entry);
      }
      return { allowed: ++entry.count <= limit, retryAfter: Math.max(1, Math.ceil((entry.expires - now) / 1000)) };
    },
    cleanup: () => sessions.cleanup(),
    close: async () => {},
  };
}
