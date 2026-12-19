import { noteError } from "./log.mjs";

// GET /api/health, for uptime monitors. Public, so it says only whether the
// database answers and how old the catalog is; it reads no session and sets no cookie.
const staleAfter = 60 * 60 * 1000;
const timeout = 3000;

function within(promise, ms) {
  let timer;
  const expired = new Promise((resolve, reject) => {
    timer = setTimeout(() => reject(Object.assign(new Error("Timed out"), { code: "health_timeout" })), ms);
  });
  return Promise.race([promise, expired]).finally(() => clearTimeout(timer));
}

export async function health({ request, response, store, catalog, visit }) {
  const reply = (status, data, headers = {}) => {
    response.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers });
    response.end(request.method === "HEAD" ? undefined : JSON.stringify(data));
    return true;
  };
  if (!["GET", "HEAD"].includes(request.method)) return reply(405, { error: "method_not_allowed" }, { Allow: "GET, HEAD" });
  if (!visit.allowed) return reply(429, { error: "too_many_requests" }, { "Retry-After": visit.retryAfter });
  let database;
  try {
    database = { status: "ok", storage: await within(store.ping(), timeout) };
  } catch (error) {
    noteError(error);
    database = { status: "unavailable" };
  }
  const { updatedAt = null, age = null, products = catalog.read().index.size } = catalog.status?.() ?? {};
  const ok = database.status === "ok";
  return reply(ok ? 200 : 503, {
    status: ok ? "ok" : "unavailable",
    database,
    catalog: {
      // The snapshot bundled with the site, until the supplier's catalog arrives.
      source: updatedAt ? "supplier" : "snapshot",
      updatedAt: updatedAt && new Date(updatedAt).toISOString(),
      ageMinutes: updatedAt && Math.floor(age / 60000),
      stale: !updatedAt || age > staleAfter,
      products,
    },
  });
}
