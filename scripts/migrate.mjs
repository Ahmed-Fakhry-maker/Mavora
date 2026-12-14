import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { loadEnvFile } from "node:process";
import { pathToFileURL } from "node:url";
import pg from "pg";
import { connectionOptions } from "./database.mjs";

const directory = new URL("../migrations/", import.meta.url);
export async function readMigrations() {
  const files = (await readdir(directory)).filter((file) => /^\d{3}_.+\.sql$/.test(file)).sort();
  return Promise.all(files.map(async (file) => {
    // Git may change line endings, which must not change the checksum.
    const sql = (await readFile(new URL(file, directory), "utf8")).replace(/\r\n/g, "\n");
    return { version: Number(file.slice(0, 3)), file, sql, checksum: createHash("sha256").update(sql).digest("hex") };
  }));
}

// Apply pending migrations in one transaction: all of them, or none.
// Use a direct connection, not a pooled one.
export async function migrate(url) {
  const migrations = await readMigrations();
  const client = new pg.Client(connectionOptions(url));
  await client.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL lock_timeout = '10s'");
    await client.query("SELECT pg_advisory_xact_lock(724019)");
    await client.query("CREATE TABLE IF NOT EXISTS schema_migrations (version integer PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())");
    const applied = new Map((await client.query("SELECT version, checksum FROM schema_migrations")).rows.map((row) => [row.version, row.checksum]));
    const pending = [];
    for (const migration of migrations) {
      if (applied.has(migration.version)) {
        if (applied.get(migration.version) !== migration.checksum)
          throw new Error(`${migration.file} changed after it was applied. Add a new migration instead.`);
        continue;
      }
      await client.query(migration.sql);
      await client.query("INSERT INTO schema_migrations (version, checksum) VALUES ($1, $2)", [migration.version, migration.checksum]);
      pending.push(migration.file);
    }
    await client.query("COMMIT");
    return pending;
  } finally {
    await client.end(); // Ends an unfinished transaction too.
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (existsSync(".env.local")) loadEnvFile(".env.local");
  try {
    const url = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
    console.log(`Migrating database "${connectionOptions(url).database}" on ${connectionOptions(url).host}.`);
    const pending = await migrate(url);
    console.log(pending.length ? `Applied ${pending.join(", ")}.` : "The database is already up to date.");
  } catch (error) {
    console.error(`Migration failed; nothing was changed. ${error.message}`);
    process.exitCode = 1;
  }
}
