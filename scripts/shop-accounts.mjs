import { CommerceError } from "./commerce-models.mjs";
import { profileEnded } from "./shoppers.mjs";
import { sessionCookie } from "./session.mjs";
import { endGoogleCookie, googleAnswer, googleCookie, googlePath, readGoogleCookie } from "./google-sign-in.mjs";
import { rules, spend } from "./limits.mjs";
import { errorFields, log } from "./log.mjs";
import { safeReturn } from "./shop-forms.mjs";

// Shopper accounts on the running shop: email sign-in and registration through
// Firebase, Google, email links, signing out and deleting an account.
// `req` is one request's state; these may change its session and cookie.
export const accountActions = new Set([
  "shopper-register", "shopper-login", "shopper-google", "shopper-delete-google", "email-verify",
  "password-forgot", "password-reset", "shopper-logout", "shopper-logout-all", "shopper-delete",
]);

export function shopperAccounts({ store, firebaseAuth, config, background }) {
  // The password was right, but nobody has shown that they own the address yet.
  async function refuseUnconfirmed(email, idToken, continueUrl) {
    const refuse = (message, status = 403) => new CommerceError(`Confirm your email address before signing in. ${message}`, status, "email_unverified");
    const { allowed } = await store.consume(`verifyAccount:${email}`, rules.verifyAccount);
    if (!allowed) throw refuse("Use the link we already sent you, or try again in an hour to get another.");
    try { await firebaseAuth.sendVerification(idToken, continueUrl); }
    catch { throw refuse("The message with the link could not be sent right now. Try again in a few minutes.", 503); }
    throw refuse("We sent a new link to your inbox. Check your spam folder too.");
  }
  async function removeAccount(req, user) {
    // Delete shopping first: if Firebase then fails, the shopper can sign in and
    // repeat it, while the other order could leave data nobody can reach.
    ({ sid: req.sid, session: req.session } = await store.deleteShopper(req.sid, user.uid));
    req.response.appendHeader("Set-Cookie", sessionCookie(req.sid, config.production));
    try { await user.remove(); } catch (error) {
      log("error", "A Firebase account was not deleted.", { error: errorFields(error) });
      throw new CommerceError("Your shopping data, reviews and votes were deleted, but deleting the sign-in account was not confirmed. Sign in and delete it again to finish.", 503, "unknown_outcome");
    }
    return "/account/?deleted=1";
  }

  // Google sends the shopper back here after "Continue with Google".
  const isGoogleReturn = (req) => !!firebaseAuth?.google && req.path === googlePath && req.request.method === "GET";
  async function googleReturn(req) {
    const { request, response, url, address, origin, origins, redirect } = req;
    const started = readGoogleCookie(request), next = safeReturn(started?.next);
    response.appendHeader("Set-Cookie", endGoogleCookie(config.production));
    req.shopperSubmission = { next }; // Problems are shown on the sign-in page.
    if (req.session.shopper && !started?.remove) {
      redirect(next);
      return true;
    }
    const host = origins.find((value) => new URL(value).host === request.headers.host) || origin;
    const answer = googleAnswer(started, url, host);
    await spend(store, [["googleAddress", address]]);
    if (started.remove) {
      if (!req.session.shopper) throw profileEnded();
      const user = await firebaseAuth.confirm(answer, "shopper-google");
      let destination;
      try { destination = await removeAccount(req, user); } catch (error) {
        // Choosing another Google account must not leave a new, empty one behind.
        if (error.code === "credentials" && user.isNew) await user.remove().catch(() => {});
        throw error;
      }
      redirect(destination);
      return true;
    }
    const verified = await store.verify("shopper-google", answer);
    if (!verified.emailVerified) throw new CommerceError("Google has not confirmed this email address. Confirm it with Google, then try again.", 403, "email_unverified");
    ({ sid: req.sid, session: req.session } = await store.signIn(req.sid, verified));
    response.appendHeader("Set-Cookie", sessionCookie(req.sid, config.production));
    redirect(next);
    return true;
  }

  // One of accountActions, after its form, limits and lock were checked. Returns where to go next.
  async function act(req, action, body, resetEmail) {
    const { request, response, origin } = req;
    const signingIn = ["shopper-register", "shopper-login"].includes(action);
    const google = ["shopper-google", "shopper-delete-google"].includes(action);
    // The identity provider can be slow, so contact it before any lock or transaction.
    const verified = signingIn && await store.verify(action, body);
    let destination;
    if (signingIn && firebaseAuth?.sendVerification && !verified.emailVerified) {
      const confirmed = `${origin}/account/?verified=1`;
      if (action === "shopper-login") await refuseUnconfirmed(String(body.email).trim().toLowerCase(), verified.idToken, confirmed);
      // Registration succeeded, whatever happens to this message: signing in sends another.
      const sent = await firebaseAuth.sendVerification(verified.idToken, confirmed).then(() => true, () => false);
      const next = safeReturn(body.next);
      destination = `/account/sign-in/?emailed=${sent ? 1 : 0}${next === "/account/" ? "" : `&next=${encodeURIComponent(next)}`}`;
    } else if (signingIn) {
      ({ sid: req.sid, session: req.session } = await store.signIn(req.sid, verified));
      destination = safeReturn(body.next);
    } else if (google) {
      const remove = action === "shopper-delete-google";
      if (remove && !req.session.shopper) throw profileEnded();
      // Return to the address this browser uses; its Origin was checked above.
      const { location, ...started } = await firebaseAuth.startGoogle(request.headers.origin + googlePath, remove && req.session.shopper.email);
      response.appendHeader("Set-Cookie", googleCookie({ ...started, remove, next: safeReturn(body.next) }, config.production));
      destination = location;
    } else if (action === "email-verify") {
      await firebaseAuth.confirmEmail(body.oobCode);
      destination = "/account/?verified=1";
    } else if (resetEmail) {
      // Reply first: waiting would reveal by its duration whether the account exists.
      const sending = firebaseAuth.sendReset(resetEmail, `${origin}/account/?reset=1`);
      background?.(sending);
      destination = "/account/forgot-password/?sent=1";
    } else if (action === "password-reset") {
      const email = await firebaseAuth.resetPassword(body);
      // Without this, Firebase's answer would still end them at their next check.
      await store.endAccount(email).catch((error) => log("error", "Sessions were not ended after a password reset.", { error: errorFields(error) }));
      req.session = await store.open(req.sid);
      if (!req.session) ({ sid: req.sid, session: req.session } = await store.createGuest(req.sid));
      destination = "/account/?reset=1";
    } else if (action === "shopper-logout") {
      ({ sid: req.sid, session: req.session } = await store.signOut(req.sid));
      destination = "/account/";
    } else if (action === "shopper-logout-all") {
      ({ sid: req.sid, session: req.session } = await store.signOutEverywhere(req.sid));
      destination = "/account/?signedout=1";
    } else if (action === "shopper-delete") {
      if (!req.session.shopper) throw profileEnded();
      if (!firebaseAuth?.confirm) throw new CommerceError("Account deletion is not available on this server.", 503);
      const user = await firebaseAuth.confirm({ email: req.session.shopper.email, password: body.password });
      destination = await removeAccount(req, user);
    }
    return destination;
  }
  return { isGoogleReturn, googleReturn, act };
}
