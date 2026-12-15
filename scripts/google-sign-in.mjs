import { createHash, timingSafeEqual } from "node:crypto";
import { CommerceError } from "./commerce-models.mjs";

// Google sends the shopper back here. Every origin that offers Google sign-in must
// list this address in its Google OAuth client; see docs/identity-protection.md.
export const googlePath = "/account/google/";

// What was started is remembered in the browser that started it, so an address
// made in another browser cannot sign anybody in. It never holds a Google token.
const cookie = (value, seconds, secure) =>
  `mavora_google=${value}; Path=${googlePath}; HttpOnly; SameSite=Lax; Max-Age=${seconds}${secure ? "; Secure" : ""}`;
const digest = (value) => createHash("sha256").update(value).digest("base64url");

export function googleCookie({ sessionId, state, next, remove = false }, secure) {
  return cookie(Buffer.from(JSON.stringify({ sessionId, state: digest(state), next, remove })).toString("base64url"), 600, secure);
}
export const endGoogleCookie = (secure) => cookie("", 0, secure);

export function readGoogleCookie(request) {
  const values = [...(request.headers.cookie || "").matchAll(/(?:^|;\s*)mavora_google=([\w-]+)/g)];
  if (values.length !== 1) return null;
  try {
    const { sessionId, state, next, remove } = JSON.parse(Buffer.from(values[0][1], "base64url"));
    return typeof sessionId === "string" && sessionId && typeof state === "string" ? { sessionId, state, next, remove: remove === true } : null;
  } catch { return null; }
}

// Check Google's reply and return what Firebase needs to finish the sign-in.
export function googleAnswer(started, url, origin) {
  const state = Buffer.from(digest(url.searchParams.get("state") || ""));
  const expected = Buffer.from(started?.state || "");
  if (state.length !== expected.length || !timingSafeEqual(state, expected))
    throw new CommerceError("This Google sign-in has expired or was already used. Try again.", 400, "link_expired");
  if (url.searchParams.get("error") === "access_denied") throw new CommerceError("Google sign-in was cancelled.", 400, "cancelled");
  if (!url.searchParams.get("code")) throw new CommerceError("Google sign-in was not completed. Try again.", 400, "auth_error");
  return { requestUri: origin + url.pathname + url.search, sessionId: started.sessionId };
}
