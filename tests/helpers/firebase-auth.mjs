import { createFirebaseAuth } from "../../scripts/firebase-auth.mjs";

// In-process Firebase API double: no real accounts or network writes.
export function mockFirebase() {
  const users = new Map();
  const calls = [];
  const state = { failDelete: false };
  // Like Firebase, disabling a user or changing the password ends old refresh tokens.
  const tokens = new Map();
  // Emails Firebase would have sent, with their one-time codes.
  const outbox = [];
  const code = (type, user) => {
    const oobCode = `test-only-code-${outbox.length + 1}`;
    outbox.push({ type, email: user.email, oobCode, user, used: false });
  };
  function useCode(type, payload, apply) {
    const mail = outbox.find((item) => item.oobCode === payload.oobCode);
    if (!mail || mail.used || mail.type !== type) return Response.json({ error: { message: "INVALID_OOB_CODE" } }, { status: 400 });
    const refused = apply(mail.user);
    if (refused) return Response.json({ error: { message: refused } }, { status: 400 });
    mail.used = true;
    return Response.json({ email: mail.email, requestType: type, emailVerified: !!mail.user.emailVerified });
  }
  const claims = (user) => Buffer.from(JSON.stringify({ email: user.email, email_verified: !!user.emailVerified })).toString("base64url");
  const issue = (user) => {
    const refreshToken = `test-only-refresh-token-${tokens.size + 1}`;
    tokens.set(refreshToken, { user, password: user.password });
    return { idToken: `token-${user.localId}.${claims(user)}.signature`, refreshToken };
  };
  function refresh(body) {
    const fail = (message, status = 400) => Response.json({ error: { code: status, message } }, { status });
    if (state.refreshError) return fail(state.refreshError, state.refreshStatus);
    const token = tokens.get(new URLSearchParams(body).get("refresh_token"));
    if (!token) return fail("INVALID_REFRESH_TOKEN");
    if (![...users.values()].includes(token.user)) return fail("USER_NOT_FOUND");
    if (token.user.disabled) return fail("USER_DISABLED");
    if (token.password !== token.user.password) return fail("TOKEN_EXPIRED");
    const { idToken, refreshToken } = issue(token.user);
    return Response.json({ id_token: idToken, refresh_token: refreshToken, user_id: token.user.localId, project_id: "123", expires_in: "3600", token_type: "Bearer" });
  }
  const auth = createFirebaseAuth({
    apiKey: "test-only-key",
    projectId: "test-only-project",
    async fetchImpl(url, options) {
      if (state.offline) throw new TypeError(`fetch failed: ${url} ${options.body}`);
      if (url.startsWith("https://securetoken.googleapis.com/")) {
        calls.push({ url, options });
        await state.beforeRefresh?.();
        return refresh(options.body);
      }
      const payload = JSON.parse(options.body);
      calls.push({ url, options, payload });
      if (url.includes("accounts:delete")) {
        if (state.failDelete) throw new Error("offline");
        const [email] = [...users].find(([, user]) => `token-${user.localId}` === payload.idToken.split(".")[0]) || [];
        if (!email) return Response.json({ error: { message: "INVALID_ID_TOKEN" } }, { status: 400 });
        users.delete(email);
        return Response.json({});
      }
      if (url.includes("accounts:sendOobCode")) {
        await state.beforeSend?.();
        // Firebase sends nothing when it does not know the page to return to.
        if (state.unknownDomain && payload.continueUrl) return Response.json({ error: { message: "UNAUTHORIZED_CONTINUE_URI : Domain not allowlisted by project" } }, { status: 400 });
        const user = payload.idToken
          ? [...users.values()].find((item) => `token-${item.localId}` === payload.idToken.split(".")[0])
          : users.get(payload.email.toLowerCase());
        if (!user) return Response.json({ error: { message: payload.idToken ? "INVALID_ID_TOKEN" : "EMAIL_NOT_FOUND" } }, { status: 400 });
        code(payload.requestType, user);
        outbox.at(-1).continueUrl = payload.continueUrl;
        return Response.json({ email: user.email });
      }
      if (url.includes("accounts:resetPassword")) return useCode("PASSWORD_RESET", payload, (user) => {
        if (payload.newPassword.length < 8) return "PASSWORD_DOES_NOT_MEET_REQUIREMENTS : Missing password requirements";
        user.password = payload.newPassword;
      });
      if (url.includes("accounts:update")) return useCode("VERIFY_EMAIL", payload, (user) => { user.emailVerified = true; });
      const email = payload.email.toLowerCase();
      let user = users.get(email);
      const fail = (message) =>
        Response.json({ error: { message } }, { status: 400 });
      if (url.includes("accounts:signUp")) {
        if (user) return fail("EMAIL_EXISTS");
        user = {
          localId: `uid-${users.size + 1}`,
          email,
          displayName: payload.displayName,
          password: payload.password,
        };
        users.set(email, user);
      } else if (!user || user.password !== payload.password)
        return fail("INVALID_LOGIN_CREDENTIALS");
      else if (user.disabled) return fail("USER_DISABLED");
      return Response.json({
        localId: user.localId,
        email: user.email,
        displayName: user.displayName,
        ...issue(user),
        expiresIn: "3600",
      });
    },
  });
  return { auth, users, calls, state, outbox };
}
