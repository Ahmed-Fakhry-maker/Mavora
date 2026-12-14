import pg from "pg";
import { connectionOptions } from "./database.mjs";
import { schemaVersion } from "./postgres-store.mjs";

// Run during the Vercel build. A failed build leaves the current site live, so a
// missing or outdated database can never replace a working deployment.
export async function checkDeployment(env = process.env) {
  if (!env.VERCEL_ENV) return;
  if (env.COMMERCE_SESSION_FILE)
    throw new Error("COMMERCE_SESSION_FILE cannot be used on Vercel: its files are not shared or kept. Remove it and set DATABASE_URL.");
  if (!env.DATABASE_URL) {
    if (env.VERCEL_ENV === "production")
      throw new Error("DATABASE_URL is not set for production. Connect a PostgreSQL database, run npm run db:migrate, then redeploy.");
    console.warn("DATABASE_URL is not set for this preview: carts and accounts will be unavailable.");
    return;
  }
  if (env.VERCEL_ENV === "production" && !(env.CRON_SECRET?.length >= 16))
    console.warn("CRON_SECRET is not set (16 characters or more), so the daily cleanup will not run.");
  const client = new pg.Client({ ...connectionOptions(env.DATABASE_URL), connectionTimeoutMillis: 15000, query_timeout: 15000 });
  client.on("error", () => {});
  let version;
  try {
    await client.connect();
    version = (await client.query("SELECT max(version) AS version FROM schema_migrations")).rows[0].version;
  } catch (error) {
    if (error.code !== "42P01")
      // Codes only: driver messages can include connection details.
      throw new Error(`The database could not be checked (${error.code || "connection failed"}). Check DATABASE_URL and try again.`);
  } finally {
    await client.end().catch(() => {});
  }
  if (!(version >= schemaVersion))
    throw new Error(`The database is at schema version ${version ?? 0}, but this release needs ${schemaVersion}. Run npm run db:migrate, then redeploy.`);
}
