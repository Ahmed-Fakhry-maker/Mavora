import { createHash, randomBytes } from "node:crypto";
import pg from "pg";
import { CommerceError } from "./commerce-models.mjs";
import { connectionOptions, storageUnavailable } from "./database.mjs";
import { log } from "./log.mjs";
import { decisionInput, moderatorOnly, queueLimit, reportRefused } from "./moderation.mjs";
import { openToken, sealToken } from "./session-check.mjs";
import {
  emptyShopping, mergeShopping, profileEnded, profileRequired, profilesFull, reviewInput, reviewMessages,
} from "./shoppers.mjs";

// The storage contract (see memory-store.mjs) over PostgreSQL, safe across any
// number of servers. Every change is one transaction that locks rows in the order
// session, identity, review, re-reads them, and commits everything or nothing.
// Never call Firebase or any other service inside transaction().
export const schemaVersion = 3;
const hash = (value) => createHash("sha256").update(value).digest();
const sessionChanged = () => new CommerceError("Your session changed. Reload this page.", 409, "session_changed");
const uuid = /^[a-f\d]{8}(-[a-f\d]{4}){3}-[a-f\d]{12}$/i;

// Lost connections, full servers, rejected logins and missing tables or databases.
const offline = (error) => error.code
  ? /^(08...|53...|57P0.|28...|3D000|42P01|E[A-Z_]+)$/.test(error.code)
  : /connect|timeout/i.test(error.message);
function translate(error) {
  if (error instanceof CommerceError || error instanceof TypeError) return error;
  if (["55P03", "57014", "40P01", "40001"].includes(error.code))
    return new CommerceError("The shop is busy. Nothing was changed. Try again shortly.", 503, "busy");
  if (error.code === "22021" || error.code === "22P05") return new CommerceError("The form contains unsupported characters.");
  if (offline(error)) {
    // Codes only: messages can include the host, user or submitted values.
    log("error", "Storage is unavailable.", { code: error.code || "connection" });
    return storageUnavailable();
  }
  return error;
}

const loadSQL = `
  SELECT s.expires_at, s.identity_id, i.id AS member_id, i.name, i.email, i.email_verified, c.undo,
    CASE WHEN s.refresh_token IS NOT NULL THEN extract(epoch FROM now() - s.checked_at)::float8 * 1000 END AS check_age,
    (SELECT json_agg(json_build_object('productId', product_id, 'size', size, 'count', quantity) ORDER BY position)
       FROM cart_items WHERE cart_id = c.id) AS lines,
    (SELECT json_agg(json_build_object('kind', kind, 'productId', product_id) ORDER BY position)
       FROM saved_items WHERE cart_id = c.id) AS saved,
    (SELECT json_agg(json_build_object('id', id, 'createdAt', created_at, 'currency', currency, 'items', items, 'total', total) ORDER BY created_at DESC)
       FROM demo_orders WHERE cart_id = c.id) AS orders
  FROM sessions s
  LEFT JOIN identities i ON i.id = s.identity_id AND i.auth_version = s.auth_version
    AND i.project_id = $2 AND i.expires_at > now()
  LEFT JOIN carts c ON c.id = CASE WHEN s.identity_id IS NULL
    THEN (SELECT id FROM carts WHERE session_hash = s.id_hash)
    ELSE (SELECT id FROM carts WHERE identity_id = i.id) END
  WHERE s.id_hash = $1 AND s.expires_at > now()`;

function shoppingFrom(row) {
  const kind = (name) => (row.saved || []).filter((item) => item.kind === name).map((item) => item.productId);
  return {
    lines: row.lines || [], saved: kind("saved"), compared: kind("compared"), recent: kind("recent"),
    orders: (row.orders || []).map((order) => ({ ...order, createdAt: new Date(order.createdAt).toISOString(), total: Number(order.total) })),
    ...(row.undo ? { undo: row.undo } : {}),
  };
}

function reviewFrom(row) {
  return {
    id: row.id, name: row.author_name, rating: row.rating, text: row.body, createdAt: row.created_at.toISOString(),
    ...(row.updated_at ? { updatedAt: row.updated_at.toISOString() } : {}),
    ...(row.hidden_at ? { hidden: { at: row.hidden_at.toISOString(), reason: row.hidden_reason } } : {}),
  };
}

// Write the differences between two shopping states to the cart of a guest or shopper.
export async function saveShopping(query, { sid, identityId }, before, after) {
  const owner = identityId ? "identity_id" : "session_hash";
  const [{ id }] = await query(
    `INSERT INTO carts (${owner}, undo) VALUES ($1, $2) ON CONFLICT (${owner}) DO UPDATE SET undo = excluded.undo RETURNING id`,
    [identityId || hash(sid), after.undo ? JSON.stringify(after.undo) : null]);
  const changed = (key) => JSON.stringify(before[key]) !== JSON.stringify(after[key]);
  if (changed("lines")) {
    await query("DELETE FROM cart_items WHERE cart_id = $1", [id]);
    if (after.lines.length)
      await query(`INSERT INTO cart_items (cart_id, product_id, size, quantity, position)
        SELECT $1, line->>'productId', line->>'size', (line->>'count')::integer, position
        FROM jsonb_array_elements($2::jsonb) WITH ORDINALITY AS t (line, position)`, [id, JSON.stringify(after.lines)]);
  }
  for (const kind of ["saved", "compared", "recent"]) {
    if (!changed(kind)) continue;
    await query("DELETE FROM saved_items WHERE cart_id = $1 AND kind = $2", [id, kind]);
    if (after[kind].length)
      await query(`INSERT INTO saved_items (cart_id, kind, product_id, position)
        SELECT $1, $2, product_id, position FROM unnest($3::text[]) WITH ORDINALITY AS t (product_id, position)`, [id, kind, after[kind]]);
  }
  if (changed("orders")) {
    const known = new Set(before.orders.map((order) => order.id));
    await query("DELETE FROM demo_orders WHERE cart_id = $1 AND id <> ALL($2::uuid[])", [id, after.orders.map((order) => order.id)]);
    for (const order of after.orders)
      if (!known.has(order.id))
        await query("INSERT INTO demo_orders (id, cart_id, created_at, currency, total, items) VALUES ($1, $2, $3, $4, $5, $6)",
          [order.id, id, order.createdAt, order.currency, order.total, JSON.stringify(order.items)]);
  }
}

export function createPostgresStore({
  url, auth = null, ttl = 8 * 60 * 60 * 1000, limits = {}, poolSize = 5, onPool = () => {},
}) {
  limits = { guests: 20000, members: 20000, profiles: 10000, reviews: 500, votes: 2000, ...limits };
  const pool = new pg.Pool({
    ...connectionOptions(url), max: poolSize, idleTimeoutMillis: 5000, query_timeout: 8000, allowExitOnIdle: true,
  });
  onPool(pool);
  // A connection can be lost while idle or in use. Without listeners Node would exit;
  // queries in progress still reject, and the pool replaces the connection.
  pool.on("error", () => {});
  pool.on("connect", (client) => client.on("error", () => {}));
  const projectId = auth?.projectId ?? null;
  // A value derived from the secret cookie needs no storage, and forms survive a short outage.
  const csrf = (sid) => hash(`mavora-csrf:${sid}`).toString("hex");

  let checked;
  function ready() {
    return (checked ??= pool.query("SELECT max(version) AS version FROM schema_migrations").then(({ rows: [{ version }] }) => {
      if (version >= schemaVersion) return;
      log("error", "The database schema is out of date. Run npm run db:migrate.");
      throw storageUnavailable();
    }).catch((error) => {
      checked = undefined; // Try again on the next request.
      if (error.code === "42P01") log("error", "The database has no tables. Run npm run db:migrate.");
      throw error;
    }));
  }
  // Reads change nothing, so a connection that went stale can simply be retried.
  async function read(sql, values) {
    for (let attempt = 0; ; attempt++) {
      try {
        await ready();
        return (await pool.query(sql, values)).rows;
      } catch (error) {
        if (attempt || error instanceof CommerceError || !offline(error)) throw translate(error);
      }
    }
  }
  async function transaction(work, { statement = "5s" } = {}) {
    for (let attempt = 0; ; attempt++) {
      let client;
      try {
        await ready();
        client = await pool.connect();
        // SET LOCAL ends with the transaction, as transaction-pooling servers require.
        await client.query(`BEGIN; SET LOCAL statement_timeout = '${statement}'; SET LOCAL lock_timeout = '3s'; SET LOCAL idle_in_transaction_session_timeout = '10s'`);
      } catch (error) {
        client?.release(error);
        if (attempt || error instanceof CommerceError || !offline(error)) throw translate(error);
        continue; // Nothing has been sent yet.
      }
      const query = async (sql, values) => (await client.query(sql, values)).rows;
      let committing = false;
      try {
        const value = await work(query);
        committing = true;
        await client.query("COMMIT");
        client.release();
        return value;
      } catch (error) {
        if (committing && offline(error)) {
          client.release(error);
          log("error", "A save was not confirmed.", { code: error.code || "connection" });
          throw new CommerceError("The change was not confirmed.", 503, "unknown_outcome");
        }
        const lost = await client.query("ROLLBACK").then(() => undefined, (failure) => failure);
        client.release(lost);
        if (!attempt && ["40P01", "40001"].includes(error.code)) continue;
        throw translate(error);
      }
    }
  }

  function present(sid, row) {
    const session = { csrf: csrf(sid), expires: row.expires_at.getTime(), reactbd: shoppingFrom(row) };
    if (row.member_id) {
      session.shopper = { name: row.name, email: row.email };
      session.reviewerId = row.member_id;
      session.emailVerified = row.email_verified;
      if (row.check_age !== null) session.checkAge = row.check_age;
    }
    return session;
  }
  // A session whose profile expired, changed project or was signed out everywhere is over.
  const opened = (sid, row) => row && (!row.identity_id || row.member_id) ? present(sid, row) : null;

  // Lock the session, then its identity, and return their current state.
  async function lock(query, sid) {
    const [row] = await query("SELECT identity_id FROM sessions WHERE id_hash = $1 AND expires_at > now() FOR UPDATE", [hash(sid)]);
    if (!row) throw sessionChanged();
    if (row.identity_id) await query("SELECT 1 FROM identities WHERE id = $1 FOR UPDATE", [row.identity_id]);
    // A new statement sees what the previous lock holder committed.
    const session = opened(sid, (await query(loadSQL, [hash(sid), projectId]))[0]);
    if (!session) throw profileEnded();
    return session;
  }
  async function newSession(query, identity, refreshToken) {
    const sid = randomBytes(32).toString("hex");
    await query(`INSERT INTO sessions (id_hash, identity_id, auth_version, expires_at, refresh_token, checked_at)
      VALUES ($1, $2, $3, now() + $4 * interval '1 millisecond', $5, CASE WHEN $5::bytea IS NOT NULL THEN now() END)`,
    [hash(sid), identity?.id ?? null, identity?.auth_version ?? null, ttl, refreshToken ? sealToken(sid, refreshToken) : null]);
    return { sid, session: opened(sid, (await query(loadSQL, [hash(sid), projectId]))[0]) };
  }
  // Profiles are kept for a year after their last change.
  const extend = (query, id) => query("UPDATE identities SET expires_at = now() + interval '1 year' WHERE id = $1", [id]);
  const end = (query, sid) => query("DELETE FROM sessions WHERE id_hash = $1", [hash(sid)]);
  // Counting stops at the limit, so it stays cheap however large the table grows.
  const full = async (query, from, limit) =>
    (await query(`SELECT count(*)::integer AS count FROM (SELECT 1 FROM ${from} LIMIT $1) AS t`, [limit]))[0].count >= limit;
  const profileTable = "identities WHERE expires_at > now()";
  async function newGuest(query) {
    if (await full(query, "sessions WHERE identity_id IS NULL AND expires_at > now()", limits.guests))
      // Replace a small batch so a flood of visitors does not repeat this on every request.
      // Guests with something in the cart or wishlist go last.
      await query(`DELETE FROM sessions WHERE id_hash IN (
        SELECT id_hash FROM sessions s WHERE identity_id IS NULL
        ORDER BY EXISTS (SELECT 1 FROM carts c WHERE c.session_hash = s.id_hash AND (
            EXISTS (SELECT 1 FROM cart_items WHERE cart_id = c.id)
            OR EXISTS (SELECT 1 FROM saved_items WHERE cart_id = c.id AND kind = 'saved'))), created_at
        LIMIT $1 FOR UPDATE SKIP LOCKED)`, [Math.max(1, Math.floor(limits.guests / 100))]);
    return newSession(query);
  }

  return {
    persistent: true,
    // For the health check: the database answers and its schema is current.
    async ping() { await read("SELECT 1"); return "postgres"; },
    csrf,
    async open(sid) {
      return opened(sid, (await read(loadSQL, [hash(sid), projectId]))[0]);
    },
    createGuest: (oldSid) => transaction(async (query) => {
      if (oldSid) await end(query, oldSid);
      return newGuest(query);
    }),
    change: (sid, edit) => transaction(async (query) => {
      const session = await lock(query, sid);
      const before = structuredClone(session.reactbd);
      const result = edit(session);
      if (typeof result?.then === "function") throw new TypeError("Edits must be synchronous.");
      await saveShopping(query, { sid, identityId: session.reviewerId }, before, session.reactbd);
      if (session.reviewerId) await extend(query, session.reviewerId);
      return { session, result };
    }),
    // Contacts Firebase, so it runs before signIn() and outside any transaction.
    async verify(action, body) {
      if (!auth) throw new CommerceError("Sign-in is not configured yet. Please try again later.", 503, "auth_not_configured");
      if (action === "shopper-register" && await full(read, profileTable, limits.profiles)) throw profilesFull();
      return auth.authenticate(action, body);
    },
    signIn: (sid, identity) => transaction(async (query) => {
      const guest = await lock(query, sid);
      if (guest.shopper) throw new CommerceError("Sign out before switching profiles.");
      if (identity.projectId !== projectId) throw profileEnded();
      const key = [identity.projectId, identity.uid];
      await query("DELETE FROM identities WHERE project_id = $1 AND uid = $2 AND expires_at <= now()", key);
      const [known] = await query("SELECT 1 FROM identities WHERE project_id = $1 AND uid = $2", key);
      if (!known && await full(query, profileTable, limits.profiles)) throw profilesFull();
      if (await full(query, "sessions WHERE identity_id IS NOT NULL AND expires_at > now()", limits.members))
        throw new CommerceError("The session store is at capacity. Try again later.", 503, "capacity");
      // The unique key settles simultaneous first sign-ins; this also locks the row.
      const [member] = await query(`INSERT INTO identities (project_id, uid, name, email, email_verified, expires_at)
        VALUES ($1, $2, $3, $4, $5, now() + interval '1 year')
        ON CONFLICT (project_id, uid) DO UPDATE SET name = excluded.name, email = excluded.email,
          email_verified = excluded.email_verified, expires_at = excluded.expires_at
        RETURNING id, auth_version`, [...key, identity.name, identity.email, !!identity.emailVerified]);
      await end(query, sid);
      const next = await newSession(query, member, identity.refreshToken);
      const before = next.session.reactbd;
      const [existing] = await query("SELECT 1 FROM carts WHERE identity_id = $1", [member.id]);
      next.session.reactbd = existing ? structuredClone(before) : guest.reactbd;
      if (existing) mergeShopping(next.session.reactbd, guest.reactbd);
      await saveShopping(query, { identityId: member.id }, before, next.session.reactbd);
      return next;
    }),
    signOut: (sid) => transaction(async (query) => {
      const [row] = await query("DELETE FROM sessions WHERE id_hash = $1 AND expires_at > now() RETURNING 1", [hash(sid)]);
      if (!row) throw sessionChanged();
      return newGuest(query);
    }),
    // Sessions of an older auth_version no longer open and are cleaned up later. Not
    // deleting them here avoids a deadlock with changes that hold their locks.
    signOutEverywhere: (sid) => transaction(async (query) => {
      const session = await lock(query, sid);
      if (!session.shopper) throw profileEnded();
      await query("UPDATE identities SET auth_version = auth_version + 1 WHERE id = $1", [session.reviewerId]);
      await end(query, sid);
      return newGuest(query);
    }),
    async endAccount(email) {
      await transaction((query) => query("UPDATE identities SET auth_version = auth_version + 1 WHERE project_id = $1 AND lower(email) = lower($2)", [projectId, email]));
    },
    end: (sid) => transaction((query) => end(query, sid)),
    // Give one request at a time the job of asking Firebase about an account.
    async claimCheck(sid, { every, hold }) {
      const [row] = await transaction((query) => query(`UPDATE sessions SET check_claimed_until = now() + $3 * interval '1 millisecond'
        WHERE id_hash = $1 AND expires_at > now() AND refresh_token IS NOT NULL
          AND checked_at <= now() - $2 * interval '1 millisecond' AND coalesce(check_claimed_until <= now(), true)
        RETURNING refresh_token`, [hash(sid), every, hold]));
      return row ? openToken(sid, row.refresh_token) : null;
    },
    finishCheck: (sid, { refreshToken, emailVerified }) => transaction(async (query) => {
      const [row] = await query(`UPDATE sessions SET refresh_token = $2, checked_at = now(), check_claimed_until = NULL
        WHERE id_hash = $1 AND expires_at > now() AND identity_id IS NOT NULL RETURNING identity_id`, [hash(sid), sealToken(sid, refreshToken)]);
      if (row) await query("UPDATE identities SET email_verified = $2 WHERE id = $1 AND email_verified <> $2", [row.identity_id, emailVerified]);
      return !!row;
    }),
    // Hidden reviews are included only for their author. `viewer` is a reviewerId.
    async reviews(productId, viewer = null) {
      const rows = await read(`SELECT *,
          ARRAY(SELECT identity_id::text FROM review_votes WHERE review_id = reviews.id) AS helpful,
          EXISTS (SELECT 1 FROM review_reports p WHERE p.review_id = reviews.id AND p.identity_id = $2
            AND NOT coalesce(reviews.updated_at > p.resolved_at, false)) AS reported
        FROM reviews WHERE product_id = $1 AND expires_at > now() AND (hidden_at IS NULL OR identity_id = $2)
        ORDER BY created_at DESC`, [productId, viewer]);
      return rows.map((row) => ({
        ...reviewFrom(row), author: row.identity_id, helpful: row.helpful, ...(row.reported ? { reported: true } : {}),
      }));
    },
    review: (sid, action, body, catalog) => transaction(async (query) => {
      const session = await lock(query, sid);
      if (!session.shopper) throw profileRequired();
      const { productId } = body, author = session.reviewerId;
      const { rating, text, reason } = reviewInput(action, body, catalog);
      if (action === "shopper-review") {
        let last;
        const [known] = await query("SELECT 1 FROM reviews WHERE product_id = $1 AND identity_id = $2", [productId, author]);
        if (!known) {
          // New reviews of one product take turns, so the limit is exact.
          await query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [`reviews:${productId}`]);
          if (await full(query, `reviews WHERE product_id = ${pg.escapeLiteral(productId)}`, limits.reviews))
            throw new CommerceError(reviewMessages.full);
          // Deleting a hidden review and writing it again does not publish it.
          [last] = await query(`SELECT action, reason, created_at FROM moderation_decisions
            WHERE product_id = $1 AND author_id = $2 AND action <> 'keep' AND expires_at > now() ORDER BY created_at DESC LIMIT 1`, [productId, author]);
        }
        const hidden = last?.action === "hide" ? last : null;
        // clock_timestamp(): an edit that waited for a decision must count as later than it.
        await query(`INSERT INTO reviews (product_id, identity_id, author_name, rating, body, hidden_at, hidden_reason, expires_at)
          VALUES ($1, $2, $3, $4, $5, $6, $7, now() + interval '1 year')
          ON CONFLICT (product_id, identity_id) DO UPDATE
          SET rating = excluded.rating, body = excluded.body, updated_at = clock_timestamp(), expires_at = excluded.expires_at`,
        [productId, author, session.shopper.name, rating, text, hidden?.created_at ?? null, hidden?.reason ?? null]);
        // A review never outlives its author's profile.
        await extend(query, author);
      } else if (action === "shopper-review-delete") {
        await query("DELETE FROM reviews WHERE product_id = $1 AND identity_id = $2", [productId, author]);
      } else {
        const [review] = uuid.test(body.reviewId)
          ? await query("SELECT identity_id FROM reviews WHERE id = $1 AND product_id = $2 AND hidden_at IS NULL FOR UPDATE", [body.reviewId, productId]) : [];
        const reporting = action === "shopper-review-report";
        if (!review || review.identity_id === author) throw reporting ? reportRefused() : new CommerceError(reviewMessages.vote);
        if (reporting) {
          // Once per person, and again if the author changed the review after a decision.
          await query(`INSERT INTO review_reports (review_id, identity_id, reason) VALUES ($1, $2, $3)
            ON CONFLICT (review_id, identity_id) DO UPDATE SET reason = excluded.reason, created_at = clock_timestamp(), resolved_at = NULL
            WHERE (SELECT updated_at FROM reviews WHERE id = $1) > review_reports.resolved_at`, [body.reviewId, author, reason]);
          return session;
        }
        const vote = [body.reviewId, author];
        const [removed] = await query("DELETE FROM review_votes WHERE review_id = $1 AND identity_id = $2 RETURNING 1", vote);
        if (!removed && !await full(query, `review_votes WHERE review_id = ${pg.escapeLiteral(body.reviewId)}`, limits.votes))
          await query("INSERT INTO review_votes (review_id, identity_id) VALUES ($1, $2)", vote);
      }
      return session;
    }),
    // `allowed` decides from the stored session, so an ended account cannot moderate.
    moderate: (sid, action, body, allowed) => transaction(async (query) => {
      const session = await lock(query, sid);
      if (!allowed(session)) throw moderatorOnly();
      const { productId, reviewId } = body;
      const [row] = uuid.test(reviewId)
        ? await query("SELECT * FROM reviews WHERE id = $1 AND product_id = $2 AND expires_at > now() FOR UPDATE", [reviewId, productId]) : [];
      // A new statement sees the reports that the previous lock holder resolved.
      const reported = row && (await query("SELECT 1 FROM review_reports WHERE review_id = $1 AND resolved_at IS NULL LIMIT 1", [reviewId])).length > 0;
      const reason = decisionInput(action, body, row && { ...reviewFrom(row), reported });
      if (action !== "keep")
        await query("UPDATE reviews SET hidden_at = CASE WHEN $2::text IS NOT NULL THEN clock_timestamp() END, hidden_reason = $2 WHERE id = $1", [reviewId, reason]);
      await query("UPDATE review_reports SET resolved_at = clock_timestamp() WHERE review_id = $1 AND resolved_at IS NULL", [reviewId]);
      await query(`INSERT INTO moderation_decisions (review_id, product_id, author_id, moderator_id, action, reason)
        VALUES ($1, $2, $3, $4, $5, $6)`, [reviewId, productId, row.identity_id, session.reviewerId, action, reason]);
      return session;
    }),
    async reviewQueue() {
      const open = "review_reports p WHERE p.review_id = r.id AND p.resolved_at IS NULL";
      const [reported, hidden, decisions, [{ waiting }]] = await Promise.all([
        read(`SELECT r.*, (SELECT min(p.created_at) FROM ${open}) AS since,
            (SELECT json_object_agg(reason, count) FROM (SELECT p.reason, count(*)::integer AS count FROM ${open} GROUP BY p.reason) t) AS reports
          FROM reviews r WHERE r.hidden_at IS NULL AND r.expires_at > now() AND EXISTS (SELECT 1 FROM ${open})
          ORDER BY since LIMIT $1`, [queueLimit]),
        read("SELECT * FROM reviews WHERE hidden_at IS NOT NULL AND expires_at > now() ORDER BY hidden_at DESC LIMIT $1", [queueLimit]),
        read(`SELECT d.*, i.name AS moderator FROM moderation_decisions d LEFT JOIN identities i ON i.id = d.moderator_id
          WHERE d.expires_at > now() ORDER BY d.created_at DESC LIMIT $1`, [queueLimit]),
        read(`SELECT count(*)::integer AS waiting FROM reviews r
          WHERE r.hidden_at IS NULL AND r.expires_at > now() AND EXISTS (SELECT 1 FROM ${open})`),
      ]);
      return {
        waiting,
        reported: reported.map((row) => ({ productId: row.product_id, ...reviewFrom(row), reports: row.reports, since: row.since.toISOString() })),
        hidden: hidden.map((row) => ({ productId: row.product_id, ...reviewFrom(row) })),
        decisions: decisions.map((row) => ({
          action: row.action, reason: row.reason, moderator: row.moderator, productId: row.product_id, reviewId: row.review_id, at: row.created_at.toISOString(),
        })),
      };
    },
    deleteShopper: (sid, uid) => transaction(async (query) => {
      const session = await lock(query, sid);
      if (!session.shopper) throw profileEnded();
      // Sessions, the cart, orders, reviews, votes and reports go with the identity.
      const [deleted] = await query("DELETE FROM identities WHERE id = $1 AND uid = $2 RETURNING 1", [session.reviewerId, uid]);
      if (!deleted) throw new CommerceError("The account details do not match this profile.", 403, "credentials");
      return newGuest(query);
    }),
    async consume(key, { limit, seconds }) {
      const [row] = await transaction((query) => query(`INSERT INTO rate_limits AS r (key_hash, count, expires_at)
        VALUES ($1, 1, now() + $2 * interval '1 second')
        ON CONFLICT (key_hash) DO UPDATE SET
          count = CASE WHEN r.expires_at <= now() THEN 1 ELSE r.count + 1 END,
          expires_at = CASE WHEN r.expires_at <= now() THEN excluded.expires_at ELSE r.expires_at END
        RETURNING count, ceil(extract(epoch FROM expires_at - now()))::integer AS seconds`, [hash(key), seconds]));
      return { allowed: row.count <= limit, retryAfter: Math.max(1, row.seconds) };
    },
    cleanup: () => transaction(async (query) => {
      const remove = async (table) => (await query(`WITH gone AS (DELETE FROM ${table} WHERE expires_at <= now() RETURNING 1) SELECT count(*)::integer AS count FROM gone`))[0].count;
      return { sessions: await remove("sessions"), reviews: await remove("reviews"), profiles: await remove("identities"), limits: await remove("rate_limits"), decisions: await remove("moderation_decisions") };
    }, { statement: "30s" }),
    // The supplier catalog shared by every server. Failures are the caller's to ignore.
    catalog: {
      newerThan: async (time) => {
        const [row] = await read("SELECT data, refreshed_at FROM catalog_cache WHERE data IS NOT NULL AND refreshed_at > $1", [new Date(time)]);
        return row ? { data: row.data, refreshed: row.refreshed_at.getTime() } : null;
      },
      // Give one server at a time the job of contacting the supplier.
      claim: async (maxAge, hold) => (await transaction((query) => query(`UPDATE catalog_cache SET claimed_until = now() + $2 * interval '1 millisecond'
        WHERE id = 1 AND coalesce(claimed_until <= now(), true) AND coalesce(refreshed_at <= now() - $1 * interval '1 millisecond', true) RETURNING 1`, [maxAge, hold]))).length > 0,
      save: async (data) => (await transaction((query) => query("UPDATE catalog_cache SET data = $1, refreshed_at = date_trunc('milliseconds', now()), claimed_until = NULL WHERE id = 1 RETURNING refreshed_at", [JSON.stringify(data)])))[0].refreshed_at.getTime(),
    },
    close: () => pool.end(),
  };
}
