import { createHash, timingSafeEqual } from "node:crypto";
import { existsSync } from "node:fs";
import { loadEnvFile } from "node:process";
import { pathToFileURL } from "node:url";
import { errorFields, log } from "./log.mjs";

const digest = (value) => createHash("sha256").update(String(value)).digest();
// Vercel calls this once a day with "Authorization: Bearer <CRON_SECRET>".
export function maintenance({ store, secret }) {
  return async function handle(request, response) {
    if (URL.parse(request.url, "http://localhost")?.pathname !== "/api/maintenance/cleanup") return false;
    const reply = (status, data) => {
      response.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
      response.end(JSON.stringify(data));
      return true;
    };
    if (!(secret?.length >= 16) || !timingSafeEqual(digest(request.headers.authorization), digest(`Bearer ${secret}`)))
      return reply(401, { error: "unauthorized" });
    if (request.method !== "GET") return reply(405, { error: "method" });
    try {
      const removed = await store.cleanup();
      log("info", "Expired records removed.", { removed });
      return reply(200, { removed });
    } catch (error) {
      log("error", "Cleanup failed.", { error: errorFields(error) });
      return reply(503, { error: "unavailable" });
    }
  };
}

// Other hosts can schedule `npm run db:cleanup`.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (existsSync(".env.local")) loadEnvFile(".env.local");
  const { openStore } = await import("./store.mjs");
  if (!process.env.DATABASE_URL) throw new Error("Set DATABASE_URL to the database to clean up.");
  const store = await openStore();
  try { console.log("Expired records removed.", JSON.stringify(await store.cleanup())); }
  finally { await store.close(); }
}
