import { CommerceError } from "./commerce-models.mjs";
import { log } from "./log.mjs";

// Use Firebase's HTTPS password API from the server so native forms keep working.
// Passwords are never stored. The refresh token is kept only encrypted with the
// session (see session-check.mjs), and no Firebase token reaches the browser.

// The claim comes straight from Google over HTTPS, so its signature needs no check.
function emailVerified(idToken) {
  try { return JSON.parse(Buffer.from(idToken.split(".")[1], "base64url")).email_verified === true; }
  catch { return false; }
}
const errors = {
  EMAIL_EXISTS: [
    "An account already uses this email. Sign in instead.",
    409,
  ],
  INVALID_EMAIL: ["Enter a valid email address.", 400],
  WEAK_PASSWORD: [
    "Choose a stronger password that meets the account password requirements.",
    400,
  ],
  PASSWORD_DOES_NOT_MEET_REQUIREMENTS: [
    "Choose a stronger password that meets the account password requirements.",
    400,
  ],
  INVALID_LOGIN_CREDENTIALS: [
    "The email or password is incorrect.",
    401,
    "credentials",
  ],
  EMAIL_NOT_FOUND: [
    "The email or password is incorrect.",
    401,
    "credentials",
  ],
  INVALID_PASSWORD: [
    "The email or password is incorrect.",
    401,
    "credentials",
  ],
  USER_DISABLED: [
    "This account has been disabled. Contact support for help.",
    403,
  ],
  TOO_MANY_ATTEMPTS_TRY_LATER: [
    "Too many attempts. Please wait before trying again.",
    429,
  ],
  OPERATION_NOT_ALLOWED: [
    "Email and password sign-in is currently unavailable. Contact support for help.",
    503,
  ],
  CONFIGURATION_NOT_FOUND: [
    "Sign-in is not configured yet. Please try again later.",
    503,
  ],
  EXPIRED_OOB_CODE: ["This link has expired or was already used. Ask for a new one.", 400, "link_expired"],
  INVALID_OOB_CODE: ["This link has expired or was already used. Ask for a new one.", 400, "link_expired"],
};
const codeOf = (value) => String(value?.error?.message || "").split(/[ :]/)[0];
function failure(value) {
  const [message, status, code] = errors[codeOf(value)] || ["Authentication could not be completed. Please try again later.", 503];
  return new CommerceError(message, status, code || "auth_error");
}
// Known codes are capitals only; any other text could repeat the request.
const safeReason = (value, error, response) =>
  /^[A-Z_]+$/.test(codeOf(value)) ? codeOf(value) : error?.name || response?.status;
function newPassword({ password, rePassword }) {
  if (typeof password !== "string" || password.length < 6 || password.length > 128)
    throw new CommerceError("Use a password of 6–128 characters.");
  if (rePassword !== undefined && rePassword !== password) throw new CommerceError("The passwords must match.");
  return password;
}
export function emailAddress(value) {
  const email = typeof value === "string" ? value.trim() : "";
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new CommerceError("Enter a valid email address.");
  return email;
}

export function createFirebaseAuth({
  apiKey = process.env.FIREBASE_API_KEY,
  projectId = process.env.FIREBASE_PROJECT_ID,
  // Off by default: it also needs the shop's address in the Google OAuth client.
  google = process.env.FIREBASE_GOOGLE_SIGN_IN === "true",
  fetchImpl = fetch,
} = {}) {
  apiKey = apiKey?.trim();
  projectId = projectId?.trim();
  const configured = !!(apiKey && projectId);
  // Throws only when no answer arrived.
  async function call(method, payload) {
    const response = await fetchImpl(
      `https://identitytoolkit.googleapis.com/v1/accounts:${method}?key=${encodeURIComponent(apiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(payload),
        redirect: "error",
        signal: AbortSignal.timeout(10000),
      },
    );
    return { response, value: await response.json() };
  }
  // `continueUrl` is where Firebase's own page leads back to. Firebase refuses to
  // send anything when that domain is not authorized, so then send without it.
  async function sendCode(payload, continueUrl) {
    const answer = await call("sendOobCode", { ...payload, continueUrl });
    if (answer.response.ok || !continueUrl || !/_CONTINUE_URI$/.test(codeOf(answer.value))) return answer;
    log("error", "Emails have no link back to the shop. Add its domain to Firebase's Authorized domains.", { reason: codeOf(answer.value) });
    return call("sendOobCode", payload);
  }
  function requireConfigured() {
    if (!configured)
      throw new CommerceError("Sign-in is not configured yet. Please try again later.", 503, "auth_not_configured");
  }
  // Returns the account that Firebase confirmed, whichever way it signed in.
  function confirmed(value, name) {
    if (
      typeof value?.localId !== "string" ||
      !value.localId ||
      value.localId.length > 128 ||
      typeof value.email !== "string" ||
      !value.email ||
      typeof value.idToken !== "string" ||
      !value.idToken ||
      typeof value.refreshToken !== "string" ||
      !value.refreshToken
    )
      throw new CommerceError(
        "Sign-in was not confirmed. Please try signing in again.",
        502,
        "invalid_response",
      );
    const identity = {
      uid: value.localId,
      projectId,
      email: value.email,
      emailVerified: emailVerified(value.idToken),
      refreshToken: value.refreshToken,
      idToken: value.idToken,
      name: name || String(value.displayName || value.email.split("@")[0]).slice(0, 60),
    };
    return { identity, idToken: value.idToken, isNew: value.isNewUser === true };
  }
  const googleUnavailable = () => new CommerceError("Google sign-in is currently unavailable. Try again later or use your email address and password.", 503, "auth_unavailable");
  // Google's code is worth nothing without the client secret, which only Firebase has.
  async function signInWithGoogle({ requestUri, sessionId }) {
    let response, value, failed;
    try { ({ response, value } = await call("signInWithIdp", { requestUri, sessionId, returnSecureToken: true })); } catch (error) { failed = error; }
    if (response?.ok && value?.needConfirmation)
      throw new CommerceError("An account already uses this email. Sign in with your password instead.", 409);
    if (response?.ok) return confirmed(value);
    if (codeOf(value) === "USER_DISABLED") throw failure(value);
    log("error", "A Google sign-in was not completed.", { reason: safeReason(value, failed, response) });
    if (/^INVALID_(CREDENTIAL|IDP)/.test(codeOf(value)))
      throw new CommerceError("This Google sign-in has expired or was already used. Try again.", 400, "link_expired");
    throw googleUnavailable();
  }
  const service = {
    provider: "firebase",
    projectId,
    configured,
    google: configured && google,
    // Where to send the shopper, and what their browser must bring back.
    async startGoogle(continueUri, email) {
      let response, value, failed, address;
      try {
        ({ response, value } = await call("createAuthUri", {
          providerId: "google.com", continueUri, authFlowType: "CODE_FLOW", oauthScope: "profile",
          // Always show which account is used, also on a shared computer.
          customParameter: { prompt: "select_account", ...(email ? { login_hint: email } : {}) },
        }));
        address = URL.parse(value?.authUri);
      } catch (error) { failed = error; }
      const state = address?.searchParams.get("state");
      if (response?.ok && address?.origin === "https://accounts.google.com" && state && typeof value.sessionId === "string" && value.sessionId)
        return { location: address.href, state, sessionId: value.sessionId };
      log("error", "Google sign-in could not start.", { reason: safeReason(value, failed, response) });
      throw googleUnavailable();
    },
    async authenticate(action, body) {
      return (await service.signIn(action, body)).identity;
    },
    // Check the password, or Google, again before an irreversible change. remove() deletes the
    // Firebase user; its short-lived token stays inside this closure.
    async confirm(body, action = "shopper-login") {
      const { identity, idToken, isNew } = await service.signIn(action, body);
      return {
        uid: identity.uid,
        isNew,
        async remove() {
          const { response } = await call("delete", { idToken });
          if (!response.ok) throw new Error("Firebase did not delete the account.");
        },
      };
    },
    // Ask whether an account is still valid. Only a definite answer about this
    // account is "session_revoked"; anything else is an outage, so a wrong key,
    // a used-up quota or a Firebase fault cannot sign every shopper out.
    async refresh(refreshToken) {
      let response, value, failed;
      try {
        response = await fetchImpl(`https://securetoken.googleapis.com/v1/token?key=${encodeURIComponent(apiKey)}`, {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
          body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: refreshToken }).toString(),
          redirect: "error",
          signal: AbortSignal.timeout(3000),
        });
        value = await response.json();
      } catch (error) { failed = error; }
      if (response?.ok && typeof value?.id_token === "string" && typeof value.refresh_token === "string" && value.refresh_token)
        return { refreshToken: value.refresh_token, emailVerified: emailVerified(value.id_token) };
      if (["TOKEN_EXPIRED", "USER_DISABLED", "USER_NOT_FOUND", "INVALID_REFRESH_TOKEN"].includes(codeOf(value)))
        throw new CommerceError("Your session has ended. Sign in again.", 401, "session_revoked");
      log("error", "An account could not be checked with Firebase.", { reason: safeReason(value, failed, response) });
      throw new CommerceError("Accounts are temporarily unavailable. Try again shortly.", 503, "auth_unavailable");
    },
    // Runs after the reply was sent, so its result and duration cannot reveal
    // whether an account exists. It never rejects.
    async sendReset(email, continueUrl) {
      let response, value, failed;
      try { ({ response, value } = await sendCode({ requestType: "PASSWORD_RESET", email }, continueUrl)); } catch (error) { failed = error; }
      if (!response?.ok && codeOf(value) !== "EMAIL_NOT_FOUND")
        log("error", "A password reset message was not sent.", { reason: safeReason(value, failed, response) });
    },
    // Returns the account's email address. Firebase ends its other sessions too.
    async resetPassword(body) {
      requireConfigured();
      const password = newPassword(body);
      let response, value;
      try { ({ response, value } = await call("resetPassword", { oobCode: body.oobCode, newPassword: password })); } catch {
        throw new CommerceError("The password change was not confirmed. Try signing in with the new password before asking for another link.", 503, "unknown_outcome");
      }
      if (!response.ok) throw failure(value);
      return emailAddress(value?.email);
    },
    async sendVerification(idToken, continueUrl) {
      let response, value, failed;
      try { ({ response, value } = await sendCode({ requestType: "VERIFY_EMAIL", idToken }, continueUrl)); } catch (error) { failed = error; }
      if (response?.ok) return;
      log("error", "A confirmation message was not sent.", { reason: safeReason(value, failed, response) });
      throw new CommerceError("The message could not be sent right now. Try again in a few minutes.", 503, "email_unavailable");
    },
    async confirmEmail(oobCode) {
      requireConfigured();
      let response, value;
      try { ({ response, value } = await call("update", { oobCode })); } catch {
        throw new CommerceError("Your email address was not confirmed. Try again shortly.", 503, "auth_unavailable");
      }
      if (!response.ok) throw failure(value);
    },
    async signIn(action, body) {
      requireConfigured();
      if (action === "shopper-google") return signInWithGoogle(body);
      const register = action === "shopper-register";
      const email = emailAddress(body.email);
      const password = body.password;
      // Existing accounts may have passwords shorter than the current signup policy.
      if (
        typeof password !== "string" ||
        !password.length ||
        password.length > 128
      )
        throw new CommerceError("Enter a password of up to 128 characters.");
      if (register) newPassword(body);
      const name = typeof body.name === "string" ? body.name.trim() : "";
      if (register && (!name || name.length > 60))
        throw new CommerceError("Enter a display name of 1–60 characters.");

      let response, value;
      try {
        ({ response, value } = await call(register ? "signUp" : "signInWithPassword", {
          email, password, returnSecureToken: true, ...(register ? { displayName: name } : {}),
        }));
      } catch {
        throw new CommerceError(
          register
            ? "Account creation was not confirmed. Try signing in before creating another account."
            : "Sign-in is temporarily unavailable. Please try again later.",
          503,
          register ? "unknown_outcome" : "auth_unavailable",
        );
      }
      if (!response.ok) {
        // Never echo upstream errors, which can contain submitted credentials.
        throw failure(value);
      }
      return confirmed(value, register && name);
    },
  };
  return service;
}
