import {
  randomBytes,
  timingSafeEqual,
  createCipheriv,
  createDecipheriv,
  createHash,
} from "node:crypto";
import { readFile, writeFile, rename, mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import { CommerceError } from "./commerce-models.mjs";
const random = () => randomBytes(32).toString("hex");
// Prefixed records and browser sessions share one file but never one capacity:
// stored profiles must not crowd out shoppers, and guests must not evict members.
const kinds = { shopper: "profiles", reviews: "reviews", checkout: "checkouts" };
const kindOf = (key) => kinds[/^(shopper|reviews|checkout):/.exec(key)?.[1]] || "sessions";
const signedIn = (session) => !!(session.token || session.shopperKey);
const capacity = (what) =>
  new CommerceError(`${what} is at capacity. Try again later.`, 503, "capacity");

// Read the records in an encrypted store file, as [id, value] pairs.
export async function readSessionFile(file, secret) {
  const key = createHash("sha256").update(secret).digest();
  const envelope = JSON.parse(await readFile(file, "utf8"));
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(envelope.iv, "hex"));
  decipher.setAuthTag(Buffer.from(envelope.tag, "hex"));
  return JSON.parse(Buffer.concat([decipher.update(Buffer.from(envelope.data, "hex")), decipher.final()]));
}

// get() returns the stored object. Callers that may fail before saving must edit
// a copy and pass it to set()/commit(), which publish only after a successful write.
export async function createSessionStore({
  file,
  secret,
  now = Date.now,
  ttl = 8 * 60 * 60 * 1000,
  max = 2000,
  limits = {},
} = {}) {
  if (file && (!secret || secret.length < 32))
    throw new Error(
      "Persistent sessions require a secret of at least 32 characters.",
    );
  limits = { guests: max, members: max, profiles: 10000, reviews: 2000, checkouts: max, ...limits };
  const key = secret && createHash("sha256").update(secret).digest();
  const records = { sessions: new Map(), profiles: new Map(), reviews: new Map(), checkouts: new Map() };
  let writing = Promise.resolve();
  if (file) {
    try {
      for (const [id, value] of await readSessionFile(file, secret))
        if (value.expires > now()) records[kindOf(id)].set(id, value);
    } catch (error) {
      if (error.code !== "ENOENT")
        throw new Error("Cannot read the encrypted session store.");
    }
  }
  async function write() {
    const iv = randomBytes(12),
      cipher = createCipheriv("aes-256-gcm", key, iv);
    const data = Buffer.concat([
      cipher.update(JSON.stringify(Object.values(records).flatMap((map) => [...map]))),
      cipher.final(),
    ]);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(
      `${file}.tmp`,
      JSON.stringify({
        iv: iv.toString("hex"),
        tag: cipher.getAuthTag().toString("hex"),
        data: data.toString("hex"),
      }),
      { mode: 0o600 },
    );
    await rename(`${file}.tmp`, file);
  }
  // Apply changes one at a time. A failed write restores the previous values.
  function transaction(apply) {
    const result = writing.then(async () => {
      const undo = [];
      const change = (id, value) => {
        const map = records[kindOf(id)], previous = map.get(id);
        undo.unshift(() => previous ? map.set(id, previous) : map.delete(id));
        if (value) map.set(id, value);
        else map.delete(id);
      };
      try {
        const value = apply(change);
        if (file && undo.length) await write();
        return value;
      } catch (error) {
        for (const restore of undo) restore();
        throw error;
      }
    });
    writing = result.catch(() => {});
    return result;
  }
  const live = (id) => {
    const value = records[kindOf(id)].get(id);
    return value?.expires > now() ? value : null;
  };
  const sweep = (kind, change) => {
    for (const [id, value] of records[kind]) if (value.expires <= now()) change(id);
  };
  function put(change, entries) {
    for (const [id, value] of entries) {
      const kind = kindOf(id), map = records[kind];
      if (kind === "sessions") {
        // Update only: recreating an ID would undo sign-out and session rotation.
        if (!live(id))
          throw new CommerceError("Your session changed. Reload this page.", 409, "session_changed");
      } else if (!map.has(id) && map.size >= limits[kind]) {
        sweep(kind, change);
        if (map.size >= limits[kind])
          throw capacity(kind === "profiles" ? "Profile storage" : kind === "reviews" ? "Review storage" : "The checkout store");
      }
      change(id, value);
    }
  }
  return {
    persistent: !!file,
    hasRoom: (kind) =>
      records[kind].size < limits[kind] ||
      [...records[kind].values()].some((value) => value.expires <= now()),
    async get(id) {
      return live(id);
    },
    // Replace oldSid with a new session, saving related records in the same write.
    // `data` may be a function of the new session ID.
    create(oldSid, data = {}, entries = []) {
      return transaction((change) => {
        if (oldSid) change(oldSid);
        sweep("sessions", change);
        put(change, entries);
        const sid = random();
        if (typeof data === "function") data = data(sid);
        const member = signedIn(data);
        const peers = [...records.sessions].filter(([, session]) => signedIn(session) === member);
        if (peers.length >= limits[member ? "members" : "guests"]) {
          if (member) throw capacity("The session store");
          // Replace the oldest guest, preferring one with nothing in the cart or wishlist.
          const empty = peers.find(([, { reactbd }]) => !reactbd?.lines?.length && !reactbd?.saved?.length);
          change((empty || peers[0])[0]);
        }
        const session = {
          ...data,
          csrf: random(),
          expires: Math.min(now() + ttl, data.tokenExpires || Infinity),
        };
        change(sid, session);
        return { sid, session };
      });
    },
    // Save every entry, or none of them.
    commit: (entries) => transaction((change) => put(change, entries)),
    set: (id, value) => transaction((change) => put(change, [[id, value]])),
    delete: (id) => transaction((change) => change(id)),
    dump: () => Object.values(records).flatMap((map) => [...map]),
    entries: (kind) => [...records[kind]].filter(([, value]) => value.expires > now()),
    // Delete a profile with its sessions, reviews, votes and reports in one write.
    // Decisions this person made as a moderator are kept without their name.
    forget: (shopperKey, author) => transaction((change) => {
      change(shopperKey);
      for (const [id, session] of records.sessions) if (session.shopperKey === shopperKey) change(id);
      for (const [id, record] of records.reviews) {
        const items = record.items.filter((r) => r.author !== author)
          .map((r) => r.helpful.includes(author) ? { ...r, helpful: r.helpful.filter((voter) => voter !== author) } : r)
          .map((r) => r.reports?.some(({ by }) => by === author) ? { ...r, reports: r.reports.filter(({ by }) => by !== author) } : r);
        const known = record.decisions || [];
        const decisions = known.map((d) => d.by === author ? { ...d, by: null, moderator: null } : d);
        if (items.length !== record.items.length || items.some((r, i) => r !== record.items[i]) || decisions.some((d, i) => d !== known[i]))
          change(id, { ...record, items, decisions });
      }
    }),
    // End every session of the profiles that match, keeping the profiles.
    endSessions: (matches) => transaction((change) => {
      for (const [id, { shopperKey }] of records.sessions)
        if (shopperKey && matches(shopperKey, records.profiles.get(shopperKey))) change(id);
    }),
    cleanup: () => transaction((change) => {
      const before = Object.fromEntries(Object.entries(records).map(([kind, map]) => [kind, map.size]));
      for (const kind of Object.keys(records)) sweep(kind, change);
      for (const [id, { shopperKey }] of records.sessions)
        if (shopperKey && !records.profiles.has(shopperKey)) change(id);
      return Object.fromEntries(Object.entries(records).map(([kind, map]) => [kind, before[kind] - map.size]));
    }),
    claimCheckout(userId, cartId) {
      return transaction((change) => {
        const id = `checkout:${userId}:${cartId}`;
        if (live(id)) return false;
        put(change, [[id, { expires: now() + 30 * 86400000, state: "pending" }]]);
        return true;
      });
    },
    releaseCheckout: (userId, cartId) =>
      transaction((change) => change(`checkout:${userId}:${cartId}`)),
  };
}
export function cookieId(request) {
  const matches = (request.headers.cookie || "")
    .split(";")
    .map((x) => x.trim())
    .filter((x) => x.startsWith("mavora_session="));
  return matches.length === 1 && /^mavora_session=[a-f\d]{64}$/.test(matches[0])
    ? matches[0].slice(15)
    : null;
}
export function sessionCookie(sid, secure = false) {
  return `mavora_session=${sid || ""}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${sid ? 28800 : 0}${secure ? "; Secure" : ""}`;
}
export function requireCSRF(request, session, body, origins) {
  if (
    ![origins].flat().includes(request.headers.origin) ||
    request.headers["sec-fetch-site"] === "cross-site"
  )
    throw new CommerceError(
      "This request did not come from Mavora.",
      403,
      "csrf",
    );
  const token = request.headers["x-csrf-token"] || body._csrf;
  if (
    typeof token !== "string" ||
    !/^[a-f\d]{64}$/.test(token) ||
    !session ||
    !timingSafeEqual(Buffer.from(token), Buffer.from(session.csrf))
  )
    throw new CommerceError("Reload the page and try again.", 403, "csrf");
}
