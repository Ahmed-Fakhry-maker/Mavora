import { readFile } from "node:fs/promises";
import { attachDatabasePool, waitUntil } from "@vercel/functions";
import { createCommerceHandler, commerceConfig } from "./shop.mjs";
import { createFirebaseAuth } from "./firebase-auth.mjs";
import { secure } from "./headers.mjs";
import { maintenance } from "./maintenance.mjs";
import { openStore } from "./store.mjs";
import { noteError, traced } from "./log.mjs";

// A Vercel Function receives Node requests; it must not open a listening socket.
// Instances share nothing but the database, so there is no memory fallback here.
const { VERCEL_ENV, VERCEL_PROJECT_PRODUCTION_URL, VERCEL_URL, VERCEL_BRANCH_URL } = process.env;
// A preview is reachable at its deployment URL and its branch URL.
const hostnames = VERCEL_ENV === "production"
  ? [VERCEL_PROJECT_PRODUCTION_URL]
  : [VERCEL_URL, VERCEL_BRANCH_URL];
const origins = [process.env.APP_ORIGIN, ...hostnames.filter(Boolean).map(host => `https://${host}`)].filter(Boolean);
const config = { ...commerceConfig({
  NODE_ENV: "production",
  COMMERCE_ENABLED: process.env.COMMERCE_ENABLED,
  CATALOG_CURRENCY: process.env.CATALOG_CURRENCY || "USD",
  APP_ORIGIN: origins[0],
  REVIEW_MODERATORS: process.env.REVIEW_MODERATORS,
  // An explicit production origin stays the only accepted one.
  APP_ALTERNATE_ORIGINS: VERCEL_ENV === "production" ? "" : origins.slice(1).join(","),
}), proxy: "vercel" };
const firebaseAuth = createFirebaseAuth();
// Close idle connections before an instance is suspended.
const store = await openStore({ auth: firebaseAuth, shared: true, onPool: attachDatabasePool });
const handleCommerce = await createCommerceHandler({ config, store, firebaseAuth, background: waitUntil });
const handleMaintenance = maintenance({ store, secret: process.env.CRON_SECRET });
const notFound = await readFile(new URL("../dist/404.html", import.meta.url));

// Every request, the scheduled cleanup and missing pages included, gets Vercel's request ID.
export default function handler(request, response) {
  return traced(request, response, "vercel", (trace) => respond(request, response, trace));
}
async function respond(request, response, trace) {
  secure(response);
  try {
    if (await handleMaintenance(request, response)) return;
    if (await handleCommerce(request, response)) return;
  } catch (error) {
    // The error's message stays out of the logs: it can repeat what was submitted.
    noteError(error);
    if (!response.headersSent) response.writeHead(500, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" });
    response.end(`The shop could not complete this request. Please try again later. Reference: ${trace.id}`);
    return;
  }
  response.writeHead(404, {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "no-store",
  });
  response.end(request.method === "HEAD" ? undefined : notFound);
}
