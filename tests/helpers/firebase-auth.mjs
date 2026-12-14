import { createFirebaseAuth } from "../../scripts/firebase-auth.mjs";

// In-process Firebase API double: no real accounts or network writes.
export function mockFirebase() {
  const users = new Map();
  const calls = [];
  const state = { failDelete: false };
  const auth = createFirebaseAuth({
    apiKey: "test-only-key",
    projectId: "test-only-project",
    async fetchImpl(url, options) {
      const payload = JSON.parse(options.body);
      calls.push({ url, options, payload });
      if (url.includes("accounts:delete")) {
        if (state.failDelete) throw new Error("offline");
        const [email] = [...users].find(([, user]) => `token-${user.localId}` === payload.idToken) || [];
        if (!email) return Response.json({ error: { message: "INVALID_ID_TOKEN" } }, { status: 400 });
        users.delete(email);
        return Response.json({});
      }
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
      return Response.json({
        localId: user.localId,
        email: user.email,
        displayName: user.displayName,
        idToken: `token-${user.localId}`,
        refreshToken: "test-only-refresh-token",
        expiresIn: "3600",
      });
    },
  });
  return { auth, users, calls, state };
}
