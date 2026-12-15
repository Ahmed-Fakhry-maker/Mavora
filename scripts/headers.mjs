// The one definition of the browser protections that every response carries:
// pages, errors, API replies, redirects and static files, on every host.
// HTTPS enforcement (HSTS) belongs to the host; Vercel already sends it.
const policy = (changes = {}) => Object.entries({
  "default-src": "'self'",
  "script-src": "'self'",
  "style-src": "'self'",
  // Supplier photos that have no cached copy. reactbd.mjs accepts the same hosts.
  "img-src": "'self' https://images.pexels.com https://i.ibb.co https://fakestoreapi.com",
  "object-src": "'none'",
  "base-uri": "'self'",
  // Browsers also apply this to where a form's reply leads, such as Google sign-in.
  "form-action": "'self' https://accounts.google.com",
  "frame-ancestors": "'none'",
  ...changes,
}).map((directive) => directive.join(" ")).join("; ");

export const securityHeaders = {
  "Content-Security-Policy": policy(),
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "same-origin",
};
// The legacy Route integration shows its supplier's images and pays through Stripe.
export const legacyHeaders = {
  ...securityHeaders,
  "Content-Security-Policy": policy({ "img-src": "'self' https:", "form-action": "'self' https://checkout.stripe.com" }),
};
export function secure(response, headers = securityHeaders) {
  for (const [name, value] of Object.entries(headers)) response.setHeader(name, value);
}
