import { e, field, form, hidden, shell } from "./commerce-ui.mjs";

// Pages reached from email links, and the form that asks for one.
export function emailPage(options) {
  const { session, values = {} } = options;
  const view = {
    forgot: () => ["Reset your password", "Enter your email address and we’ll send you a link to choose a new password.", options.sent
      ? '<p class="shop-notice" role="status">If an account uses that address, a message with a reset link is on its way. It can take a few minutes. Check your spam folder before asking again.</p>'
      : form("password-forgot", session.csrf, field("email", "Email address", { type: "email", autocomplete: "username", value: values.email, maxLength: 254 }), "Send reset link", { className: "auth-form" })],
    reset: () => ["Choose a new password", "This signs out every browser that uses your account.",
      form("password-reset", session.csrf, hidden("oobCode", values.oobCode) +
        field("password", "New password (at least 6 characters)", { type: "password", autocomplete: "new-password", minLength: 6 }) +
        field("rePassword", "Confirm new password", { type: "password", autocomplete: "new-password", minLength: 6 }) +
        '<button type="button" class="auth-password-toggle" data-toggle-password aria-pressed="false" hidden>Show passwords</button>',
      "Change password", { className: "auth-form" })],
    confirm: () => ["Confirm your email address", "Then you can sign in to your Mavora account.",
      form("email-verify", session.csrf, hidden("oobCode", values.oobCode), "Confirm email address", { className: "auth-form" })],
    link: () => ["This link can’t be used", "It may have expired, been used already or been copied incompletely.", options.confirming
      ? '<p>If you already confirmed your address, there is nothing left to do. Otherwise sign in, and we’ll send you a new link.</p><a class="button" href="/account/sign-in/">Sign in</a>'
      : '<a class="button" href="/account/forgot-password/">Request a new reset link</a>'],
  }[options.authView];
  const [title, intro, body] = view();
  return { title, content: shell(title, intro, `<div class="shop-account-panel">${body}<div class="shop-account-links"><a href="/account/sign-in/">Back to sign in</a><a href="/shop/">Continue shopping</a></div></div>`, {
    ...options, accountNavigation: false, serviceNotice: false, pageType: "auth-page",
  }) };
}

export function authPage(options) {
  const { session, values = {}, next = "/account/" } = options;
  const register = options.authView === "register";
  const title = register ? "Create your account" : "Welcome back";
  const destination = next === "/account/" ? "" : `?next=${encodeURIComponent(next)}`;
  const content = hidden("next", next) +
    (register ? field("name", "Display name", { autocomplete: "nickname", value: values.name, maxLength: 60 }) : "") +
    field("email", "Email address", { type: "email", autocomplete: "username", value: values.email, maxLength: 254 }) +
    field("password", register ? "Choose a password (at least 6 characters)" : "Password", {
      type: "password", autocomplete: register ? "new-password" : "current-password", minLength: register ? 6 : 1,
    }) +
    (register ? field("rePassword", "Confirm password", { type: "password", autocomplete: "new-password", minLength: 6 }) : "") +
    `<button type="button" class="auth-password-toggle" data-toggle-password aria-pressed="false" hidden>Show ${register ? "passwords" : "password"}</button>`;
  const google = options.googleEnabled
    ? form("shopper-google", session.csrf, hidden("next", next), "Continue with Google", { className: "auth-form", google: true }) +
      '<p class="auth-divider"><span>or use your email address</span></p>'
    : "";
  const body = `<div class="shop-account-panel">
    ${google}
    ${form(register ? "shopper-register" : "shopper-login", session.csrf, content, register ? "Create account" : "Sign in", { className: "auth-form" })}
    <div class="shop-account-links">${register ? "" : '<a href="/account/forgot-password/">Forgot your password?</a>'}<a href="/account/${register ? "sign-in" : "register"}/${e(destination)}">${register ? "Already have an account? Sign in" : "New to Mavora? Create an account"}</a><a href="/shop/">Continue shopping as a guest</a></div>
    ${register ? '<p class="field-help">We’ll email you a link to confirm your address. You need it to sign in${google ? " with a password" : ""}.</p>' : ""}
    <p class="field-help">Your guest cart and wishlist are kept when you ${register ? "create an account" : "sign in"}.</p>
  </div>`;
  return shell(title, register ? "Save your finds and pick up where you left off." : "Sign in to your Mavora account to keep shopping.", body, {
    ...options, accountNavigation: false, serviceNotice: false, pageType: "auth-page",
    notice: options.notice || (options.authConfigured === false ? "Sign-in is temporarily unavailable. You can continue shopping as a guest." : ""),
  });
}
