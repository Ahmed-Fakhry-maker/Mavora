import { readFile } from "node:fs/promises";
import { createCommerceHandler, commerceConfig } from "./shop.mjs";

// A Vercel Function receives Node requests; it must not open a listening socket.
// Keep one handler (and its demo session store) per warm function instance.
const { VERCEL_ENV, VERCEL_PROJECT_PRODUCTION_URL, VERCEL_URL, VERCEL_BRANCH_URL } = process.env;
// A preview is reachable at its deployment URL and its branch URL.
const hostnames = VERCEL_ENV === "production"
  ? [VERCEL_PROJECT_PRODUCTION_URL]
  : [VERCEL_URL, VERCEL_BRANCH_URL];
const origins = [process.env.APP_ORIGIN, ...hostnames.filter(Boolean).map(host => `https://${host}`)].filter(Boolean);
const config = commerceConfig({
  NODE_ENV: "production",
  COMMERCE_ENABLED: process.env.COMMERCE_ENABLED,
  CATALOG_CURRENCY: process.env.CATALOG_CURRENCY || "USD",
  APP_ORIGIN: origins[0],
  // An explicit production origin stays the only accepted one.
  APP_ALTERNATE_ORIGINS: VERCEL_ENV === "production" ? "" : origins.slice(1).join(","),
});
const handleCommerce = await createCommerceHandler({ config });
const notFound = await readFile(new URL("../dist/404.html", import.meta.url));

export default async function handler(request, response) {
  try {
    if (await handleCommerce(request, response)) return;
  } catch (error) {
    console.error("Unhandled storefront error.", error);
    if (!response.headersSent) response.writeHead(500, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" });
    response.end("The shop could not complete this request. Please try again later.");
    return;
  }
  response.writeHead(404, {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "no-store",
  });
  response.end(request.method === "HEAD" ? undefined : notFound);
}
