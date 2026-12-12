import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname, resolve, sep } from "node:path";
import { randomUUID, createHash } from "node:crypto";
import { CommerceError } from "./commerce-models.mjs";

export const ownerHash = (value) =>
  createHash("sha256").update(value).digest("hex");
const fail = (message, code = "checkout_conflict") => {
  throw new CommerceError(message, 409, code);
};

// Local-disk deployment only. All instances must use the same database file.
export function createOrderRepository({
  file = ".commerce/orders.sqlite",
  now = Date.now,
} = {}) {
  if (file !== ":memory:") {
    file = resolve(file);
    for (const directory of ["public", "src", "dist"]) {
      const root = resolve(directory);
      const canonical = (p) =>
        process.platform === "win32" ? p.toLowerCase() : p;
      if (
        canonical(file) === canonical(root) ||
        canonical(file).startsWith(canonical(root + sep))
      )
        throw new Error("Order database must be outside served directories.");
    }
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  }
  const db = new DatabaseSync(file);
  db.exec(`PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
    CREATE TABLE IF NOT EXISTS inventory (
      sku TEXT PRIMARY KEY, available INTEGER NOT NULL CHECK(available >= 0)
    );
    CREATE TABLE IF NOT EXISTS orders (
      id TEXT PRIMARY KEY, owner TEXT NOT NULL, attempt TEXT NOT NULL,
      fingerprint TEXT NOT NULL, state TEXT NOT NULL, expires INTEGER NOT NULL,
      snapshot TEXT NOT NULL, UNIQUE(owner, attempt)
    );
    CREATE TABLE IF NOT EXISTS reservations (
      order_id TEXT NOT NULL REFERENCES orders(id), sku TEXT NOT NULL REFERENCES inventory(sku),
      quantity INTEGER NOT NULL CHECK(quantity > 0), PRIMARY KEY(order_id, sku)
    );
    CREATE TABLE IF NOT EXISTS order_events (
      id INTEGER PRIMARY KEY, order_id TEXT NOT NULL REFERENCES orders(id),
      kind TEXT NOT NULL, occurred_at TEXT NOT NULL
    );
    PRAGMA user_version=1;`);
  const transaction = (fn) => {
    db.exec("BEGIN IMMEDIATE");
    try {
      const result = fn();
      db.exec("COMMIT");
      return result;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  };
  const unpack = (row) =>
    row && {
      ...JSON.parse(row.snapshot),
      state: row.state,
      ...(row.state === "expired" ? { paymentState: "expired" } : {}),
      events: db
        .prepare(
          "SELECT kind, occurred_at AS occurredAt FROM order_events WHERE order_id=? ORDER BY id",
        )
        .all(row.id),
    };
  const event = (id, kind) =>
    db
      .prepare(
        "INSERT INTO order_events(order_id,kind,occurred_at) VALUES(?,?,?)",
      )
      .run(id, kind, new Date(now()).toISOString());
  const release = (row) => {
    for (const line of db
      .prepare("SELECT sku,quantity FROM reservations WHERE order_id=?")
      .all(row.id))
      db.prepare("UPDATE inventory SET available=available+? WHERE sku=?").run(
        line.quantity,
        line.sku,
      );
    db.prepare("UPDATE orders SET state='expired' WHERE id=?").run(row.id);
    event(row.id, "expired");
  };
  return {
    close: () => db.close(),
    // Initialize from a verified commercial inventory source, never the demo feed.
    addInventory(sku, available) {
      if (
        typeof sku !== "string" ||
        !sku ||
        !Number.isSafeInteger(available) ||
        available < 0
      )
        throw new Error("Invalid inventory.");
      db.prepare("INSERT INTO inventory(sku,available) VALUES(?,?)").run(
        sku,
        available,
      );
    },
    available: (sku) =>
      db.prepare("SELECT available FROM inventory WHERE sku=?").get(sku)
        ?.available ?? 0,
    get(id, owner) {
      return unpack(
        db
          .prepare("SELECT * FROM orders WHERE id=? AND owner=?")
          .get(id, owner),
      );
    },
    list(owner) {
      return db
        .prepare("SELECT * FROM orders WHERE owner=? ORDER BY rowid DESC")
        .all(owner)
        .map(unpack);
    },
    findAttempt(owner, attempt, fingerprint) {
      const row = db
        .prepare("SELECT * FROM orders WHERE owner=? AND attempt=?")
        .get(owner, attempt);
      if (row && row.fingerprint !== fingerprint)
        fail("This checkout key was already used for different details.");
      return unpack(row);
    },
    place({
      owner,
      attempt,
      fingerprint,
      quote,
      contact,
      reservationMs = 15 * 60 * 1000,
    }) {
      return transaction(() => {
        const previous = this.findAttempt(owner, attempt, fingerprint);
        if (previous) return previous;
        if (quote.expires <= now())
          fail("Your quote expired. Review checkout again.", "quote_expired");
        const id = randomUUID();
        const snapshot = {
          id,
          createdAt: new Date(now()).toISOString(),
          currency: quote.currency,
          items: quote.items,
          totals: quote.totals,
          contact,
          paymentState: "pending",
          fulfillmentState: "unfulfilled",
        };
        db.prepare("INSERT INTO orders VALUES(?,?,?,?,?,?,?)").run(
          id,
          owner,
          attempt,
          fingerprint,
          "pending_payment",
          now() + reservationMs,
          JSON.stringify(snapshot),
        );
        for (const line of quote.items) {
          const result = db
            .prepare(
              "UPDATE inventory SET available=available-? WHERE sku=? AND available>=?",
            )
            .run(line.quantity, line.sku, line.quantity);
          if (!result.changes)
            fail("An item is no longer available.", "stock_limit");
          db.prepare("INSERT INTO reservations VALUES(?,?,?)").run(
            id,
            line.sku,
            line.quantity,
          );
        }
        event(id, "order_created");
        return this.get(id, owner);
      });
    },
    expireReservations() {
      return transaction(() => {
        const rows = db
          .prepare(
            "SELECT * FROM orders WHERE state='pending_payment' AND expires<=?",
          )
          .all(now());
        rows.forEach(release);
        return rows.length;
      });
    },
  };
}
