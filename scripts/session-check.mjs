import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { CommerceError } from "./commerce-models.mjs";

// Firebase refresh tokens are kept encrypted with a key made from the session
// cookie. Only its hash is stored, so the data alone cannot be decrypted.
const keyFor = (sid) => Buffer.from(hkdfSync("sha256", sid, "", "mavora-refresh-token", 32));
export function sealToken(sid, token) {
  const iv = randomBytes(12), cipher = createCipheriv("aes-256-gcm", keyFor(sid), iv);
  const data = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), data]);
}
export function openToken(sid, sealed) {
  const decipher = createDecipheriv("aes-256-gcm", keyFor(sid), sealed.subarray(0, 12));
  decipher.setAuthTag(sealed.subarray(12, 28));
  return Buffer.concat([decipher.update(sealed.subarray(28)), decipher.final()]).toString("utf8");
}

// Ask Firebase about an account. Returns null when another request is asking.
async function askFirebase({ store, auth, sid, every, hold }) {
  const token = await store.claimCheck(sid, { every, hold });
  if (!token) return null;
  // No lock or transaction is held during this call.
  const answer = await auth.refresh(token);
  return { ...answer, saved: await store.finishCheck(sid, answer) };
}

const minute = 60000;
// Open sessions, first confirming with Firebase that a signed-in account is still
// valid when the last answer is older than `every`. A disabled or deleted account,
// a changed password or an unconfirmed address ends the session. When Firebase cannot answer, the last
// answer counts for `allowance`; after that accounts pause but nobody is signed out.
export function createSessionCheck({ store, auth, every = 5 * minute, allowance = 30 * minute, hold = 30000, wait = 4000 }) {
  const ended = async (sid) => { await store.end(sid); return null; };
  const unavailable = () => new CommerceError("Accounts are temporarily unavailable. Try again shortly.", 503, "auth_unavailable");
  async function check(sid) {
    const session = await store.open(sid);
    if (!auth?.refresh || !session?.shopper) return session;
    // Sign-ins from releases before this check have no token to ask with.
    if (session.checkAge === undefined) return ended(sid);
    if (session.checkAge < every) return session;
    // One request asks; `hold` also spaces out attempts while Firebase is down.
    try {
      const answer = await askFirebase({ store, auth, sid, every, hold });
      if (answer) return answer.saved ? store.open(sid) : null;
    } catch (error) {
      if (error.code === "session_revoked") return ended(sid);
      if (error.code !== "auth_unavailable") throw error;
      if (session.checkAge < allowance) return session;
      throw error;
    }
    if (session.checkAge < allowance) return session;
    // Another request is asking. After a long absence, wait for its answer.
    for (const until = Date.now() + wait; Date.now() < until; await sleep(100)) {
      const latest = await store.open(sid);
      if (!latest?.shopper || latest.checkAge < every) return latest;
    }
    throw unavailable();
  }
  return async function open(sid) {
    const session = await check(sid);
    return auth?.sendVerification && session?.shopper && !session.emailVerified ? ended(sid) : session;
  };
}
