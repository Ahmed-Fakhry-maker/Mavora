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
export async function createSessionStore({
  file,
  secret,
  now = Date.now,
  ttl = 8 * 60 * 60 * 1000,
  max = 2000,
} = {}) {
  if (file && (!secret || secret.length < 32))
    throw new Error(
      "Persistent sessions require a secret of at least 32 characters.",
    );
  const key = secret && createHash("sha256").update(secret).digest();
  const sessions = new Map();
  let writing = Promise.resolve();
  if (file) {
    try {
      const envelope = JSON.parse(await readFile(file, "utf8"));
      const decipher = createDecipheriv(
        "aes-256-gcm",
        key,
        Buffer.from(envelope.iv, "hex"),
      );
      decipher.setAuthTag(Buffer.from(envelope.tag, "hex"));
      const data = Buffer.concat([
        decipher.update(Buffer.from(envelope.data, "hex")),
        decipher.final(),
      ]);
      for (const [sid, session] of JSON.parse(data))
        if (session.expires > now()) sessions.set(sid, session);
    } catch (error) {
      if (error.code !== "ENOENT")
        throw new Error("Cannot read the encrypted session store.");
    }
  }
  async function save() {
    if (!file) return;
    writing = writing
      .catch(() => {})
      .then(async () => {
        const iv = randomBytes(12),
          cipher = createCipheriv("aes-256-gcm", key, iv);
        const data = Buffer.concat([
          cipher.update(JSON.stringify([...sessions])),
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
      });
    await writing;
  }
  return {
    persistent: !!file,
    async get(sid) {
      const s = sessions.get(sid);
      if (s?.expires > now()) return s;
      if (s) {
        sessions.delete(sid);
        await save();
      }
      return null;
    },
    async create(oldSid, data = {}) {
      if (oldSid) sessions.delete(oldSid);
      for (const [k, s] of sessions) if (s.expires <= now()) sessions.delete(k);
      if (sessions.size >= max) {
        const disposable = [...sessions].find(
          ([k, v]) => !/^(checkout|shopper|reviews):/.test(k) && !v.token,
        );
        if (!disposable)
          throw new CommerceError(
            "The session store is at capacity. Try again later.",
            503,
          );
        sessions.delete(disposable[0]);
      }
      const sid = random(),
        session = {
          ...data,
          csrf: random(),
          expires: Math.min(now() + ttl, data.tokenExpires || Infinity),
        };
      sessions.set(sid, session);
      await save();
      return { sid, session };
    },
    async set(sid, session) {
      sessions.set(sid, session);
      await save();
    },
    async delete(sid) {
      sessions.delete(sid);
      await save();
    },
    async claimCheckout(userId, cartId) {
      const key = `checkout:${userId}:${cartId}`;
      if (sessions.has(key)) return false;
      if (sessions.size >= max)
        throw new CommerceError(
          "The checkout store is at capacity. Try again later.",
          503,
        );
      sessions.set(key, { expires: now() + 30 * 86400000, state: "pending" });
      await save();
      return true;
    },
    async releaseCheckout(userId, cartId) {
      sessions.delete(`checkout:${userId}:${cartId}`);
      await save();
    },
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
export function requireCSRF(request, session, body, origin) {
  if (
    request.headers.origin !== origin ||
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
