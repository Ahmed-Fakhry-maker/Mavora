import { isIPv4, isIPv6 } from "node:net";
import { CommerceError } from "./commerce-models.mjs";

// Requests allowed per window. Attempts and changes are counted in the store, so
// every server shares them. Reads are counted per server: sharing those would add
// a database write to every page view.
export const rules = {
  signInAddress: { limit: 20, seconds: 900 },
  signInAccount: { limit: 30, seconds: 900 },
  // Starting and finishing both count, so this allows 20 sign-ins.
  googleAddress: { limit: 40, seconds: 900 },
  registerAddress: { limit: 10, seconds: 3600 },
  // Every message also spends the shop's daily email allowance.
  emailAddress: { limit: 10, seconds: 3600 },
  resetAccount: { limit: 3, seconds: 3600 },
  verifyAccount: { limit: 3, seconds: 3600 },
  resetAddress: { limit: 20, seconds: 900 },
  change: { limit: 60, seconds: 60 },
  request: { limit: 300, seconds: 60 },
  legacyChange: { limit: 40, seconds: 60 },
};

// Hosts whose proxy replaces this header, so a visitor cannot choose its value.
// Anywhere else it could be forged, and only the connection itself is trusted.
const proxies = { vercel: "x-forwarded-for" };

export function clientAddress(request, proxy) {
  const forwarded = Object.hasOwn(proxies, proxy ?? "") ? request.headers[proxies[proxy]] : undefined;
  return normalize(forwarded?.split(",")[0].trim()) ?? normalize(request.socket.remoteAddress) ?? "unknown";
}
function normalize(address = "") {
  address = address.replace(/^::ffff:(?=\d+\.)/i, "");
  if (isIPv4(address)) return address;
  if (!isIPv6(address)) return null;
  // One household or server usually holds a whole /64, so count it as one client.
  const [head, tail] = address.split("%")[0].split("::");
  const groups = head ? head.split(":") : [];
  const last = tail ? tail.split(":") : [];
  if (tail !== undefined) while (groups.length + last.length < 8) groups.push("0");
  return [...groups, ...last].slice(0, 4).map((group) => parseInt(group, 16).toString(16)).join(":") + "::/64";
}

// Counts in this process. When full it forgets the oldest clients.
export function createLocalLimiter({ max = 10000, clock = Date.now } = {}) {
  const entries = new Map();
  return (key, { limit, seconds }) => {
    const now = clock();
    let entry = entries.get(key);
    if (!entry || entry.expires <= now) {
      entries.delete(key);
      if (entries.size >= max) entries.delete(entries.keys().next().value);
      entry = { count: 0, expires: now + seconds * 1000 };
      entries.set(key, entry);
    }
    return { allowed: ++entry.count <= limit, retryAfter: Math.max(1, Math.ceil((entry.expires - now) / 1000)) };
  };
}

export function tooMany(retryAfter) {
  const wait = retryAfter > 90 ? `${Math.ceil(retryAfter / 60)} minutes` : "a minute";
  const error = new CommerceError(`Too many attempts. Wait ${wait} before trying again.`, 429, "rate_limited");
  return Object.assign(error, { retryAfter });
}
export function assertAllowed({ allowed, retryAfter }) {
  if (!allowed) throw tooMany(retryAfter);
}

// `checks` pairs a rule name with what it counts, such as an address or account.
export async function spend(store, checks) {
  for (const [rule, subject] of checks) assertAllowed(await store.consume(`${rule}:${subject}`, rules[rule]));
}
