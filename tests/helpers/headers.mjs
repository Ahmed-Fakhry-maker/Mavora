import assert from "node:assert/strict";

// Every response from every host must pass this.
export function assertSecured(response, label) {
  const policy = response.headers.get("content-security-policy") || "";
  for (const part of ["default-src 'self'", "script-src 'self'", "style-src 'self'", "object-src 'none'", "base-uri 'self'", "frame-ancestors 'none'", "form-action 'self' https://accounts.google.com"])
    assert.ok(policy.split("; ").includes(part), `${label}: ${part}`);
  assert.doesNotMatch(policy, /unsafe|\*/, label);
  assert.equal(response.headers.get("x-content-type-options"), "nosniff", label);
  assert.equal(response.headers.get("referrer-policy"), "same-origin", label);
}
