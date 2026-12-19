import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import { performance } from "node:perf_hooks";

// One JSON line per event, carrying the ID of the request that caused it, so a
// shopper's reference finds every line about their request in the host's logs.
// Pass only codes, names, statuses and counts. Never bodies, cookies, query
// strings, email addresses, tokens or error messages: messages can repeat what
// a shopper typed or a connection string.
const requests = new AsyncLocalStorage();
// Vercel's own ID, such as fra1::iad1::abcde-1702483823645-ab4a4e8e3d57.
const vercelId = /^[a-z\d]+(::[a-z\d]+)*::[a-z\d-]{1,100}$/i;

export function log(level, event, fields = {}) {
  const line = JSON.stringify({ level, event, requestId: requests.getStore()?.id, ...fields });
  // Looked up on each call, so tests can watch the console.
  console[level === "info" ? "log" : level](line);
}

export const currentRequestId = () => requests.getStore()?.id;

// Where an error happened, without what it says.
export function errorFields(error) {
  const code = ["string", "number"].includes(typeof error?.code) ? String(error.code).slice(0, 40) : undefined;
  const frame = String(error?.stack ?? "").split("\n").slice(1)
    .map((line) => line.match(/[\\/](scripts|src)[\\/]([^\s:()]+\.m?js):(\d+)/))
    .find(Boolean);
  return {
    name: typeof error?.name === "string" ? error.name.slice(0, 40) : typeof error,
    ...(code ? { code } : {}),
    ...(frame ? { at: `${frame[1]}/${frame[2].replaceAll("\\", "/")}:${frame[3]}` } : {}),
  };
}

// Remember the error behind a failed response for the request's log line.
export function noteError(error) {
  const trace = requests.getStore();
  if (trace) trace.error = errorFields(error);
}

// Run one request with its ID. A nested call, such as the shop inside the Vercel
// handler, joins the request that is already running.
export function traced(request, response, proxy, work) {
  const outer = requests.getStore();
  if (outer) return work(outer);
  const given = request.headers["x-vercel-id"];
  const trace = {
    id: proxy === "vercel" && typeof given === "string" && vercelId.test(given) ? given : randomUUID(),
    started: performance.now(),
  };
  response.setHeader("X-Request-Id", trace.id);
  // Successful and refused requests are in the host's request log already.
  response.once("finish", () => {
    if (response.statusCode < 500) return;
    const path = URL.parse(request.url, "http://localhost")?.pathname.slice(0, 200) ?? "(malformed)";
    const line = JSON.stringify({
      level: response.statusCode === 500 ? "error" : "warn", event: "Request failed.", requestId: trace.id,
      method: request.method, path, status: response.statusCode,
      ms: Math.round(performance.now() - trace.started), ...(trace.error ? { error: trace.error } : {}),
    });
    console[response.statusCode === 500 ? "error" : "warn"](line);
  });
  return requests.run(trace, () => work(trace));
}
