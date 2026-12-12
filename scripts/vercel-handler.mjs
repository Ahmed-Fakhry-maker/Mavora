import { readFile } from "node:fs/promises";
import { createCommerceHandler, commerceConfig } from "./shop.mjs";

// A Vercel Function receives Node requests; it must not open a listening socket.
// Keep one handler (and its demo session store) per warm function instance.
const hostname = process.env.VERCEL_ENV === "production"
  ? process.env.VERCEL_PROJECT_PRODUCTION_URL
  : process.env.VERCEL_URL;
const config = commerceConfig({
  NODE_ENV: "production",
  COMMERCE_ENABLED: process.env.COMMERCE_ENABLED,
  CATALOG_CURRENCY: process.env.CATALOG_CURRENCY || "USD",
  APP_ORIGIN: process.env.APP_ORIGIN || (hostname ? `https://${hostname}` : undefined),
});
const handleCommerce = await createCommerceHandler({ config });
const notFound = await readFile(new URL("../dist/404.html", import.meta.url));

export default async function handler(request, response) {
  if (await handleCommerce(request, response)) return;
  response.writeHead(404, {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "no-store",
  });
  response.end(request.method === "HEAD" ? undefined : notFound);
}
