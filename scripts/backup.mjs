import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, resolve, sep } from "node:path";
import { loadEnvFile } from "node:process";
import { pathToFileURL } from "node:url";
import { gunzipSync, gzipSync } from "node:zlib";
import pg from "pg";
import { connectionOptions } from "./database.mjs";

// Encrypted backups of everything shoppers would miss, without PostgreSQL tools.
// Sessions and guest carts are left out on purpose: they last eight hours, and
// restoring them would sign people back in after they signed out.
const tables = { identities: "", carts: "WHERE identity_id IS NOT NULL", ...Object.fromEntries(
  ["cart_items", "saved_items", "demo_orders"].map((table) => [table, "WHERE cart_id IN (SELECT id FROM carts WHERE identity_id IS NOT NULL)"])),
reviews: "", review_votes: "", review_reports: "", moderation_decisions: "" };
// The migration that added each later table. A backup holds the tables of the
// schema it was taken from, so the release that adds a table can still back up
// the database before migrating it.
const since = { review_reports: 3, moderation_decisions: 3 };
const tablesAt = (version) => Object.keys(tables).filter((table) => (since[table] ?? 1) <= version);
const magic = Buffer.from("MAVORA1\n");
const keyFrom = (secret) => {
  if (!(secret?.length >= 32)) throw new Error("Set BACKUP_SECRET to a private secret of at least 32 characters, and keep it apart from the backups.");
  return createHash("sha256").update(`mavora-backup:${secret}`).digest();
};
async function connect(url) {
  const client = new pg.Client(connectionOptions(url));
  await client.connect();
  return client;
}
const versionOf = async (client) => (await client.query("SELECT max(version) AS version FROM schema_migrations")).rows[0].version;

export async function backup({ url, file, secret }) {
  const key = keyFrom(secret);
  const canonical = (path) => process.platform === "win32" ? resolve(path).toLowerCase() : resolve(path);
  for (const root of ["public", "src", "dist", ".vercel"])
    if (canonical(file).startsWith(canonical(root) + sep)) throw new Error("Keep backups outside public, src, dist and .vercel.");
  const client = await connect(url);
  try {
    // One snapshot of every table, without blocking shoppers.
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const data = { schemaVersion: await versionOf(client), createdAt: new Date().toISOString(), tables: {} };
    for (const table of tablesAt(data.schemaVersion))
      data.tables[table] = (await client.query(`SELECT row_to_json(t) AS row FROM (SELECT * FROM ${table} ${tables[table]}) t`)).rows.map(({ row }) => row);
    await client.query("COMMIT");
    const iv = randomBytes(12), cipher = createCipheriv("aes-256-gcm", key, iv);
    const body = Buffer.concat([cipher.update(gzipSync(JSON.stringify(data))), cipher.final()]);
    await mkdir(dirname(resolve(file)), { recursive: true });
    await writeFile(`${file}.tmp`, Buffer.concat([magic, iv, cipher.getAuthTag(), body]), { mode: 0o600 });
    await rename(`${file}.tmp`, file);
    return Object.fromEntries(Object.entries(data.tables).map(([table, rows]) => [table, rows.length]));
  } finally {
    await client.end();
  }
}

// Restore into a migrated database that holds no shoppers yet, all or nothing.
export async function restore({ url, file, secret }) {
  const key = keyFrom(secret);
  let data;
  try {
    const bytes = await readFile(file), start = magic.length;
    if (!bytes.subarray(0, start).equals(magic)) throw new Error();
    const decipher = createDecipheriv("aes-256-gcm", key, bytes.subarray(start, start + 12));
    decipher.setAuthTag(bytes.subarray(start + 12, start + 28));
    data = JSON.parse(gunzipSync(Buffer.concat([decipher.update(bytes.subarray(start + 28)), decipher.final()])));
  } catch {
    throw new Error("The backup could not be read. It is damaged, or BACKUP_SECRET is different.");
  }
  const client = await connect(url);
  try {
    await client.query("BEGIN");
    const version = await versionOf(client);
    if (version !== data.schemaVersion)
      throw new Error(`The backup has schema version ${data.schemaVersion} but the database has ${version}. Restore with the matching release, then migrate.`);
    await client.query("LOCK TABLE identities IN EXCLUSIVE MODE");
    if ((await client.query("SELECT 1 FROM identities LIMIT 1")).rowCount) throw new Error("The database is not empty. Restore into a new database.");
    const counts = {};
    for (const table of tablesAt(data.schemaVersion))
      counts[table] = (await client.query(`INSERT INTO ${table} SELECT * FROM json_populate_recordset(NULL::${table}, $1)`, [JSON.stringify(data.tables[table])])).rowCount;
    await client.query("COMMIT");
    return counts;
  } finally {
    await client.end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (existsSync(".env.local")) loadEnvFile(".env.local");
  const [, , command, path] = process.argv;
  const { DATABASE_URL_UNPOOLED, DATABASE_URL, RESTORE_DATABASE_URL, BACKUP_SECRET: secret } = process.env;
  try {
    if (command === "restore") {
      // A separate variable, so a restore never aims at the live database by accident.
      if (!RESTORE_DATABASE_URL || !path) throw new Error("Set RESTORE_DATABASE_URL to the new database, then run npm run db:restore -- <file>.");
      console.log("Restored.", JSON.stringify(await restore({ url: RESTORE_DATABASE_URL, file: path, secret })));
    } else {
      const file = path || `.commerce/backups/mavora-${new Date().toISOString().replace(/[:.]/g, "-")}.backup`;
      console.log(`Saved ${file}.`, JSON.stringify(await backup({ url: DATABASE_URL_UNPOOLED || DATABASE_URL, file, secret })));
    }
  } catch (error) {
    console.error(`${command === "restore" ? "Restore" : "Backup"} failed. ${error.message}`);
    process.exitCode = 1;
  }
}
