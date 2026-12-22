import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import pg from "pg";
import { createSessionStore } from "../../scripts/session.mjs";
import { createMemoryStore } from "../../scripts/memory-store.mjs";
import { createDatabase } from "./postgres.mjs";

// The same tests run against both stores. `npm run test:postgres` sets
// TEST_DATABASE_URL; without it, tests use memory.
export const backend = process.env.TEST_DATABASE_URL ? "postgres" : "memory";
const tables = ["identities", "sessions", "carts", "cart_items", "saved_items", "reviews", "review_votes", "review_reports", "moderation_decisions", "demo_orders", "rate_limits"];

async function memory(options) {
  const { auth = null, file, secret, ttl, max, limits } = options;
  const sessions = await createSessionStore({ file, secret, ttl, max, limits });
  const store = createMemoryStore({ sessions, auth });
  return {
    store,
    dump: async () => JSON.stringify(sessions.dump()),
    // Pretend every account was last confirmed this much earlier.
    async ageChecks(ms) {
      for (const [, value] of sessions.dump()) if (value.check) Object.assign(value.check, { at: value.check.at - ms, claimedUntil: 0 });
    },
    async expireProfile(sid) { (await sessions.get((await sessions.get(sid)).shopperKey)).expires = 1; },
  };
}
// A file-backed store whose writes can be made to fail.
async function failingMemory(options) {
  const directory = await mkdtemp(join(tmpdir(), "mavora-safety-"));
  const file = join(directory, "store.json");
  const result = await memory({ ...options, file, secret: "s".repeat(40) });
  return {
    ...result,
    failSaves: () => mkdir(file + ".tmp"),
    recover: () => rm(file + ".tmp", { recursive: true }),
    close: () => rm(directory, { recursive: true, force: true }),
  };
}
async function postgres({ auth = null, ttl, max, limits = {} }) {
  const { createPostgresStore } = await import("../../scripts/postgres-store.mjs");
  const { migrate } = await import("../../scripts/migrate.mjs");
  const database = await createDatabase(process.env.TEST_DATABASE_URL);
  await migrate(database.url);
  const pool = new pg.Pool({ connectionString: database.url, max: 2 });
  pool.on("error", () => {});
  const options = { url: database.url, auth, ttl, limits: { ...(max ? { guests: max, members: max } : {}), ...limits } };
  const stores = [];
  const open = (changes = {}) => {
    const store = createPostgresStore({ ...options, ...changes });
    stores.push(store);
    return store;
  };
  return {
    store: open(), open, pool, url: database.url,
    async dump() {
      const rows = {};
      for (const table of tables) rows[table] = (await pool.query(`SELECT row_to_json(t) AS row FROM ${table} t`)).rows.map(({ row }) => row);
      return JSON.stringify(rows);
    },
    ageChecks: (ms) => pool.query("UPDATE sessions SET checked_at = checked_at - $1 * interval '1 millisecond', check_claimed_until = NULL", [ms]),
    expireProfile: (sid) => pool.query("UPDATE identities SET expires_at = now() - interval '1 second' WHERE id = (SELECT identity_id FROM sessions WHERE id_hash = sha256(convert_to($1, 'UTF8')))", [sid]),
    // A trigger makes the real database reject the last statement of a save.
    failSaves: () => pool.query(`CREATE FUNCTION refuse() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'simulated failure'; END $$;
      CREATE TRIGGER refuse BEFORE INSERT OR UPDATE ON saved_items FOR EACH STATEMENT EXECUTE FUNCTION refuse();
      CREATE TRIGGER refuse BEFORE INSERT OR UPDATE ON cart_items FOR EACH STATEMENT EXECUTE FUNCTION refuse()`),
    recover: () => pool.query("DROP FUNCTION refuse CASCADE"),
    async close() {
      await Promise.all(stores.map((store) => store.close()));
      await pool.end();
      await database.drop();
    },
  };
}

export async function createTestStore(options = {}) {
  const result = backend === "postgres" ? await postgres(options)
    : options.failing ? await failingMemory(options) : await memory(options);
  return { close: async () => {}, ...result };
}
// Give a test its own store and dispose of it afterwards.
export async function testStore(t, options) {
  const result = await createTestStore(options);
  t.after(result.close);
  return result;
}
// Identity is the submitted email.
export const fakeAuth = (overrides = {}) => ({
  provider: "firebase", projectId: "test", configured: true,
  authenticate: async (action, body) => ({ uid: body.email, projectId: "test", email: body.email, name: body.email.split("@")[0] }),
  ...overrides,
});
