import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import raw from "../../src/data/reactbd.json" with { type: "json" };
import { normalizeCatalog } from "../../scripts/reactbd.mjs";
import { createSessionStore } from "../../scripts/session.mjs";
import { createMemoryStore } from "../../scripts/memory-store.mjs";
import { importFile } from "../../scripts/import-store.mjs";
import { backup, restore } from "../../scripts/backup.mjs";
import { testStore, fakeAuth } from "../helpers/stores.mjs";
import { createDatabase } from "../helpers/postgres.mjs";
import { readMigrations } from "../../scripts/migrate.mjs";
import pg from "pg";

const options = { timeout: 60000 };
const catalog = normalizeCatalog(raw);
const secret = "a-test-secret-of-at-least-32-characters";
async function member(store, email) {
  const { sid } = await store.createGuest();
  return store.signIn(sid, await store.verify("shopper-login", { email, password: "secret1" }));
}
async function directory(t) {
  const path = await mkdtemp(join(tmpdir(), "mavora-data-"));
  t.after(() => rm(path, { recursive: true, force: true }));
  return path;
}
// Two shoppers with carts, an order, reviews and a vote.
async function populate(store) {
  const [me, other] = [await member(store, "me@example.com"), await member(store, "other@example.com")];
  await store.change(me.sid, ({ reactbd }) => {
    reactbd.lines = [{ productId: "products-1", size: "M", count: 2 }];
    reactbd.saved = ["products-2", "products-1"];
    reactbd.orders = [{ id: "0b6f3c1e-5d4e-4c39-8a43-0d7c3a1f0a11", createdAt: "2026-12-14T10:00:00.123Z", currency: "USD", total: 12.35, items: [{ productId: "products-1", title: "é", price: 12.35, count: 1 }] }];
  });
  for (const { sid } of [me, other])
    await store.review(sid, "shopper-review", { productId: "products-1", rating: 4, review: "A useful demo review." }, catalog);
  const mine = (await store.reviews("products-1")).find((r) => r.name === "me");
  await store.review(other.sid, "shopper-review-helpful", { productId: "products-1", reviewId: mine.id }, catalog);
  // One review waits for a decision, and another was hidden.
  await store.review(me.sid, "shopper-review-report", { productId: "products-1", reviewId: (await store.reviews("products-1")).find((r) => r.name === "other").id, reason: "other" }, catalog);
  await store.review(other.sid, "shopper-review", { productId: "products-2", rating: 1, review: "A review to be hidden." }, catalog);
  const [{ id: reviewId, createdAt: seen }] = await store.reviews("products-2");
  await store.moderate(me.sid, "hide", { productId: "products-2", reviewId, seen, reason: "spam" }, () => true);
  return { me, other };
}
async function verify(store, shopping) {
  const { session } = await member(store, "me@example.com");
  assert.deepEqual(session.reactbd, shopping);
  const reviews = await store.reviews("products-1");
  assert.deepEqual(reviews.map((r) => [r.name, r.helpful.length]).sort(), [["me", 1], ["other", 0]]);
  assert.equal(reviews.find((r) => r.name === "me").author, session.reviewerId);
  // Hidden reviews, open reports and past decisions come along too.
  assert.deepEqual(await store.reviews("products-2"), []);
  const queue = await store.reviewQueue();
  assert.deepEqual(queue.reported.map((r) => [r.name, r.reports]), [["other", { other: 1 }]]);
  assert.deepEqual(queue.hidden.map((r) => [r.name, r.hidden.reason]), [["other", "spam"]]);
  assert.deepEqual(queue.decisions.map((d) => [d.action, d.moderator]), [["hide", "me"]]);
  const other = await member(store, "other@example.com");
  await store.review(other.sid, "shopper-review-delete", { productId: "products-2" }, catalog);
  await store.review(other.sid, "shopper-review", { productId: "products-2", rating: 1, review: "Written once more." }, catalog);
  assert.deepEqual(await store.reviews("products-2"), []);
}

test("the encrypted file store imports once, with reviews, votes and orders", options, async (t) => {
  const auth = fakeAuth();
  const file = join(await directory(t), "store.json");
  const sessions = await createSessionStore({ file, secret });
  const old = createMemoryStore({ sessions, auth });
  const { me } = await populate(old);
  const shopping = (await old.open(me.sid)).reactbd;
  // A profile from before Firebase cannot sign in, so it is counted and skipped.
  await sessions.set("shopper:legacy", { username: "legacy", name: "Legacy", version: "x", shopping, expires: Date.now() + 1e9 });
  const { store, url, pool } = await testStore(t, { auth });
  const expected = { profiles: 2, reviews: 3, votes: 1, alreadyPresent: 0, legacyProfiles: 1, unmatchedReviews: 0 };
  assert.deepEqual(await importFile({ file, secret, url }), expected);
  assert.equal((await pool.query("SELECT count(*)::integer AS n FROM identities")).rows[0].n, 0, "a trial run saves nothing");
  assert.deepEqual(await importFile({ file, secret, url, apply: true }), expected);
  await verify(store, shopping);
  // Running it again never overwrites newer shopping.
  const { sid } = await member(store, "me@example.com");
  await store.change(sid, ({ reactbd }) => { reactbd.lines = []; });
  assert.deepEqual(await importFile({ file, secret, url, apply: true }), { ...expected, profiles: 0, reviews: 0, votes: 0, alreadyPresent: 2 });
  assert.deepEqual((await store.open(sid)).reactbd.lines, []);
  await assert.rejects(importFile({ file, secret: secret + "x", url }), /could not be read/);
});

test("a backup restores every shopper into an empty database without reviving sessions", options, async (t) => {
  const auth = fakeAuth();
  const source = await testStore(t, { auth });
  const { me } = await populate(source.store);
  const shopping = (await source.store.open(me.sid)).reactbd;
  const guest = await source.store.createGuest();
  await source.store.change(guest.sid, ({ reactbd }) => { reactbd.saved = ["products-3"]; });
  const file = join(await directory(t), "shop.backup");
  const counts = await backup({ url: source.url, file, secret });
  assert.deepEqual([counts.identities, counts.reviews, counts.review_votes, counts.demo_orders, counts.carts], [2, 3, 1, 1, 2]);
  assert.deepEqual([counts.review_reports, counts.moderation_decisions], [1, 1]);
  assert.doesNotMatch(await readFile(file, "latin1"), /example\.com|useful/);

  const target = await testStore(t, { auth });
  const damaged = file + ".damaged";
  const bytes = await readFile(file);
  bytes[bytes.length - 1] ^= 1;
  await writeFile(damaged, bytes);
  await assert.rejects(restore({ url: target.url, file: damaged, secret }), /could not be read/);
  await assert.rejects(restore({ url: target.url, file, secret: "wrong".repeat(10) }), /could not be read/);
  assert.deepEqual(await restore({ url: target.url, file, secret }), counts);
  assert.equal(await target.store.open(me.sid), null);
  assert.equal(await target.store.open(guest.sid), null);
  await verify(target.store, shopping);
  await assert.rejects(restore({ url: target.url, file, secret }), /not empty/);
  await assert.rejects(backup({ url: source.url, file: "public/shop.backup", secret }), /outside/);
  await assert.rejects(backup({ url: source.url, file: file + "2", secret: "short" }), /BACKUP_SECRET/);
});

// The release that adds a table must still back up the database before migrating it.
test("a backup taken before a migration holds that schema's tables and restores at that schema", options, async (t) => {
  const older = async () => {
    const database = await createDatabase(process.env.TEST_DATABASE_URL);
    t.after(database.drop);
    const client = new pg.Client({ connectionString: database.url });
    await client.connect();
    try {
      await client.query("CREATE TABLE schema_migrations (version integer PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())");
      for (const migration of (await readMigrations()).filter((m) => m.version <= 2)) {
        await client.query(migration.sql);
        await client.query("INSERT INTO schema_migrations (version, checksum) VALUES ($1, $2)", [migration.version, migration.checksum]);
      }
    } finally {
      await client.end();
    }
    return database.url;
  };
  const file = join(await directory(t), "before-003.backup");
  const counts = await backup({ url: await older(), file, secret });
  assert.equal(counts.identities, 0);
  assert.equal("review_reports" in counts || "moderation_decisions" in counts, false);
  assert.deepEqual(await restore({ url: await older(), file, secret }), counts);
});
