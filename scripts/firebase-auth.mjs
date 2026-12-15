import { CommerceError } from "./commerce-models.mjs";

// Use Firebase's HTTPS password API from the server so native forms keep working.
// Passwords are never stored. The refresh token is kept only encrypted with the
// session (see session-check.mjs), and no Firebase token reaches the browser.

// The claim comes straight from Google over HTTPS, so its signature needs no check.
function emailVerified(idToken) {
  try { return JSON.parse(Buffer.from(idToken.split(".")[1], "base64url")).email_verified === true; }
  catch { return false; }
}
export function createFirebaseAuth({
  apiKey = process.env.FIREBASE_API_KEY,
  projectId = process.env.FIREBASE_PROJECT_ID,
  fetchImpl = fetch,
} = {}) {
  apiKey = apiKey?.trim();
  projectId = projectId?.trim();
  const configured = !!(apiKey && projectId);
  const service = {
    provider: "firebase",
    projectId,
    configured,
    async authenticate(action, body) {
      return (await service.signIn(action, body)).identity;
    },
    // Check the password again before an irreversible change. remove() deletes the
    // Firebase user; its short-lived token stays inside this closure.
    async confirm(body) {
      const { identity, idToken } = await service.signIn("shopper-login", body);
      return {
        uid: identity.uid,
        async remove() {
          const response = await fetchImpl(
            `https://identitytoolkit.googleapis.com/v1/accounts:delete?key=${encodeURIComponent(apiKey)}`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json", Accept: "application/json" },
              body: JSON.stringify({ idToken }),
              redirect: "error",
              signal: AbortSignal.timeout(10000),
            },
          );
          if (!response.ok) throw new Error("Firebase did not delete the account.");
        },
      };
    },
    // Ask whether an account is still valid. Only a definite answer about this
    // account is "session_revoked"; anything else is an outage, so a wrong key,
    // a used-up quota or a Firebase fault cannot sign every shopper out.
    async refresh(refreshToken) {
      let response, value, reason;
      try {
        response = await fetchImpl(`https://securetoken.googleapis.com/v1/token?key=${encodeURIComponent(apiKey)}`, {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
          body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: refreshToken }).toString(),
          redirect: "error",
          signal: AbortSignal.timeout(3000),
        });
        value = await response.json();
      } catch (error) { reason = error.name; }
      if (response?.ok && typeof value?.id_token === "string" && typeof value.refresh_token === "string" && value.refresh_token)
        return { refreshToken: value.refresh_token, idToken: value.id_token, emailVerified: emailVerified(value.id_token) };
      const code = String(value?.error?.message || "").split(/[ :]/)[0];
      if (["TOKEN_EXPIRED", "USER_DISABLED", "USER_NOT_FOUND", "INVALID_REFRESH_TOKEN"].includes(code))
        throw new CommerceError("Your session has ended. Sign in again.", 401, "session_revoked");
      // Known codes are capitals only; other text could repeat the request.
      console.error("An account could not be checked with Firebase.", /^[A-Z_]+$/.test(code) ? code : reason || response?.status);
      throw new CommerceError("Accounts are temporarily unavailable. Try again shortly.", 503, "auth_unavailable");
    },
    async signIn(action, body) {
      if (!configured)
        throw new CommerceError(
          "Sign-in is not configured yet. Please try again later.",
          503,
          "auth_not_configured",
        );
      const register = action === "shopper-register";
      const email = typeof body.email === "string" ? body.email.trim() : "";
      if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
        throw new CommerceError("Enter a valid email address.");
      const password = body.password;
      // Existing accounts may have passwords shorter than the current signup policy.
      if (
        typeof password !== "string" ||
        !password.length ||
        password.length > 128
      )
        throw new CommerceError("Enter a password of up to 128 characters.");
      if (register && password.length < 6)
        throw new CommerceError("Use a password of at least 6 characters.");
      if (register && body.rePassword !== undefined && body.rePassword !== password)
        throw new CommerceError("The passwords must match.");
      const name = typeof body.name === "string" ? body.name.trim() : "";
      if (register && (!name || name.length > 60))
        throw new CommerceError("Enter a display name of 1–60 characters.");

      let response, value;
      try {
        response = await fetchImpl(
          `https://identitytoolkit.googleapis.com/v1/accounts:${register ? "signUp" : "signInWithPassword"}?key=${encodeURIComponent(apiKey)}`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Accept: "application/json",
            },
            body: JSON.stringify({
              email,
              password,
              returnSecureToken: true,
              ...(register ? { displayName: name } : {}),
            }),
            redirect: "error",
            signal: AbortSignal.timeout(10000),
          },
        );
        value = await response.json();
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
        const code = String(value?.error?.message || "").split(/[ :]/)[0];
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
        };
        const [message, status, errorCode] = errors[code] || [
          "Authentication could not be completed. Please try again later.",
          503,
        ];
        throw new CommerceError(message, status, errorCode || "auth_error");
      }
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
        name: register
          ? name
          : String(value.displayName || value.email.split("@")[0]).slice(0, 60),
      };
      return { identity, idToken: value.idToken };
    },
  };
  return service;
}
