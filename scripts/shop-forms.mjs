import { CommerceError } from "./commerce-models.mjs";

// Form handling shared by the running shop and the Route integration: the
// fields each action accepts, safe return addresses and reading a request body.
export const actionFields = {
  "sign-in": ["email", "password", "next"],
  register: ["name", "email", "password", "rePassword", "phone", "next"],
  logout: [],
  "forgot-password": ["email"],
  "verify-reset": ["resetCode"],
  "reset-password": ["newPassword", "rePassword"],
  profile: ["name", "email", "phone"],
  "change-password": ["currentPassword", "password", "rePassword"],
  "wishlist-add": ["productId"],
  "wishlist-remove": ["productId"],
  "address-add": ["name", "details", "phone", "city"],
  "address-remove": ["addressId"],
  "demo-checkout": ["cartVersion"],
  "cart-add": ["productId","size"],
  "cart-quantity": ["productId", "count","size"],
  "cart-remove": ["productId","size"],
  "cart-clear": [],
  "cart-restore": ["undoToken"],
  "compare-add": ["productId"],
  "compare-remove": ["productId"],
  "recent-clear": [],
  "shopper-register": ["email", "username", "name", "password", "rePassword", "next"],
  "shopper-login": ["email", "username", "password", "next"],
  "shopper-google": ["next"],
  "shopper-logout": [],
  "shopper-logout-all": [],
  "shopper-delete": ["password"],
  "shopper-delete-google": [],
  "email-verify": ["oobCode"],
  "password-forgot": ["email"],
  "password-reset": ["oobCode", "password", "rePassword"],
  "shopper-review": ["productId", "rating", "review"],
  "shopper-review-delete": ["productId"],
  "shopper-review-helpful": ["productId", "reviewId"],
  "shopper-review-report": ["productId", "reviewId", "reason"],
  "moderate-hide": ["productId", "reviewId", "seen", "reason"],
  "moderate-keep": ["productId", "reviewId", "seen"],
  "moderate-restore": ["productId", "reviewId", "seen"],
  "cart-coupon": ["couponName"],
  checkout: ["cartId", "cartVersion", "details", "phone", "city", "postalCode", "paymentMethod"],
  "order-cash": ["cartId", "cartVersion", "details", "phone", "city", "postalCode"],
  "order-online": ["cartId", "cartVersion", "details", "phone", "city"],
  "review-add": ["productId", "review", "rating"],
  "review-update": ["productId", "reviewId", "review", "rating"],
  "review-delete": ["productId", "reviewId"],
};
// The form to show again, with its message, when one of these is refused.
export const accountForms = {
  "shopper-register": "register", "shopper-login": "sign-in", "shopper-delete": "sign-in",
  "shopper-google": "sign-in", "shopper-delete-google": "sign-in",
  "email-verify": "confirm", "password-forgot": "forgot", "password-reset": "reset",
};
export function safeReturn(value, fallback = "/account/") {
  if (typeof value !== "string") return fallback;
  return /^\/(?:shop\/(?:(?:compare|finder|recent)\/|products\/(?:[a-f\d]{24}|(?:products|amazon|walmart)-\d+)\/)?|account\/(?:addresses\/|orders\/|moderation\/)?|wishlist\/|cart\/|checkout\/(?:return\/)?)?(?:\?[^\s#\\]*)?$/i.test(
    value,
  )
    ? value
    : fallback;
}
export async function readBody(request, action) {
  const type = (request.headers["content-type"] || "").split(";")[0];
  if (!["application/json", "application/x-www-form-urlencoded"].includes(type))
    throw new CommerceError("Use JSON or an HTML form.", 415);
  const chunks = await new Promise((resolveBody, rejectBody) => {
    let length = 0;
    const buffers = [];
    const cleanup = () => {
      request.off("data", onData); request.off("end", onEnd);
      request.off("error", onError); request.off("aborted", onAborted);
    };
    const onData = chunk => {
      length += chunk.length;
      if (length > 16384) {
        cleanup(); request.resume();
        rejectBody(new CommerceError("The submitted form is too large.", 413));
      } else buffers.push(chunk);
    };
    const onEnd = () => { cleanup(); resolveBody(buffers); };
    const onError = () => { cleanup(); rejectBody(new CommerceError("The form could not be read.")); };
    const onAborted = onError;
    request.on("data", onData); request.on("end", onEnd);
    request.on("error", onError); request.on("aborted", onAborted);
  });
  const raw = Buffer.concat(chunks).toString("utf8");
  let body;
  try {
    if (type === "application/json") body = JSON.parse(raw);
    else {
      const params = new URLSearchParams(raw);
      for (const [key] of params)
        if (params.getAll(key).length > 1) throw new Error();
      body = Object.fromEntries(params);
    }
  } catch {
    throw new CommerceError("Malformed request body.");
  }
  if (!body || Array.isArray(body) || typeof body !== "object")
    throw new CommerceError("Invalid form details.");
  const accepted = new Set(["_csrf", "_return", ...actionFields[action]]);
  for (const [key, value] of Object.entries(body))
    if (!accepted.has(key) || !["string", "number"].includes(typeof value))
      throw new CommerceError("Unsupported form field.");
  return body;
}
