import { existsSync } from "node:fs";
import { loadEnvFile } from "node:process";
import { pathToFileURL } from "node:url";
import pg from "pg";
import { connectionOptions } from "./database.mjs";
import { saveShopping } from "./postgres-store.mjs";
import { readSessionFile } from "./session.mjs";
import { emptyShopping } from "./shoppers.mjs";

// Copy Firebase profiles, shopping, reviews, votes, reports and decisions from an encrypted store file
// into a migrated database. Sessions last eight hours and are not copied, so
// shoppers sign in once more. Without `apply` this is a trial run that saves nothing.
export async function importFile({ file, secret, url, apply = false }) {
  let records;
  try { records = await readSessionFile(file, secret); }
  catch { throw new Error("The store file could not be read. Check COMMERCE_SESSION_FILE and COMMERCE_SESSION_SECRET."); }
  records = records.filter(([, value]) => value.expires > Date.now());
  const counts = { profiles: 0, reviews: 0, votes: 0, alreadyPresent: 0, legacyProfiles: 0, unmatchedReviews: 0 };
  const client = new pg.Client(connectionOptions(url));
  await client.connect();
  const query = async (sql, values) => (await client.query(sql, values)).rows;
  try {
    await query("BEGIN");
    const people = new Map(); // The old author ID, and the new one.
    for (const [key, profile] of records) {
      if (!key.startsWith("shopper:")) continue;
      if (profile.provider !== "firebase") { counts.legacyProfiles++; continue; }
      const account = [profile.projectId, profile.uid];
      const [created] = await query(`INSERT INTO identities (project_id, uid, name, email, expires_at) VALUES ($1, $2, $3, $4, $5)
        ON CONFLICT (project_id, uid) DO NOTHING RETURNING id`, [...account, profile.name, profile.email, new Date(profile.expires)]);
      const { id } = created || (await query("SELECT id FROM identities WHERE project_id = $1 AND uid = $2", account))[0];
      people.set(profile.version, id);
      // The database copy is newer than the file, so leave it alone.
      if (!created) { counts.alreadyPresent++; continue; }
      await saveShopping(query, { identityId: id }, emptyShopping(), { ...emptyShopping(), ...profile.shopping });
      counts.profiles++;
    }
    for (const [key, record] of records) {
      if (!key.startsWith("reviews:")) continue;
      // Decisions come along, so a hidden review stays hidden here too.
      for (const d of record.decisions || [])
        if (people.has(d.author))
          await query(`INSERT INTO moderation_decisions (id, review_id, product_id, author_id, moderator_id, action, reason, created_at, expires_at)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $8::timestamptz + interval '1 year') ON CONFLICT DO NOTHING`,
          [d.id, d.reviewId, key.slice("reviews:".length), people.get(d.author), people.get(d.by) || null, d.action, d.reason, d.at]);
      // Oldest first, so equal times keep their order.
      for (const review of record.items.toReversed()) {
        const author = people.get(review.author);
        if (!author) { counts.unmatchedReviews++; continue; }
        const [saved] = await query(`INSERT INTO reviews (id, product_id, identity_id, author_name, rating, body, created_at, updated_at, expires_at, hidden_at, hidden_reason)
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) ON CONFLICT DO NOTHING RETURNING id`,
        [review.id, key.slice("reviews:".length), author, review.name, review.rating, review.text, review.createdAt, review.updatedAt || null, new Date(record.expires), review.hidden?.at || null, review.hidden?.reason || null]);
        if (!saved) continue;
        counts.reviews++;
        for (const voter of review.helpful.map((id) => people.get(id)).filter(Boolean))
          counts.votes += (await query("INSERT INTO review_votes (review_id, identity_id) VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING 1", [saved.id, voter])).length;
        for (const { by, reason, at, resolved } of review.reports || [])
          if (people.has(by))
            await query("INSERT INTO review_reports (review_id, identity_id, reason, created_at, resolved_at) VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING", [saved.id, people.get(by), reason, at, resolved || null]);
      }
    }
    await query(apply ? "COMMIT" : "ROLLBACK");
    return counts;
  } finally {
    await client.end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (existsSync(".env.local")) loadEnvFile(".env.local");
  const { COMMERCE_SESSION_FILE: file, COMMERCE_SESSION_SECRET: secret, DATABASE_URL_UNPOOLED, DATABASE_URL } = process.env;
  const apply = process.argv.includes("--apply");
  try {
    const counts = await importFile({ file, secret, url: DATABASE_URL_UNPOOLED || DATABASE_URL, apply });
    console.log(apply ? "Imported." : "Trial run: nothing was saved. Add -- --apply to import.", JSON.stringify(counts));
  } catch (error) {
    console.error(`Import failed; nothing was saved. ${error.message}`);
    process.exitCode = 1;
  }
}
