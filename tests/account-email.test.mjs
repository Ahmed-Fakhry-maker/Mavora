import { test } from "node:test";
import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import { mockFirebase } from "./helpers/firebase-auth.mjs";
import { startCartServer } from "./helpers/cart-server.mjs";

const options = { timeout: 60000 };
async function until(check) {
  for (let i = 0; i < 100; i++) {
    const value = check();
    if (value) return value;
    await sleep(20);
  }
  assert.fail("Timed out.");
}
// A browser without JavaScript: it follows links and submits the forms it is shown.
async function start(t) {
  const firebase = mockFirebase();
  const shop = await startCartServer({ firebaseAuth: firebase.auth });
  t.after(() => shop.close());
  function browser() {
    let cookie = "";
    const visit = async (path, init = {}) => {
      const response = await fetch(shop.origin + path, { redirect: "manual", ...init, headers: { ...init.headers, cookie } });
      cookie = response.headers.get("set-cookie")?.split(";")[0] ?? cookie;
      const location = response.headers.get("location");
      if (location) return visit(location);
      return { status: response.status, path, html: await response.text(), headers: response.headers };
    };
    async function submit(page, action, values = {}) {
      const form = page.html.match(new RegExp(`<form method="post" action="(/api/commerce/${action})".*?</form>`, "s"));
      assert.ok(form, `${action} form on ${page.path}`);
      const fields = [...form[0].matchAll(/<input[^>]*name="([^"]+)"[^>]*>/g)].map(([input, name]) =>
        [name, values[name] ?? input.match(/ value="([^"]*)"/)?.[1].replace(/&amp;/g, "&") ?? ""]);
      for (const name of Object.keys(values)) assert.ok(fields.some(([field]) => field === name), `${name} field`);
      return visit(form[1], { method: "POST", headers: { origin: shop.origin, "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(fields) });
    }
    const signIn = async (email, password) => submit(await visit("/account/sign-in/"), "shopper-login", { email, password });
    const register = async (email) => submit(await visit("/account/register/"), "shopper-register", { name: "Sam", email, password: "old-password", rePassword: "old-password" });
    return {
      visit, submit, signIn, register,
      user: async () => JSON.parse((await visit("/api/commerce/session")).html).user?.email ?? null,
      // Register, confirm the address and sign in.
      async join(email) {
        await register(email);
        firebase.users.get(email).emailVerified = true;
        return signIn(email, "old-password");
      },
    };
  }
  const mails = (type) => firebase.outbox.filter((mail) => mail.type === type);
  // Firebase appends these to the action address configured for the project.
  const link = ({ type, oobCode }) => `/account/action/?mode=${type === "PASSWORD_RESET" ? "resetPassword" : "verifyEmail"}&oobCode=${oobCode}&apiKey=test-only-key&lang=en`;
  return { firebase, shop, browser, mails, link };
}

test("a forgotten password is reset without JavaScript and ends every session", options, async (t) => {
  const { browser, mails, link } = await start(t);
  const [phone, laptop, other] = [browser(), browser(), browser()];
  await phone.join("sam@example.com");
  await other.join("other@example.com");
  assert.equal(await phone.user(), "sam@example.com");
  const signIn = await laptop.visit("/account/sign-in/");
  assert.match(signIn.html, /href="\/account\/forgot-password\/"/);
  const sent = await laptop.submit(await laptop.visit("/account/forgot-password/"), "password-forgot", { email: " Sam@example.com " });
  assert.equal(sent.status, 200);
  assert.match(sent.html, /If an account uses that address/);
  const mail = await until(() => mails("PASSWORD_RESET")[0]);
  const page = await laptop.visit(link(mail));
  assert.equal(page.status, 200);
  assert.equal(page.headers.get("cache-control"), "no-store");
  assert.equal(page.headers.get("referrer-policy"), "same-origin");
  assert.doesNotMatch(page.html, /test-only-key/);
  const passwords = (password, rePassword = password) => ({ password, rePassword });
  const mismatch = await laptop.submit(page, "password-reset", passwords("new-password", "different"));
  assert.equal(mismatch.status, 400);
  assert.match(mismatch.html, /passwords must match/);
  // The form keeps the code, so a weak password can be corrected.
  const weak = await laptop.submit(mismatch, "password-reset", passwords("short1"));
  assert.match(weak.html, /stronger password/);
  assert.doesNotMatch(weak.html, /short1/);
  const done = await laptop.submit(weak, "password-reset", passwords("new-password"));
  assert.equal(done.status, 200);
  assert.match(done.html, /Your password was changed/);
  assert.equal(await phone.user(), null, "other browsers are signed out");
  assert.equal(await other.user(), "other@example.com");
  assert.equal((await laptop.signIn("sam@example.com", "old-password")).status, 401);
  await laptop.signIn("sam@example.com", "new-password");
  assert.equal(await laptop.user(), "sam@example.com");
  const reused = await phone.submit(await phone.visit(link(mail)), "password-reset", passwords("another-password"));
  assert.equal(reused.status, 400);
  assert.match(reused.html, /have expired, been used already/);
  assert.match(reused.html, /href="\/account\/forgot-password\/"/);
});

test("the reply does not reveal whether an account exists", options, async (t) => {
  const { firebase, browser, mails } = await start(t);
  await browser().register("sam@example.com");
  let release;
  firebase.state.beforeSend = () => new Promise((resolve) => { release = resolve; });
  const replies = [];
  for (const email of ["sam@example.com", "nobody@example.com"]) {
    const visitor = browser();
    const reply = await visitor.submit(await visitor.visit("/account/forgot-password/"), "password-forgot", { email });
    replies.push([reply.status, reply.path, reply.html.replace(/[a-f\d]{64}/g, "")]);
    release(); // The reply arrived while Firebase was still working.
  }
  assert.deepEqual(replies[0], replies[1]);
  assert.doesNotMatch(replies[0][2], /sam@|nobody@/);
  await until(() => mails("PASSWORD_RESET").length === 1);
  const visitor = browser();
  const invalid = await visitor.submit(await visitor.visit("/account/forgot-password/"), "password-forgot", { email: "nonsense" });
  assert.equal(invalid.status, 400);
  assert.match(invalid.html, /valid email address/);
});

test("reset messages are limited per account, existing or not", options, async (t) => {
  const { browser } = await start(t);
  for (const email of ["sam@example.com", "nobody@example.com"]) {
    if (email.startsWith("sam")) await browser().register(email);
    const ask = async () => {
      const visitor = browser();
      return (await visitor.submit(await visitor.visit("/account/forgot-password/"), "password-forgot", { email })).status;
    };
    assert.deepEqual([await ask(), await ask(), await ask(), await ask()], [200, 200, 200, 429], email);
  }
});

test("email links that cannot be used explain themselves", options, async (t) => {
  const { browser } = await start(t);
  const visitor = browser();
  for (const query of ["", "?mode=resetPassword", "?mode=recoverEmail&oobCode=test-only-code-1", "?mode=nonsense&oobCode=x", `?mode=resetPassword&oobCode=${encodeURIComponent('"><script>x')}`]) {
    const page = await visitor.visit(`/account/action/${query}`);
    assert.equal(page.status, 400, query);
    assert.match(page.html, /This link can’t be used/);
    assert.doesNotMatch(page.html, /<script>x/);
  }
});

test("a lost connection during a reset is reported as unconfirmed, without private details", options, async (t) => {
  const { firebase, browser, mails, link } = await start(t);
  const logged = [];
  t.mock.method(console, "error", (...args) => logged.push(args.map(String).join(" ")));
  const visitor = browser();
  await visitor.register("sam@example.com");
  await visitor.submit(await visitor.visit("/account/forgot-password/"), "password-forgot", { email: "sam@example.com" });
  const page = await visitor.visit(link(await until(() => mails("PASSWORD_RESET")[0])));
  firebase.state.offline = true;
  const reply = await visitor.submit(page, "password-reset", { password: "new-password", rePassword: "new-password" });
  assert.equal(reply.status, 503);
  assert.match(reply.html, /was not confirmed/);
  await visitor.submit(await visitor.visit("/account/forgot-password/"), "password-forgot", { email: "sam@example.com" });
  await until(() => logged.length);
  assert.doesNotMatch(logged.join("\n"), /sam@|test-only|new-password/);
});

test("signing in needs an email address confirmed by a button", options, async (t) => {
  const { shop, browser, mails, link } = await start(t);
  const [visitor, elsewhere] = [browser(), browser()];
  const { csrf } = JSON.parse((await visitor.visit("/api/commerce/session")).html);
  const added = await visitor.visit("/api/commerce/cart-add", { method: "POST", headers: { origin: shop.origin, accept: "application/json", "content-type": "application/json" }, body: JSON.stringify({ _csrf: csrf, productId: "products-1", size: "M" }) });
  assert.equal(added.status, 200);
  const registered = await visitor.register("sam@example.com");
  assert.equal(registered.status, 200);
  assert.match(registered.path, /^\/account\/sign-in\//);
  assert.match(registered.html, /We sent you a link/);
  assert.equal(await visitor.user(), null, "registering does not sign in");
  const mail = await until(() => mails("VERIFY_EMAIL")[0]);
  assert.equal(mail.email, "sam@example.com");
  const refused = await visitor.signIn("sam@example.com", "old-password");
  assert.equal(refused.status, 403);
  assert.match(refused.html, /Confirm your email address before signing in/);
  assert.match(refused.html, /value="sam@example.com"/);
  assert.doesNotMatch(refused.html, /value="old-password"/);
  assert.equal(await visitor.user(), null);
  assert.doesNotMatch(await shop.dump(), /sam@example\.com/, "nothing is stored before the address is confirmed");
  // Only someone who knows the password learns that the address is unconfirmed.
  const wrong = await elsewhere.signIn("sam@example.com", "wrong-password");
  assert.equal(wrong.status, 401);
  assert.doesNotMatch(wrong.html, /Confirm your email/);
  // Mail scanners open links, so opening one must change nothing.
  const page = await elsewhere.visit(link(mail));
  await elsewhere.visit(link(mail));
  assert.equal(page.status, 200);
  assert.equal(mail.used, false);
  const done = await elsewhere.submit(page, "email-verify");
  assert.equal(done.status, 200);
  assert.match(done.html, /Your email address is confirmed\. Sign in to continue/);
  assert.equal(await elsewhere.user(), null, "the link alone does not sign in");
  assert.equal((await visitor.signIn("sam@example.com", "old-password")).status, 200);
  assert.equal(await visitor.user(), "sam@example.com");
  assert.equal(JSON.parse((await visitor.visit("/api/commerce/cart")).html).items.length, 1, "the guest cart is kept");
  const again = await elsewhere.submit(await elsewhere.visit(link(mail)), "email-verify");
  assert.equal(again.status, 400);
  assert.match(again.html, /already confirmed/);
});

test("Firebase's own pages lead back to the shop, and an unknown domain never stops a message", options, async (t) => {
  const { firebase, shop, browser, mails } = await start(t);
  const logged = [];
  t.mock.method(console, "error", (...args) => logged.push(args.map(String).join(" ")));
  const visitor = browser();
  const ask = async () => visitor.submit(await visitor.visit("/account/forgot-password/"), "password-forgot", { email: "sam@example.com" });
  await visitor.register("sam@example.com");
  await visitor.signIn("sam@example.com", "old-password");
  await ask();
  const [first, second] = await until(() => mails("VERIFY_EMAIL").length === 2 && mails("VERIFY_EMAIL"));
  const reset = await until(() => mails("PASSWORD_RESET")[0]);
  for (const mail of [first, second, reset]) assert.equal(new URL(mail.continueUrl).origin, shop.origin);
  const back = async (mail) => (await browser().visit(mail.continueUrl.slice(shop.origin.length))).html;
  assert.match(await back(first), /Your email address is confirmed\. Sign in to continue/);
  assert.match(await back(reset), /Your password was changed\. Sign in with your new password/);
  firebase.state.unknownDomain = true;
  assert.match((await visitor.signIn("sam@example.com", "old-password")).html, /We sent a new link/);
  await ask();
  await until(() => mails("PASSWORD_RESET").length === 2);
  assert.equal(mails("VERIFY_EMAIL").length, 3);
  assert.equal(mails("VERIFY_EMAIL")[2].continueUrl, undefined);
  assert.match(logged.join("\n"), /Authorized domains/);
  assert.doesNotMatch(logged.join("\n"), /sam@|token/);
});

test("signing in unconfirmed sends another link, within limits", options, async (t) => {
  const { firebase, browser, mails } = await start(t);
  const visitor = browser();
  await visitor.register("sam@example.com");
  await until(() => mails("VERIFY_EMAIL").length === 1);
  await visitor.signIn("sam@example.com", "wrong-password");
  assert.equal(mails("VERIFY_EMAIL").length, 1, "a wrong password sends nothing");
  for (let i = 2; i <= 4; i++) {
    const reply = await visitor.signIn(i % 2 ? "sam@example.com" : "Sam@example.com", "old-password");
    assert.equal(reply.status, 403);
    assert.match(reply.html, /We sent a new link/);
    assert.equal(mails("VERIFY_EMAIL").length, i);
  }
  const limited = await visitor.signIn("sam@example.com", "old-password");
  assert.equal(limited.status, 403);
  assert.match(limited.html, /Confirm your email address before signing in/);
  assert.doesNotMatch(limited.html, /We sent a new link/);
  assert.equal(mails("VERIFY_EMAIL").length, 4);
  // Confirmed on Firebase's own page: the next sign-in finds out.
  firebase.users.get("sam@example.com").emailVerified = true;
  await visitor.signIn("sam@example.com", "old-password");
  assert.equal(await visitor.user(), "sam@example.com");
});

test("a failed confirmation message never spoils registration, and is admitted at sign-in", options, async (t) => {
  const { firebase, browser } = await start(t);
  const logged = [];
  t.mock.method(console, "error", (...args) => logged.push(args.map(String).join(" ")));
  firebase.state.beforeSend = () => { throw new TypeError("offline sam@example.com"); };
  const visitor = browser();
  const registered = await visitor.register("sam@example.com");
  assert.equal(registered.status, 200);
  assert.match(registered.html, /Your account was created, but the message to confirm your email address could not be sent/);
  assert.doesNotMatch(registered.html, /We sent you a link/);
  assert.equal(logged.length, 1);
  assert.doesNotMatch(logged.join("\n"), /sam@|token/);
  const failed = await visitor.signIn("sam@example.com", "old-password");
  assert.equal(failed.status, 503);
  assert.match(failed.html, /Confirm your email address before signing in/);
  assert.match(failed.html, /could not be sent/);
  assert.equal(await visitor.user(), null);
});
